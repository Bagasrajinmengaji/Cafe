import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import express from 'express';
import jwt from 'jsonwebtoken';
import multer from 'multer';
import mysql from 'mysql2/promise';
import sharp from 'sharp';
import { z } from 'zod';

const PORT = Number(process.env.PORT || 3001);
const JWT_SECRET = process.env.JWT_SECRET;
const UPLOAD_DIR = process.env.UPLOAD_DIR || '/uploads';

if (!JWT_SECRET || JWT_SECRET.length < 16) {
  console.error('JWT_SECRET wajib diisi minimal 16 karakter.');
  process.exit(1);
}

await fs.mkdir(UPLOAD_DIR, { recursive: true });

const pool = mysql.createPool({
  host: process.env.DB_HOST || 'mysql',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'menu_user',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'db_menu',
  allowPublicKeyRetrieval: true,
  waitForConnections: true,
  connectionLimit: 10,
});

const app = express();
app.use(express.json({ limit: '100kb' }));

function sendError(res, status, code, message) {
  return res.status(status).json({ error: { code, message } });
}

function parseCookies(cookieHeader = '') {
  const out = {};
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

function requireStaff(req, res, next) {
  const token = parseCookies(req.headers.cookie).token;
  if (!token) return sendError(res, 401, 'UNAUTHORIZED', 'Silakan login terlebih dahulu.');
  try {
    req.staff = jwt.verify(token, JWT_SECRET);
    return next();
  } catch {
    return sendError(res, 401, 'UNAUTHORIZED', 'Sesi login tidak valid atau sudah berakhir.');
  }
}

function detectImageFormat(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return 'webp';
  return null;
}

async function removeUploadedFile(imageUrl) {
  if (typeof imageUrl !== 'string' || !imageUrl.startsWith('/uploads/')) return;
  const safeName = path.basename(imageUrl);
  if (!safeName || safeName !== imageUrl.slice('/uploads/'.length)) return;
  await fs.unlink(path.join(UPLOAD_DIR, safeName)).catch(() => {});
}

function formatMenu(row) {
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    price: Number(row.price),
    description: row.description ?? '',
    image_url: row.image_url ?? '',
    is_available: Boolean(row.is_available),
  };
}

const menuInputSchema = z.object({
  name: z.string().trim().min(1, 'Nama menu wajib diisi.').max(100),
  category: z.string().trim().min(1, 'Kategori wajib diisi.').max(50),
  price: z.number().int().min(500, 'Harga minimal Rp500.').max(10_000_000),
  description: z.string().trim().max(255).nullable().optional(),
  image_url: z.string().trim().max(255).nullable().optional(),
  is_available: z.boolean().optional(),
});

const menuUpdateSchema = menuInputSchema.partial().refine(
  (val) => Object.keys(val).length > 0,
  { message: 'Tidak ada perubahan yang dikirim.' }
);

const batchSchema = z.object({
  ids: z.array(z.number().int().positive()).min(1).max(100),
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024 },
});

app.get('/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    return res.json({ status: 'ok' });
  } catch {
    return sendError(res, 503, 'DB_UNAVAILABLE', 'Database menu belum siap.');
  }
});

app.get('/api/menus', async (_req, res, next) => {
  try {
    const [rows] = await pool.query(
      'SELECT id, name, category, price, description, image_url, is_available FROM menus WHERE deleted_at IS NULL ORDER BY category ASC, id ASC'
    );
    return res.json({ menus: rows.map(formatMenu) });
  } catch (err) {
    return next(err);
  }
});

app.get('/api/menus/all', requireStaff, async (_req, res, next) => {
  try {
    const [rows] = await pool.query(
      'SELECT id, name, category, price, description, image_url, is_available FROM menus WHERE deleted_at IS NULL ORDER BY category ASC, id ASC'
    );
    return res.json({ menus: rows.map(formatMenu) });
  } catch (err) {
    return next(err);
  }
});

app.post('/api/menus', requireStaff, async (req, res, next) => {
  try {
    const parsed = menuInputSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(res, 400, 'VALIDATION_ERROR', parsed.error.issues[0].message);
    }
    const { name, category, price, description, image_url, is_available } = parsed.data;
    const [result] = await pool.execute(
      'INSERT INTO menus (name, category, price, description, image_url, is_available) VALUES (?, ?, ?, ?, ?, ?)',
      [name, category, price, description || null, image_url || null, is_available ?? true]
    );
    const [rows] = await pool.execute(
      'SELECT id, name, category, price, description, image_url, is_available FROM menus WHERE id = ?',
      [result.insertId]
    );
    return res.status(201).json({ menu: formatMenu(rows[0]) });
  } catch (err) {
    return next(err);
  }
});

app.put('/api/menus/:id', requireStaff, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return sendError(res, 400, 'VALIDATION_ERROR', 'ID menu tidak valid.');
    }
    const parsed = menuUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(res, 400, 'VALIDATION_ERROR', parsed.error.issues[0].message);
    }

    const [existing] = await pool.execute(
      'SELECT id, name, category, price, description, image_url, is_available FROM menus WHERE id = ? AND deleted_at IS NULL',
      [id]
    );
    if (existing.length === 0) {
      return sendError(res, 404, 'NOT_FOUND', 'Menu tidak ditemukan.');
    }

    const current = existing[0];
    const data = parsed.data;
    const nextImageUrl = data.image_url !== undefined ? (data.image_url || null) : current.image_url;

    await pool.execute(
      'UPDATE menus SET name = ?, category = ?, price = ?, description = ?, image_url = ?, is_available = ? WHERE id = ?',
      [
        data.name ?? current.name,
        data.category ?? current.category,
        data.price ?? current.price,
        data.description !== undefined ? (data.description || null) : current.description,
        nextImageUrl,
        data.is_available !== undefined ? data.is_available : Boolean(current.is_available),
        id,
      ]
    );

    if (current.image_url && current.image_url !== nextImageUrl) {
      await removeUploadedFile(current.image_url);
    }

    const [updated] = await pool.execute(
      'SELECT id, name, category, price, description, image_url, is_available FROM menus WHERE id = ?',
      [id]
    );
    return res.json({ menu: formatMenu(updated[0]) });
  } catch (err) {
    return next(err);
  }
});

app.delete('/api/menus/:id', requireStaff, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return sendError(res, 400, 'VALIDATION_ERROR', 'ID menu tidak valid.');
    }
    const [existing] = await pool.execute(
      'SELECT id, image_url FROM menus WHERE id = ? AND deleted_at IS NULL',
      [id]
    );
    if (existing.length === 0) {
      return sendError(res, 404, 'NOT_FOUND', 'Menu tidak ditemukan.');
    }
    await pool.execute('UPDATE menus SET deleted_at = CURRENT_TIMESTAMP WHERE id = ?', [id]);
    await removeUploadedFile(existing[0].image_url);
    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

app.post('/api/menus/:id/image', requireStaff, (req, res, next) => {
  upload.single('image')(req, res, (err) => {
    if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
      return sendError(res, 400, 'FILE_TOO_LARGE', 'Ukuran foto maksimal 2 MB.');
    }
    if (err) return sendError(res, 400, 'UPLOAD_ERROR', 'Gagal membaca file foto.');
    return next();
  });
}, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return sendError(res, 400, 'VALIDATION_ERROR', 'ID menu tidak valid.');
    }
    if (!req.file) {
      return sendError(res, 400, 'VALIDATION_ERROR', 'File foto wajib dipilih.');
    }
    if (!detectImageFormat(req.file.buffer)) {
      return sendError(res, 400, 'INVALID_FILE', 'File harus berupa gambar JPG, PNG, atau WebP asli.');
    }

    const [existing] = await pool.execute(
      'SELECT id, image_url FROM menus WHERE id = ? AND deleted_at IS NULL',
      [id]
    );
    if (existing.length === 0) {
      return sendError(res, 404, 'NOT_FOUND', 'Menu tidak ditemukan.');
    }

    const filename = `${crypto.randomBytes(12).toString('hex')}.webp`;
    const outputPath = path.join(UPLOAD_DIR, filename);

    await sharp(req.file.buffer)
      .rotate()
      .resize({ width: 800, height: 800, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 80 })
      .toFile(outputPath);

    const imageUrl = `/uploads/${filename}`;
    await pool.execute('UPDATE menus SET image_url = ? WHERE id = ?', [imageUrl, id]);
    await removeUploadedFile(existing[0].image_url);

    return res.json({ image_url: imageUrl });
  } catch (err) {
    return next(err);
  }
});

app.post('/internal/menus/batch', async (req, res, next) => {
  try {
    const parsed = batchSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(res, 400, 'VALIDATION_ERROR', 'Daftar ID menu tidak valid.');
    }
    const uniqueIds = [...new Set(parsed.data.ids)];
    const placeholders = uniqueIds.map(() => '?').join(', ');
    const [rows] = await pool.execute(
      `SELECT id, name, price, is_available, deleted_at FROM menus WHERE id IN (${placeholders})`,
      uniqueIds
    );
    return res.json({
      menus: rows.map((r) => ({
        id: r.id,
        name: r.name,
        price: Number(r.price),
        is_available: Boolean(r.is_available),
        is_deleted: r.deleted_at !== null,
      })),
    });
  } catch (err) {
    return next(err);
  }
});

app.use((err, _req, res, _next) => {
  if (err?.type === 'entity.too.large') {
    return sendError(res, 413, 'PAYLOAD_TOO_LARGE', 'Ukuran data melebihi batas.');
  }
  if (err instanceof SyntaxError && 'body' in err) {
    return sendError(res, 400, 'INVALID_JSON', 'Format JSON tidak valid.');
  }
  console.error('[menu-service]', err);
  return sendError(res, 500, 'INTERNAL_ERROR', 'Terjadi kesalahan pada menu-service.');
});

app.listen(PORT, () => {
  console.log(`menu-service berjalan di port ${PORT}`);
});
