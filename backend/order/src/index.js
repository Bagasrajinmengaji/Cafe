import bcrypt from 'bcryptjs';
import express from 'express';
import jwt from 'jsonwebtoken';
import mysql from 'mysql2/promise';
import { z } from 'zod';
import {
  buildOrderSnapshot,
  canConfirmCash,
  canEditCashOrderItems,
  generateOrderCode,
  mapMidtransStatus,
  normalizeTableNumber,
  validateStatusTransition,
  verifyMidtransSignature,
} from './logic.js';
import { seedAdminAccount } from './seed-admin.js';

const PORT = Number(process.env.PORT || 3002);
const JWT_SECRET = process.env.JWT_SECRET;
const TABLE_COUNT = Number(process.env.TABLE_COUNT || 20);
const MENU_SERVICE_URL = process.env.MENU_SERVICE_URL || 'http://menu-service:3001';
const MIDTRANS_SERVER_KEY = (process.env.MIDTRANS_SERVER_KEY || '').trim();
const MIDTRANS_IS_PRODUCTION = process.env.MIDTRANS_IS_PRODUCTION === 'true';

const SNAP_API_URL = MIDTRANS_IS_PRODUCTION
  ? 'https://app.midtrans.com/snap/v1/transactions'
  : 'https://app.sandbox.midtrans.com/snap/v1/transactions';
const CORE_API_BASE = MIDTRANS_IS_PRODUCTION
  ? 'https://api.midtrans.com/v2'
  : 'https://api.sandbox.midtrans.com/v2';

if (!JWT_SECRET || JWT_SECRET.length < 16) {
  console.error('JWT_SECRET wajib diisi minimal 16 karakter.');
  process.exit(1);
}

const pool = mysql.createPool({
  host: process.env.DB_HOST || 'mariadb',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'order_user',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'db_order',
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

const orderItemSchema = z.object({
  menu_id: z.number().int().positive(),
  quantity: z.number().int().min(1, 'Jumlah minimal 1.').max(20, 'Jumlah per baris maksimal 20.'),
  custom_note: z.string().max(200, 'Catatan maksimal 200 karakter.').nullable().optional(),
});

const createOrderSchema = z.object({
  table_number: z.union([z.string(), z.number()]),
  payment_method: z.enum(['ONLINE', 'CASH']),
  items: z.array(orderItemSchema).min(1, 'Pilih minimal 1 menu.').max(50),
});

const updateItemsSchema = z.object({
  items: z.array(orderItemSchema).min(1, 'Pesanan harus berisi minimal 1 menu.').max(50),
});

const loginSchema = z.object({
  username: z.string().trim().min(1, 'Username wajib diisi.').max(50),
  password: z.string().min(1, 'Password wajib diisi.').max(128),
});

const statusUpdateSchema = z.object({
  order_status: z.enum(['PREPARING', 'COMPLETED', 'CANCELLED']),
});

async function fetchMenusBatch(menuIds) {
  const uniqueIds = [...new Set(menuIds)];
  let response;
  try {
    response = await fetch(`${MENU_SERVICE_URL}/internal/menus/batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: uniqueIds }),
      signal: AbortSignal.timeout(3000),
    });
  } catch {
    const err = new Error('Layanan katalog menu sedang tidak dapat dihubungi. Silakan coba lagi.');
    err.status = 503;
    err.code = 'MENU_SERVICE_UNAVAILABLE';
    throw err;
  }

  if (!response.ok) {
    const err = new Error('Layanan katalog menu gagal merespons validasi harga.');
    err.status = 503;
    err.code = 'MENU_SERVICE_UNAVAILABLE';
    throw err;
  }

  const body = await response.json();
  return Array.isArray(body.menus) ? body.menus : [];
}

function midtransAuthHeader() {
  return `Basic ${Buffer.from(`${MIDTRANS_SERVER_KEY}:`).toString('base64')}`;
}

function hasMidtransKey() {
  return Boolean(MIDTRANS_SERVER_KEY && !MIDTRANS_SERVER_KEY.includes('REPLACE_ME'));
}

async function createMidtransSnapToken({ orderCode, totalAmount, snapshotItems }) {
  if (!hasMidtransKey()) {
    const err = new Error('Pembayaran online belum aktif. Silakan pilih Bayar Tunai di Kasir.');
    err.status = 503;
    err.code = 'PAYMENT_GATEWAY_UNCONFIGURED';
    throw err;
  }

  const payload = {
    transaction_details: {
      order_id: orderCode,
      gross_amount: totalAmount,
    },
    item_details: snapshotItems.map((item, idx) => ({
      id: `${item.menu_id}-${idx + 1}`,
      name: item.menu_name_snapshot.slice(0, 50),
      price: item.price_at_order,
      quantity: item.quantity,
    })),
    enabled_payments: [
      'other_qris',
      'gopay',
      'shopeepay',
      'bca_va',
      'bni_va',
      'bri_va',
      'mandiri_va',
      'permata_va',
    ],
    expiry: {
      unit: 'minutes',
      duration: 30,
    },
  };

  let res;
  try {
    res = await fetch(SNAP_API_URL, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: midtransAuthHeader(),
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    const err = new Error('Gagal menghubungi Midtrans. Coba lagi atau gunakan Bayar Tunai.');
    err.status = 503;
    err.code = 'MIDTRANS_UNREACHABLE';
    throw err;
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.token) {
    console.error('[midtrans-snap]', res.status, data);
    const err = new Error('Gagal membuat sesi pembayaran online. Silakan coba lagi atau pilih Bayar Tunai.');
    err.status = 502;
    err.code = 'MIDTRANS_ERROR';
    throw err;
  }

  return data.token;
}

function serializeOrder(row, items, { exposeSnap = false } = {}) {
  const canShowSnap =
    exposeSnap &&
    row.payment_method === 'ONLINE' &&
    row.payment_status === 'UNPAID' &&
    row.order_status !== 'CANCELLED';

  return {
    id: row.id,
    order_code: row.order_code,
    table_number: row.table_number,
    total_amount: Number(row.total_amount),
    payment_status: row.payment_status,
    payment_method: row.payment_method,
    payment_type: row.payment_type,
    paid_at: row.paid_at,
    snap_token: canShowSnap ? row.snap_token : null,
    order_status: row.order_status,
    created_at: row.created_at,
    items: items.map((it) => ({
      id: it.id,
      menu_id: it.menu_id,
      menu_name_snapshot: it.menu_name_snapshot,
      price_at_order: Number(it.price_at_order),
      quantity: Number(it.quantity),
      custom_note: it.custom_note,
    })),
  };
}

async function getOrderByCode(db, orderCode, { exposeSnap = false } = {}) {
  const [orders] = await db.execute('SELECT * FROM orders WHERE order_code = ?', [orderCode]);
  if (orders.length === 0) return null;
  const order = orders[0];
  const [items] = await db.execute(
    'SELECT id, menu_id, menu_name_snapshot, price_at_order, quantity, custom_note FROM order_items WHERE order_id = ? ORDER BY id ASC',
    [order.id]
  );
  return serializeOrder(order, items, { exposeSnap });
}

async function expireStaleOrders() {
  try {
    await pool.execute(
      `UPDATE orders
       SET order_status = 'CANCELLED', payment_status = 'FAILED'
       WHERE payment_method = 'ONLINE'
         AND payment_status = 'UNPAID'
         AND order_status = 'PENDING'
         AND created_at < DATE_SUB(NOW(), INTERVAL 30 MINUTE)`
    );
    await pool.execute(
      `UPDATE orders
       SET order_status = 'CANCELLED'
       WHERE payment_method = 'CASH'
         AND payment_status = 'UNPAID'
         AND order_status = 'PENDING'
         AND created_at < DATE_SUB(NOW(), INTERVAL 60 MINUTE)`
    );
  } catch (err) {
    console.error('[expiry-job]', err.message);
  }
}

app.get('/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    return res.json({ status: 'ok' });
  } catch {
    return sendError(res, 503, 'DB_UNAVAILABLE', 'Database pesanan belum siap.');
  }
});

app.post('/api/orders/auth/login', async (req, res, next) => {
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

app.post('/api/orders/auth/logout', (_req, res) => {
  res.clearCookie('token', {
    httpOnly: true,
    sameSite: 'lax',
    secure: false,
    path: '/',
  });
  return res.json({ ok: true });
});

app.get('/api/orders/auth/me', requireStaff, (req, res) => {
  return res.json({ username: req.staff.username });
});

app.post('/api/orders/midtrans-webhook', async (req, res, next) => {
  try {
    const { order_id, status_code, gross_amount, signature_key, transaction_status, fraud_status, payment_type } =
      req.body || {};

    if (
      !verifyMidtransSignature({
        orderId: order_id,
        statusCode: status_code,
        grossAmount: gross_amount,
        serverKey: MIDTRANS_SERVER_KEY,
        signatureKey: signature_key,
      })
    ) {
      return sendError(res, 401, 'INVALID_SIGNATURE', 'Signature webhook tidak valid.');
    }

    const [rows] = await pool.execute('SELECT * FROM orders WHERE order_code = ?', [order_id]);
    if (rows.length === 0) return res.json({ ok: true });
    const order = rows[0];

    if (order.payment_status === 'PAID' || order.order_status === 'CANCELLED') {
      return res.json({ ok: true });
    }

    const mapped = mapMidtransStatus({
      transactionStatus: transaction_status,
      fraudStatus: fraud_status,
      currentOrderStatus: order.order_status,
    });

    await pool.execute(
      `UPDATE orders
       SET payment_status = ?,
           order_status = ?,
           payment_type = COALESCE(?, payment_type),
           paid_at = CASE WHEN ? = 'PAID' AND paid_at IS NULL THEN CURRENT_TIMESTAMP ELSE paid_at END
       WHERE id = ?`,
      [mapped.paymentStatus, mapped.orderStatus, payment_type || null, mapped.paymentStatus, order.id]
    );

    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

app.get('/api/orders', requireStaff, async (req, res, next) => {
  try {
    await expireStaleOrders();
    const rawTable = req.query.table ? String(req.query.table).trim() : '';
    let query = 'SELECT * FROM orders';
    const params = [];

    if (rawTable) {
      const normalized = normalizeTableNumber(rawTable, TABLE_COUNT);
      if (!normalized) {
        return res.json({ orders: [] });
      }
      query += ' WHERE table_number = ?';
      params.push(normalized);
    }

    query += ' ORDER BY created_at DESC LIMIT 200';
    const [orders] = await pool.execute(query, params);
    if (orders.length === 0) return res.json({ orders: [] });

    const orderIds = orders.map((o) => o.id);
    const placeholders = orderIds.map(() => '?').join(', ');
    const [allItems] = await pool.execute(
      `SELECT id, order_id, menu_id, menu_name_snapshot, price_at_order, quantity, custom_note
       FROM order_items
       WHERE order_id IN (${placeholders})
       ORDER BY id ASC`,
      orderIds
    );

    const itemsByOrder = new Map();
    for (const item of allItems) {
      const list = itemsByOrder.get(item.order_id) || [];
      list.push(item);
      itemsByOrder.set(item.order_id, list);
    }

    return res.json({
      orders: orders.map((o) => serializeOrder(o, itemsByOrder.get(o.id) || [], { exposeSnap: false })),
    });
  } catch (err) {
    return next(err);
  }
});

app.post('/api/orders', async (req, res, next) => {
  try {
    const parsed = createOrderSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(res, 400, 'VALIDATION_ERROR', parsed.error.issues[0].message);
    }

    const tableNumber = normalizeTableNumber(parsed.data.table_number, TABLE_COUNT);
    if (!tableNumber) {
      return sendError(
        res,
        400,
        'INVALID_TABLE',
        `Nomor meja harus antara 01 sampai ${String(TABLE_COUNT).padStart(2, '0')}.`
      );
    }

    const { payment_method: paymentMethod, items: requestedItems } = parsed.data;

    if (paymentMethod === 'CASH') {
      await expireStaleOrders();
      const [activeCash] = await pool.execute(
        `SELECT COUNT(*) AS cnt FROM orders
         WHERE table_number = ?
           AND payment_method = 'CASH'
           AND payment_status = 'UNPAID'
           AND order_status = 'PENDING'`,
        [tableNumber]
      );
      if (Number(activeCash[0].cnt) >= 3) {
        return sendError(
          res,
          409,
          'CASH_LIMIT_REACHED',
          `Meja ${tableNumber} sudah memiliki 3 pesanan tunai yang belum dibayar. Silakan konfirmasi di kasir terlebih dahulu.`
        );
      }
    }

    const fetchedMenus = await fetchMenusBatch(requestedItems.map((i) => i.menu_id));
    const { snapshotItems, totalAmount } = buildOrderSnapshot(requestedItems, fetchedMenus);
    const orderCode = generateOrderCode();

    let snapToken = null;
    if (paymentMethod === 'ONLINE') {
      snapToken = await createMidtransSnapToken({ orderCode, totalAmount, snapshotItems });
    }

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [orderRes] = await conn.execute(
        `INSERT INTO orders (order_code, table_number, total_amount, payment_status, payment_method, payment_type, snap_token, order_status)
         VALUES (?, ?, ?, 'UNPAID', ?, ?, ?, 'PENDING')`,
        [
          orderCode,
          tableNumber,
          totalAmount,
          paymentMethod,
          paymentMethod === 'CASH' ? 'cash' : null,
          snapToken,
        ]
      );
      const orderId = orderRes.insertId;

      for (const item of snapshotItems) {
        await conn.execute(
          `INSERT INTO order_items (order_id, menu_id, menu_name_snapshot, price_at_order, quantity, custom_note)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [
            orderId,
            item.menu_id,
            item.menu_name_snapshot,
            item.price_at_order,
            item.quantity,
            item.custom_note,
          ]
        );
      }
      await conn.commit();
    } catch (txErr) {
      await conn.rollback();
      throw txErr;
    } finally {
      conn.release();
    }

    return res.status(201).json({
      order_code: orderCode,
      table_number: tableNumber,
      payment_method: paymentMethod,
      total_amount: totalAmount,
      snap_token: snapToken,
    });
  } catch (err) {
    if (err.status && err.code) {
      return sendError(res, err.status, err.code, err.message);
    }
    return next(err);
  }
});

app.get('/api/orders/:order_code', async (req, res, next) => {
  try {
    await expireStaleOrders();
    const order = await getOrderByCode(pool, req.params.order_code, { exposeSnap: true });
    if (!order) {
      return sendError(res, 404, 'NOT_FOUND', 'Pesanan tidak ditemukan.');
    }
    return res.json({ order });
  } catch (err) {
    return next(err);
  }
});

app.post('/api/orders/:order_code/sync-payment', async (req, res, next) => {
  try {
    await expireStaleOrders();
    const [rows] = await pool.execute('SELECT * FROM orders WHERE order_code = ?', [
      req.params.order_code,
    ]);
    if (rows.length === 0) {
      return sendError(res, 404, 'NOT_FOUND', 'Pesanan tidak ditemukan.');
    }
    const order = rows[0];

    if (order.payment_method !== 'ONLINE') {
      return sendError(res, 400, 'INVALID_METHOD', 'Cek status online hanya berlaku untuk pembayaran online.');
    }

    // Idempotent shortcut: return stored status without hitting Midtrans once terminal
    if (order.payment_status === 'PAID' || order.payment_status === 'FAILED') {
      const full = await getOrderByCode(pool, order.order_code, { exposeSnap: true });
      return res.json({ order: full, synced: false });
    }

    if (order.order_status === 'CANCELLED') {
      return sendError(
        res,
        409,
        'ORDER_CANCELLED',
        'Pesanan sudah dibatalkan karena melewati batas waktu pembayaran.'
      );
    }

    if (!hasMidtransKey()) {
      return sendError(res, 503, 'PAYMENT_GATEWAY_UNCONFIGURED', 'Kunci Midtrans belum dikonfigurasi.');
    }

    let mtRes;
    try {
      mtRes = await fetch(`${CORE_API_BASE}/${encodeURIComponent(order.order_code)}/status`, {
        headers: {
          Accept: 'application/json',
          Authorization: midtransAuthHeader(),
        },
        signal: AbortSignal.timeout(6000),
      });
    } catch {
      return sendError(res, 503, 'MIDTRANS_UNREACHABLE', 'Gagal menghubungi Midtrans untuk cek status.');
    }

    const mtBody = await mtRes.json().catch(() => ({}));

    // Midtrans returns status_code "404" before customer selects a payment channel in Snap popup
    if (String(mtBody.status_code) === '404') {
      const full = await getOrderByCode(pool, order.order_code, { exposeSnap: true });
      return res.json({ order: full, synced: true });
    }

    if (!mtRes.ok && !mtBody.transaction_status) {
      return sendError(res, 502, 'MIDTRANS_ERROR', 'Midtrans mengembalikan respons yang tidak dapat dibaca.');
    }

    const mapped = mapMidtransStatus({
      transactionStatus: mtBody.transaction_status,
      fraudStatus: mtBody.fraud_status,
      currentOrderStatus: order.order_status,
    });

    await pool.execute(
      `UPDATE orders
       SET payment_status = ?,
           order_status = ?,
           payment_type = COALESCE(?, payment_type),
           paid_at = CASE WHEN ? = 'PAID' AND paid_at IS NULL THEN CURRENT_TIMESTAMP ELSE paid_at END
       WHERE id = ?`,
      [
        mapped.paymentStatus,
        mapped.orderStatus,
        mtBody.payment_type || null,
        mapped.paymentStatus,
        order.id,
      ]
    );

    const updated = await getOrderByCode(pool, order.order_code, { exposeSnap: true });
    return res.json({ order: updated, synced: true });
  } catch (err) {
    return next(err);
  }
});

app.post('/api/orders/:order_code/confirm-cash', requireStaff, async (req, res, next) => {
  try {
    await expireStaleOrders();
    const [rows] = await pool.execute('SELECT * FROM orders WHERE order_code = ?', [
      req.params.order_code,
    ]);
    if (rows.length === 0) {
      return sendError(res, 404, 'NOT_FOUND', 'Pesanan tidak ditemukan.');
    }
    const order = rows[0];
    const check = canConfirmCash(order);
    if (!check.ok) {
      return sendError(res, 409, 'CONFLICT', check.message);
    }

    await pool.execute(
      `UPDATE orders
       SET payment_status = 'PAID', payment_type = 'cash', paid_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [order.id]
    );

    const updated = await getOrderByCode(pool, order.order_code);
    return res.json({ order: updated });
  } catch (err) {
    return next(err);
  }
});

app.put('/api/orders/:order_code/items', requireStaff, async (req, res, next) => {
  try {
    await expireStaleOrders();
    const parsed = updateItemsSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(res, 400, 'VALIDATION_ERROR', parsed.error.issues[0].message);
    }

    const [rows] = await pool.execute('SELECT * FROM orders WHERE order_code = ?', [
      req.params.order_code,
    ]);
    if (rows.length === 0) {
      return sendError(res, 404, 'NOT_FOUND', 'Pesanan tidak ditemukan.');
    }
    const order = rows[0];
    const check = canEditCashOrderItems(order);
    if (!check.ok) {
      return sendError(res, 409, 'CONFLICT', check.message);
    }

    const requestedItems = parsed.data.items;
    const fetchedMenus = await fetchMenusBatch(requestedItems.map((i) => i.menu_id));
    const { snapshotItems, totalAmount } = buildOrderSnapshot(requestedItems, fetchedMenus);

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [locked] = await conn.execute(
        'SELECT payment_method, payment_status, order_status FROM orders WHERE id = ? FOR UPDATE',
        [order.id]
      );
      const recheck = canEditCashOrderItems(locked[0]);
      if (!recheck.ok) {
        await conn.rollback();
        return sendError(res, 409, 'CONFLICT', recheck.message);
      }

      await conn.execute('DELETE FROM order_items WHERE order_id = ?', [order.id]);
      for (const item of snapshotItems) {
        await conn.execute(
          `INSERT INTO order_items (order_id, menu_id, menu_name_snapshot, price_at_order, quantity, custom_note)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [
            order.id,
            item.menu_id,
            item.menu_name_snapshot,
            item.price_at_order,
            item.quantity,
            item.custom_note,
          ]
        );
      }
      await conn.execute('UPDATE orders SET total_amount = ? WHERE id = ?', [totalAmount, order.id]);
      await conn.commit();
    } catch (txErr) {
      await conn.rollback();
      throw txErr;
    } finally {
      conn.release();
    }

    const updated = await getOrderByCode(pool, order.order_code);
    return res.json({ order: updated });
  } catch (err) {
    if (err.status && err.code) {
      return sendError(res, err.status, err.code, err.message);
    }
    return next(err);
  }
});

app.patch('/api/orders/:order_code/status', requireStaff, async (req, res, next) => {
  try {
    await expireStaleOrders();
    const parsed = statusUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(res, 400, 'VALIDATION_ERROR', 'Status pesanan tidak valid.');
    }

    const [rows] = await pool.execute('SELECT * FROM orders WHERE order_code = ?', [
      req.params.order_code,
    ]);
    if (rows.length === 0) {
      return sendError(res, 404, 'NOT_FOUND', 'Pesanan tidak ditemukan.');
    }
    const order = rows[0];
    const check = validateStatusTransition({
      currentOrderStatus: order.order_status,
      nextOrderStatus: parsed.data.order_status,
      paymentStatus: order.payment_status,
    });
    if (!check.ok) {
      return sendError(res, 409, 'INVALID_TRANSITION', check.message);
    }

    await pool.execute('UPDATE orders SET order_status = ? WHERE id = ?', [
      parsed.data.order_status,
      order.id,
    ]);

    const updated = await getOrderByCode(pool, order.order_code);
    return res.json({ order: updated });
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
  console.error('[order-service]', err);
  return sendError(res, 500, 'INTERNAL_ERROR', 'Terjadi kesalahan pada order-service.');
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
  await expireStaleOrders();
  setInterval(expireStaleOrders, 60_000).unref();

  app.listen(PORT, () => {
    console.log(`order-service berjalan di port ${PORT}`);
  });
}

bootstrap();
