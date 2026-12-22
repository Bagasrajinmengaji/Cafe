import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import mysql from 'mysql2/promise';

export async function seedAdminAccount(pool, username, password, { overwritePassword = false } = {}) {
  if (!username || !password) return false;
  const hash = await bcrypt.hash(password, 10);
  if (overwritePassword) {
    await pool.execute(
      'INSERT INTO admins (username, password_hash) VALUES (?, ?) ON DUPLICATE KEY UPDATE password_hash = VALUES(password_hash)',
      [username, hash]
    );
    return true;
  }
  const [existing] = await pool.execute('SELECT id FROM admins WHERE username = ?', [username]);
  if (existing.length > 0) return false;
  await pool.execute('INSERT INTO admins (username, password_hash) VALUES (?, ?)', [username, hash]);
  return true;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const username = process.env.ADMIN_USERNAME?.trim();
  const password = process.env.ADMIN_PASSWORD;
  if (!username || !password) {
    console.error('ADMIN_USERNAME dan ADMIN_PASSWORD wajib diisi di environment.');
    process.exit(1);
  }
  const pool = mysql.createPool({
    host: process.env.DB_HOST || 'mysql',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'admin_user',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'db_admin',
    allowPublicKeyRetrieval: true,
  });
  try {
    await seedAdminAccount(pool, username, password, { overwritePassword: true });
    console.log(`Akun staf '${username}' berhasil disiapkan.`);
  } finally {
    await pool.end();
  }
}
