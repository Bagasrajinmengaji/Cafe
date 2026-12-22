import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import express from 'express';
import jwt from 'jsonwebtoken';
import mysql from 'mysql2/promise';
import { z } from 'zod';
import { seedAdminAccount } from './seed-admin.js';

const PORT = Number(process.env.PORT || 3003);
const JWT_SECRET = process.env.JWT_SECRET;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '../public');

if (!JWT_SECRET || JWT_SECRET.length < 16) {
  console.error('JWT_SECRET wajib diisi minimal 16 karakter.');
  process.exit(1);
}

const pool = mysql.createPool({
  host: process.env.DB_HOST || 'mysql',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'admin_user',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'db_admin',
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

const loginSchema = z.object({
  username: z.string().trim().min(1, 'Username wajib diisi.').max(50),
  password: z.string().min(1, 'Password wajib diisi.').max(128),
});

app.get('/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    return res.json({ status: 'ok' });
  } catch {
    return sendError(res, 503, 'DB_UNAVAILABLE', 'Database admin belum siap.');
  }
});

app.post('/api/admin/auth/login', async (req, res, next) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(res, 400, 'VALIDATION_ERROR', parsed.error.issues[0].message);
    }
    const { username, password } = parsed.data;
    const [rows] = await pool.execute(
      'SELECT id, username, password_hash FROM admins WHERE username = ?',
      [username]
    );
    if (rows.length === 0) {
      return sendError(res, 401, 'INVALID_CREDENTIALS', 'Username atau password salah.');
    }
    const admin = rows[0];
    const valid = await bcrypt.compare(password, admin.password_hash);
    if (!valid) {
      return sendError(res, 401, 'INVALID_CREDENTIALS', 'Username atau password salah.');
    }

    const token = jwt.sign({ sub: admin.id, username: admin.username }, JWT_SECRET, {
      expiresIn: '12h',
    });

    res.cookie('token', token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: false,
      path: '/',
      maxAge: 12 * 60 * 60 * 1000,
    });

    return res.json({ username: admin.username });
  } catch (err) {
    return next(err);
  }
});

app.post('/api/admin/auth/logout', (_req, res) => {
  res.clearCookie('token', {
    httpOnly: true,
    sameSite: 'lax',
    secure: false,
    path: '/',
  });
  return res.json({ ok: true });
});

app.get('/api/admin/auth/me', requireStaff, (req, res) => {
  return res.json({ username: req.staff.username });
});

// Serve Admin Panel UI directly from backend/admin
app.use('/admin', express.static(PUBLIC_DIR));
app.get(['/admin', '/admin/*'], (_req, res) => {
  return res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

app.use((err, _req, res, _next) => {
  if (err?.type === 'entity.too.large') {
    return sendError(res, 413, 'PAYLOAD_TOO_LARGE', 'Ukuran data melebihi batas.');
  }
  if (err instanceof SyntaxError && 'body' in err) {
    return sendError(res, 400, 'INVALID_JSON', 'Format JSON tidak valid.');
  }
  console.error('[admin-service]', err);
  return sendError(res, 500, 'INTERNAL_ERROR', 'Terjadi kesalahan pada admin-service.');
});

async function bootstrap() {
  try {
    const created = await seedAdminAccount(
      pool,
      process.env.ADMIN_USERNAME?.trim(),
      process.env.ADMIN_PASSWORD,
      { overwritePassword: false }
    );
    if (created) {
      console.log(`Akun staf awal '${process.env.ADMIN_USERNAME}' otomatis disiapkan.`);
    }
  } catch (err) {
    console.error('[seed-init]', err.message);
  }

  app.listen(PORT, () => {
    console.log(`admin-service berjalan di port ${PORT}`);
  });
}

bootstrap();
