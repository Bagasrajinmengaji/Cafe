# Dokumentasi Teknis & Panduan Operasional: Cafenan 23

Dokumen ini merangkum arsitektur microservices, skema database, kontrak API, aturan status pesanan, serta langkah deploy ke VPS Ubuntu 8 GB untuk proyek **Cafenan 23**.

---

## 1. Isolasi Database & Batas Resource

Meskipun dijalankan dalam satu container `mysql:8.4` agar hemat RAM, isolasi data antar microservice ditegakkan di level database dan hak akses user:

| Service | Database | User MySQL | Hak Akses | Batas Memori |
| :--- | :--- | :--- | :--- | :--- |
| `menu-service` (`:3001`) | `db_menu` | `menu_user` | `SELECT, INSERT, UPDATE, DELETE` pada `db_menu.*` | `256M` |
| `order-service` (`:3002`) | `db_order` | `order_user` | `SELECT, INSERT, UPDATE, DELETE` pada `db_order.*` | `256M` |
| `admin-service` (`:3003`) | `db_admin` | `admin_user` | `SELECT, INSERT, UPDATE, DELETE` pada `db_admin.*` | `256M` |
| `mysql` (`:3306`, internal) | Semua | `root` (init saja) | Tidak di-publish ke host | `1G` (`innodb_buffer_pool_size=256M`) |
| `gateway` (`:80` -> `${APP_PORT}`) | - | - | Membaca volume `uploads_data` (`:ro`) | `128M` |

- Seluruh container memakai zona waktu `TZ=Asia/Jakarta`, kebijakan `restart: unless-stopped`, serta rotasi log `json-file` (`max-size: 10m`, `max-file: 3`).
- Autentikasi lintas service bersifat *stateless*: `admin-service` menerbitkan JWT di cookie `HttpOnly` (`SameSite=Lax`, `path=/`) menggunakan `JWT_SECRET`, lalu `menu-service` dan `order-service` memverifikasi cookie tersebut secara mandiri.

---

## 2. Skema Database

### `db_menu.menus`
| Kolom | Tipe | Keterangan |
| :--- | :--- | :--- |
| `id` | `INT PK AI` | ID menu |
| `name` | `VARCHAR(100)` | Nama menu |
| `category` | `VARCHAR(50)` | Kategori (`Kopi`, `Roti & Pastry`, `Camilan`, dll.) |
| `price` | `INT` | Harga dalam Rupiah (bilangan bulat) |
| `description` | `VARCHAR(255) NULL` | Deskripsi singkat |
| `image_url` | `VARCHAR(255) NULL` | `/images/menu/*.webp`, `/uploads/*.webp`, atau URL manual |
| `is_available` | `BOOLEAN` | `TRUE` tersedia, `FALSE` tampil berlabel "Habis" |
| `deleted_at` | `TIMESTAMP NULL` | Soft delete |
| `created_at` | `TIMESTAMP` | Waktu dibuat |

### `db_admin.admins`
| Kolom | Tipe | Keterangan |
| :--- | :--- | :--- |
| `id` | `INT PK AI` | ID akun staf |
| `username` | `VARCHAR(50) UNIQUE` | Username login staf |
| `password_hash` | `VARCHAR(255)` | Hash `bcryptjs` (cost 10) |
| `created_at` | `TIMESTAMP` | Waktu dibuat |

### `db_order.orders`
| Kolom | Tipe | Keterangan |
| :--- | :--- | :--- |
| `id` | `INT PK AI` | ID internal pesanan |
| `order_code` | `VARCHAR(40) UNIQUE` | Kode acak publik (`CAFE-YYMMDD-<8 hex>`) |
| `table_number` | `VARCHAR(10)` | Dinormalisasi 2 digit (`01`..`20`) |
| `total_amount` | `INT` | Total akhir yang dihitung ulang di backend |
| `payment_status` | `ENUM('UNPAID','PAID','FAILED')` | Status pembayaran |
| `payment_method` | `ENUM('ONLINE','CASH')` | Metode pembayaran pilihan pelanggan |
| `payment_type` | `VARCHAR(50) NULL` | Channel Midtrans (`qris`, `bank_transfer`, dll.) atau `cash` |
| `paid_at` | `TIMESTAMP NULL` | Waktu lunas |
| `snap_token` | `VARCHAR(255) NULL` | Token Midtrans Snap (dikembalikan publik hanya saat `UNPAID`) |
| `order_status` | `ENUM('PENDING','PREPARING','COMPLETED','CANCELLED')` | Status operasional dapur |
| `created_at` | `TIMESTAMP` | Waktu pesanan dibuat |

### `db_order.order_items`
| Kolom | Tipe | Keterangan |
| :--- | :--- | :--- |
| `id` | `INT PK AI` | ID baris item |
| `order_id` | `INT FK` | Merujuk ke `orders.id` (`ON DELETE CASCADE`) |
| `menu_id` | `INT` | Referensi logis ke `db_menu.menus.id` |
| `menu_name_snapshot` | `VARCHAR(100)` | Salinan nama menu saat transaksi |
| `price_at_order` | `INT` | Salinan harga saat transaksi (kebal perubahan harga kemudian) |
| `quantity` | `INT` | Jumlah per baris (1 sampai 20) |
| `custom_note` | `VARCHAR(255) NULL` | Catatan kustom pelanggan (maks. 200 karakter) |

---

## 3. Kontrak API

Seluruh respons error memakai format seragam:
```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Pesan error berbahasa Indonesia"
  }
}
```

### A. Admin Service (`:3003`)
| Method | Endpoint | Akses | Fungsi |
| :--- | :--- | :--- | :--- |
| `GET` | `/health` | Internal | Health check koneksi `db_admin` |
| `GET` | `/admin` | Publik | Menyajikan panel desktop operasional staf |
| `POST` | `/api/admin/auth/login` | Publik (rate limit) | Verifikasi login staf, set `HttpOnly` cookie `token` |
| `POST` | `/api/admin/auth/logout` | Publik | Menghapus cookie `token` |
| `GET` | `/api/admin/auth/me` | JWT Staf | Mengembalikan `{ username }` sesi aktif |

### B. Menu Service (`:3001`)
| Method | Endpoint | Akses | Fungsi |
| :--- | :--- | :--- | :--- |
| `GET` | `/health` | Internal | Health check koneksi `db_menu` |
| `GET` | `/api/menus` | Publik | Katalog menu aktif (`deleted_at IS NULL`, termasuk item habis) |
| `GET` | `/api/menus/all` | JWT Staf | Seluruh menu non-hapus untuk panel staf |
| `POST` | `/api/menus` | JWT Staf | Tambah menu baru |
| `PUT` | `/api/menus/:id` | JWT Staf | Ubah data menu atau toggle `is_available` |
| `DELETE` | `/api/menus/:id` | JWT Staf | Soft delete menu dan hapus file upload lama (jika ada) |
| `POST` | `/api/menus/:id/image` | JWT Staf | Upload foto (`multipart/form-data`, field `image`, maks 2 MB, cek *magic bytes*, konversi ke WebP <= 800 px) |
| `POST` | `/internal/menus/batch` | Internal Only | Diblokir Nginx (`403`). Dipanggil `order-service` untuk validasi harga asli |

### C. Order Service (`:3002`)
| Method | Endpoint | Akses | Fungsi |
| :--- | :--- | :--- | :--- |
| `GET` | `/health` | Internal | Health check koneksi `db_order` |
| `POST` | `/api/orders` | Publik (rate limit) | Buat pesanan (`CASH` atau `ONLINE`), validasi harga ke `menu-service` (timeout 3 dtk), batas maks 3 tunai `UNPAID` per meja |
| `GET` | `/api/orders/:order_code` | Publik | Detail & status pesanan (`snap_token` hanya tampil jika `ONLINE` + `UNPAID`) |
| `POST` | `/api/orders/:order_code/sync-payment` | Publik | Cek status langsung ke Midtrans Core API (`GET /v2/{order_code}/status`), bersifat idempotent |
| `POST` | `/api/orders/midtrans-webhook` | Publik (Midtrans) | Webhook opsional dengan verifikasi signature SHA-512 (`timingSafeEqual`) |
| `GET` | `/api/orders` | JWT Staf | Daftar pesanan (mendukung filter `?table=05`) beserta item |
| `GET` | `/api/orders/summary` | JWT Staf | Rekap penjualan harian (`?date=YYYY-MM-DD`): total tunai, online, dan daftar transaksi `PAID` |
| `POST` | `/api/orders/:order_code/confirm-cash` | JWT Staf | Konfirmasi uang tunai diterima (`payment_status = PAID`) |
| `PUT` | `/api/orders/:order_code/items` | JWT Staf | Ubah item pesanan selama `order_status = PENDING` (kecuali `ONLINE + UNPAID`); mengembalikan `previous_total` & `price_difference` |
| `PATCH` | `/api/orders/:order_code/status` | JWT Staf | Ubah status dapur (`PREPARING`, `COMPLETED`, `CANCELLED`) sesuai state machine |

---

## 4. Aturan Status & Pembayaran

- **Transisi `order_status`:**
  - `PENDING` -> `PREPARING`: wajib `payment_status = PAID` (selain itu HTTP `409`).
  - `PREPARING` -> `COMPLETED`: diizinkan.
  - `PENDING` -> `CANCELLED`: hanya saat belum diproses dapur.
  - Status `COMPLETED` dan `CANCELLED` bersifat final (tidak dapat diubah lagi).
- **Pemetaan status Midtrans:**
  - `settlement` / `capture` (bukan `deny`/`challenge`) -> `PAID`.
  - `pending` -> tetap `UNPAID`.
  - `expire` / `cancel` / `deny` -> `FAILED` (dan `order_status` menjadi `CANCELLED` jika masih `PENDING`).
- **Kedaluwarsa otomatis (job interval 60 detik di `order-service`):**
  - `ONLINE + UNPAID + PENDING` > 30 menit -> `CANCELLED` + `FAILED` (selaras dengan expiry 30 menit di Midtrans Snap).
  - `CASH + UNPAID + PENDING` > 60 menit -> `CANCELLED`.
- **Ubah Pesanan pada order lunas (`PAID + PENDING`):**
  - Jika pelanggan menambah/mengganti menu sebelum dimasak, kasir mengedit item di modal **Ubah Pesanan**. Sistem menghitung ulang total dari `menu-service` dan menampilkan selisih kurang/lebih bayar untuk diselesaikan langsung di kasir (tunai atau QRIS statis kasir).

---

## 5. Panduan Deploy ke VPS Ubuntu (8 GB RAM via Nutty SSH)

### 1. Pasang Docker Engine & Compose Plugin di Ubuntu
```bash
sudo apt update && sudo apt install -y ca-certificates curl git ufw
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER
newgrp docker
docker compose version
```

### 2. Atur Firewall (`ufw`)
Buka hanya port SSH (`22`) dan port publik aplikasi (`8080`, atau sesuaikan `APP_PORT`). Port `3306`, `3001`, `3002`, dan `3003` **tidak perlu dibuka**.
```bash
sudo ufw allow 22/tcp
sudo ufw allow 8080/tcp
sudo ufw enable
sudo ufw status
```

### 3. Clone Repository & Siapkan `.env`
```bash
git clone https://github.com/Bagasrajinmengaji/Cafe.git
cd Cafe
cp .env.example .env
nano .env
```
Isi seluruh nilai di `.env` dengan password baru yang kuat (`MYSQL_ROOT_PASSWORD`, `MENU_DB_PASSWORD`, `ORDER_DB_PASSWORD`, `ADMIN_DB_PASSWORD`, `JWT_SECRET` minimal 32 karakter acak, `ADMIN_PASSWORD`), serta `MIDTRANS_SERVER_KEY` dan `VITE_MIDTRANS_CLIENT_KEY` (Sandbox untuk uji coba, atau Production setelah verifikasi bisnis Midtrans disetujui).

### 4. Bangun & Jalankan Stack
```bash
docker compose up -d --build
docker compose ps
```
Verifikasi seluruh 5 container berstatus `healthy`, lalu buka:
- `http://<IP_VPS>:8080/?table=01`
- `http://<IP_VPS>:8080/admin` -> buka tab **QR Meja** (Base URL otomatis terisi `http://<IP_VPS>:8080`) -> cetak QR untuk ditempel di meja.

### 5. Perintah Operasional Rutin di VPS
- **Update kode terbaru dari GitHub:**
  ```bash
  git pull origin main
  docker compose up -d --build
  ```
- **Reset password akun admin dari `.env`:**
  ```bash
  docker compose exec admin-service npm run seed:admin
  ```
- **Backup database harian (`mysqldump`):**
  ```bash
  docker compose exec -T mysql mysqldump -u root -p"$MYSQL_ROOT_PASSWORD" --databases db_menu db_order db_admin > backup-$(date +%F).sql
  ```
- **Lihat log container saat troubleshooting:**
  ```bash
  docker compose logs -f --tail=50 order-service menu-service admin-service gateway
  ```
