# Product Requirements Document (PRD)
**Nama Proyek:** Cafe Self-Ordering & Payment System (Pragmatic Microservices)  
**Target Environment:** Docker Compose pada VPS Kampus (Ubuntu, RAM 8 GB, akses IP + Port, deploy via Nutty SSH)  
**Tim:** 1 Developer (Solo)

---

## 1. Ringkasan Produk
Aplikasi web berbasis QR Code yang memungkinkan pelanggan kafe memesan menu, menambahkan catatan kustomisasi per item, dan menyelesaikan pembayaran langsung dari ponsel, baik online (QRIS, E-Wallet, Virtual Account Bank) maupun tunai di kasir dengan menyebutkan nomor meja. Sistem dibangun dengan arsitektur **Pragmatic Microservices** (3 backend service + 1 API Gateway + 1 container MySQL dengan isolasi logis) agar memenuhi standar microservices dan tetap ringan. VPS (Ubuntu, 8 GB RAM) lebih dari cukup, sehingga limit memori dibuat longgar sebagai pengaman, bukan penghematan ketat.

**Strategi Pengerjaan:** Fokus bangun aplikasi web dulu dan jalankan lokal via Docker Compose (`docker compose up`). Konfigurasi VPS (Docker, firewall, deploy) dikerjakan setelah web berjalan, lihat Bagian 7.

---

## 2. Arsitektur & Tech Stack

| Komponen | Teknologi | Port Internal | Tanggung Jawab |
| :--- | :--- | :--- | :--- |
| **API Gateway & Web Server** | Nginx | `80` (di-map ke `${APP_PORT:-8080}`) | Menyajikan static build React pelanggan (SPA), reverse proxy `/api/menus`, `/api/orders`, `/api/admin`, serta `/admin`, dan memblokir `/internal/*` dari publik. |
| **Frontend (Pelanggan)** | React (Vite) + Tailwind CSS | Static | Murni UI Pelanggan (mobile-first), tanpa kode admin. Arah visual mengikuti [DESIGN.md](DESIGN.md) (nama kafe: **Cafenan 23**). |
| **Menu Service** | Express.js (Node.js 20+) | `3001` | CRUD katalog menu, kategori, status ketersediaan, upload foto WebP, serta endpoint internal validasi harga batch. |
| **Order Service** | Express.js (Node.js 20+) | `3002` | Pembuatan pesanan, kalkulasi total di backend, catatan kustom, integrasi Midtrans Snap + Active Sync, dan status dapur. |
| **Admin Service** | Express.js (Node.js 20+) | `3003` | Autentikasi staf (`db_admin`), skrip seed akun staf, serta menyajikan panel operasional `/admin` langsung dari backend. |
| **Database** | MySQL 8.4 (1 Container) | `3306` (tidak di-publish ke host) | Menampung 3 database terpisah (`db_menu`, `db_order`, dan `db_admin`) dengan 3 user MySQL berbeda (nol SQL `JOIN` lintas database). |

---

## 3. Fitur & User Flow

### A. Alur Pelanggan (Customer - Mobile First)
1. **Scan QR Meja:** Pelanggan memindai QR Code di meja (menggunakan kamera bawaan HP) yang membuka `http://<IP>:<PORT>/?table=05`.
2. **Deteksi Meja Otomatis:** Parameter `table` otomatis terbaca dan terkunci di header. Jika parameter kosong, tampilkan dropdown pemilihan nomor meja.
3. **Pilih Menu & Catatan Kustom:** Pelanggan memfilter menu berdasarkan kategori, memilih item (menu `is_available = false` tetap tampil dengan label "Habis" dan tidak bisa dipilih), mengatur jumlah, dan mengisi **catatan kustom** (maks. 200 karakter, misal: *"es dipisah, less sugar"*).
4. **Checkout & Pembayaran (pilih metode: Online atau Tunai di Kasir):**
   - **Tunai:** frontend mengirim `payment_method: "CASH"`. Pesanan dibuat berstatus `UNPAID` tanpa `snap_token`. Layar konfirmasi menampilkan `order_code` dan nomor meja besar: *"Sebutkan nomor meja X di kasir"*. Kasir mencari pesanan lalu menekan "Terima Tunai" setelah uang diterima.
   - **Online (Midtrans Snap):**
     - Frontend mengirim `table_number`, `payment_method: "ONLINE"`, dan array `[{ menu_id, quantity, custom_note }]`.
     - `order-service` memvalidasi harga ke `menu-service`, menghitung total, membuat transaksi Midtrans Snap (QRIS, GoPay, ShopeePay, BCA/BNI/BRI/Mandiri/Permata VA) dengan masa berlaku 30 menit (sama dengan expiry pesanan), dan mengembalikan `snap_token` + `order_code`.
     - Frontend memuat `snap.js` memakai Client Key dari env Vite (`VITE_MIDTRANS_CLIENT_KEY`; URL Sandbox saat dev) dan membuka popup `window.snap.pay(snap_token)`.
   - Nomor meja harus ada di daftar meja valid (`TABLE_COUNT` di env, default 20). Maksimal 3 pesanan tunai `UNPAID` per meja pada satu waktu.
5. **Verifikasi Pembayaran Online (Active Status Sync, hanya `ONLINE`):**
   - Karena VPS hanya menggunakan IP + Port (tanpa HTTPS/domain), setelah popup Snap selesai (`onSuccess`/`onPending`), frontend memanggil `POST /api/orders/:order_code/sync-payment`.
   - `order-service` menembak langsung API Midtrans `GET /v2/{order_code}/status` untuk memverifikasi status pembayaran secara aman.
   - Endpoint bersifat idempotent: jika `payment_status` di DB sudah `PAID`/`FAILED`, langsung kembalikan dari DB tanpa memanggil Midtrans.
6. **Pelacakan Status Pesanan:** Pelanggan diarahkan ke halaman `/order/:order_code` yang melakukan *polling* tiap 10 detik untuk memantau status (`PENDING` → `PREPARING` → `COMPLETED`) serta tombol manual "Cek Status Bayar" (khusus pesanan online). Jika masih `UNPAID`, respons menyertakan `snap_token` sehingga tombol "Bayar Sekarang" bisa membuka ulang popup tanpa membuat pesanan baru.

### B. Alur Admin / Kasir (`/admin`)
0. **Satu jenis akun staf (kasir/admin):** semua staf punya hak yang sama: kelola menu, terima tunai, sync bayar, dan update status dapur. Akun dibuat lewat skrip seed, tanpa layar manajemen user.
1. Login menggunakan JWT di `HttpOnly` cookie (`SameSite=Lax`, **tanpa** flag `Secure` karena akses HTTP). Tersedia logout yang menghapus cookie. `JWT_SECRET` dipakai bersama oleh kedua service agar `menu-service` bisa memverifikasi JWT admin secara stateless.
2. **Manajemen Pesanan:** Melihat daftar pesanan masuk, nomor meja, catatan kustom, status pembayaran, tombol "Sync Bayar" (online), tombol "Terima Tunai" (tunai), tombol "Ubah Pesanan" (untuk pesanan tunai maupun pesanan lunas yang masih `PENDING` di dapur; jika ada selisih nominal, diselesaikan langsung di kasir lewat tunai atau QRIS statis kasir), tombol "Cetak Struk" (format thermal 58mm/80mm via `window.print()`), tombol update status dapur, serta notifikasi suara (Web Audio API, dapat dibisukan) saat pesanan baru masuk pada *polling* 10 detik.
3. **Manajemen Menu:** CRUD menu (nama, kategori, harga, URL gambar, toggle `is_available`). Foto menu diganti staf lewat **upload file** dari perangkat (JPG/PNG/WebP, maks 2 MB) atau dengan menempelkan URL gambar; server otomatis mengubah upload menjadi **WebP**. Foto bawaan hanyalah placeholder di `/images/menu/*.webp` yang disajikan Nginx. Kasir dapat langsung mengubah menu, mis. menandai habis atau mengoreksi harga.
4. **Rekap Penjualan Harian:** Ringkasan transaksi lunas per tanggal (total Tunai di laci, total Online, total penjualan lunas) beserta tombol unduh CSV.
5. **Generator & Cetak QR Meja:** Membuat QR Code `Meja 01` s.d. `Meja 20` otomatis mengikuti alamat server/VPS aktif, lengkap dengan unduh PNG per meja dan cetak massal A4.

---

## 4. Desain Database (MySQL)

### Database 1: `db_menu` (User: `menu_user`)
- **`menus`**:
  - `id` INT AUTO_INCREMENT PRIMARY KEY
  - `name` VARCHAR(100) NOT NULL
  - `category` VARCHAR(50) NOT NULL
  - `price` INT NOT NULL
  - `image_url` VARCHAR(255)
  - `is_available` BOOLEAN DEFAULT TRUE
  - `deleted_at` TIMESTAMP NULL (soft delete)
  - `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP

### Database 2: `db_admin` (User: `admin_user`)
- **`admins`**:
  - `id` INT AUTO_INCREMENT PRIMARY KEY
  - `username` VARCHAR(50) UNIQUE NOT NULL
  - `password_hash` VARCHAR(255) NOT NULL

### Database 3: `db_order` (User: `order_user`)
- **`orders`**:
  - `id` INT AUTO_INCREMENT PRIMARY KEY
  - `order_code` VARCHAR(40) UNIQUE NOT NULL (format acak, mis. `CAFE-YYMMDD-<8 hex>`, tidak berurutan karena endpoint detail bersifat publik)
  - `table_number` VARCHAR(10) NOT NULL
  - `total_amount` INT NOT NULL
  - `payment_status` ENUM('UNPAID', 'PAID', 'FAILED') DEFAULT 'UNPAID'
  - `payment_method` ENUM('ONLINE', 'CASH') NOT NULL
  - `payment_type` VARCHAR(50) NULL (jenis dari Midtrans; `cash` untuk tunai)
  - `paid_at` TIMESTAMP NULL
  - `snap_token` VARCHAR(255) NULL
  - `order_status` ENUM('PENDING', 'PREPARING', 'COMPLETED', 'CANCELLED') DEFAULT 'PENDING'
  - `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP
- **`order_items`**:
  - `id` INT AUTO_INCREMENT PRIMARY KEY
  - `order_id` INT NOT NULL (FK → `orders.id`)
  - `menu_id` INT NOT NULL (referensi logis ke `db_menu.menus.id`)
  - `menu_name_snapshot` VARCHAR(100) NOT NULL
  - `price_at_order` INT NOT NULL
  - `quantity` INT NOT NULL
  - `custom_note` VARCHAR(255) NULL

---

## 5. Kontrak API

### Menu Service (`:3001`)
- `GET /health` — Health check container.
- `GET /api/menus` — Daftar menu aktif (publik).
- `GET /api/menus/all` — Semua menu termasuk yang nonaktif (JWT staf).
- `POST /api/menus` — Tambah menu (JWT staf).
- `PUT /api/menus/:id` — Edit menu/ketersediaan (JWT staf).
- `DELETE /api/menus/:id` — Soft delete menu (JWT staf).
- `POST /api/menus/:id/image` — Upload foto menu (JWT staf, `multipart/form-data`, field `image`). Validasi: tipe JPG/PNG/WebP diperiksa dari isi file (bukan hanya ekstensi), maks 2 MB. File disimpan dengan nama acak di volume `uploads`, **dikonversi ke WebP dan dikecilkan** (sisi terpanjang maks 800 px, kualitas 80, memakai `sharp`), `image_url` diisi `/uploads/<nama>.webp`, dan file lama hasil upload dihapus. Respons berisi `image_url` baru.
- `POST /internal/menus/batch` — **Internal only** (diblokir Nginx). Menerima `{ ids: [1, 2] }`, mengembalikan detail harga & ketersediaan asli dari `db_menu`.

### Admin Service (`:3003`)
- `GET /health` — Health check container.
- `GET /admin` — Panel operasional staf (kasir, dapur, kelola menu) yang disajikan langsung dari backend.
- `POST /api/admin/auth/login` — Login staf (set `HttpOnly` JWT cookie).
- `POST /api/admin/auth/logout` — Hapus cookie JWT.
- `GET /api/admin/auth/me` — Cek sesi login staf aktif.

### Order Service (`:3002`)
- `GET /health` — Health check container.
- `POST /api/orders` — Buat pesanan baru (validasi harga ke `menu-service` dengan timeout 3 detik + generate `snap_token` Midtrans).
- `GET /api/orders/:order_code` — Ambil detail & status pesanan (publik).
- `POST /api/orders/:order_code/sync-payment` — Verifikasi status bayar langsung ke Midtrans Core API.
- `POST /api/orders/midtrans-webhook` — Endpoint webhook (verifikasi SHA-512 signature). **Opsional/fase akhir**: Midtrans umumnya butuh HTTPS publik, jadi jalur utama tetap `sync-payment`.
- `GET /api/orders/summary?date=YYYY-MM-DD` — Rekap penjualan harian (total tunai, online, jumlah & daftar pesanan `PAID`) (JWT staf).
- `GET /api/orders` — Daftar semua pesanan (JWT staf).
- `PATCH /api/orders/:order_code/status` — Update `order_status` (JWT staf).
- `POST /api/orders/:order_code/confirm-cash` — Tandai tunai diterima: `payment_status = PAID` (JWT staf, hanya untuk `payment_method = CASH`).
- `PUT /api/orders/:order_code/items` — Staf mengganti seluruh isi pesanan (tambah/ubah/hapus item) dengan body yang sama seperti `items` di `POST /api/orders`. Diizinkan selama `order_status = PENDING` (untuk tunai maupun pesanan yang sudah `PAID`, kecuali `ONLINE + UNPAID` yang nominalnya masih terikat Midtrans); selain itu HTTP `409`. Harga divalidasi ulang ke `menu-service`, `total_amount` dihitung ulang, `order_items` diganti dalam satu transaksi DB, dan respons menyertakan `previous_total` serta `price_difference` untuk penyesuaian bayar di kasir (tunai/QRIS statis kasir).

`POST /api/orders` menerima `{ table_number, payment_method, items: [{ menu_id, quantity (1-20), custom_note (maks 200) }] }`. Respons sukses: `{ order_code, total_amount, snap_token | null }`. Error memakai format `{ error: { code, message } }` dengan kode 400 (validasi), 409 (item tidak tersedia), 503 (menu-service mati). Pesanan ditolak (HTTP `409`) bila ada item `is_available = false` atau sudah soft-deleted.

## 5b. Aturan Status Pesanan
- `payment_status`: `UNPAID` → `PAID` (Midtrans sukses atau kasir konfirmasi tunai) atau `FAILED` (Midtrans `expire`/`cancel`/`deny`).
- Mapping Midtrans: `settlement`/`capture` → `PAID`; `pending` → tetap `UNPAID`; `expire`/`cancel`/`deny` → `FAILED`.
- `order_status`: `PENDING` → `PREPARING` → `COMPLETED`. Masuk `PREPARING` hanya jika `payment_status = PAID`. `CANCELLED` hanya dari `PENDING`.
- Total dan harga hanya berubah lewat `PUT /api/orders/:order_code/items` selama `order_status = PENDING` (kecuali `ONLINE + UNPAID` yang nominalnya terikat Midtrans). Jika pesanan sudah `PAID`, selisih kurang/lebih bayar diselesaikan langsung oleh kasir (tunai atau QRIS statis kasir). Pesanan yang sudah `PREPARING` atau `COMPLETED` tidak bisa diedit; tambahan item dibuat sebagai pesanan baru di meja yang sama.
- **Kedaluwarsa:** pesanan `UNPAID` otomatis `CANCELLED` (job interval di `order-service`): 30 menit untuk online, 60 menit untuk tunai. Pesanan `CANCELLED` tidak bisa dihidupkan lagi: `sync-payment`/`confirm-cash` menolaknya (HTTP `409`), dan transaksi Snap sudah kedaluwarsa di Midtrans pada menit ke-30.

## 5c. Struktur Repo & Inisialisasi
```
cafe/
  docker-compose.yml  .env.example  .gitattributes
  gateway/nginx.conf
  frontend/            (React + Vite)
  backend/menu/  backend/order/  backend/admin/
  db/init/01-schema.sql  02-seed-menu.sql  03-users.sh
```
- `db/init/*.sql` & `03-users.sh` dipasang ke `docker-entrypoint-initdb.d`: membuat `db_menu`, `db_order`, `db_admin`, ketiga user dengan GRANT terbatas, tabel, dan contoh menu. Skrip hanya berjalan saat volume baru dibuat; jika skema berubah saat dev, hapus volume (`docker compose down -v`).
- Akun staf pertama dibuat otomatis saat boot atau lewat skrip `npm run seed:admin` di `admin-service` (username/password dari env).
- Rate limit Nginx pada `POST /api/orders` dan login; batas ukuran body 100 KB (kecuali `POST /api/menus/*/image`: 3 MB).
- Volume Docker `uploads`: ditulis `menu-service`, dibaca-saja oleh Nginx dan disajikan di `/uploads/`.
- Test: unit test untuk kalkulasi total dan transisi status; satu skenario manual end-to-end.

---

## 6. Standar Keamanan & Operasional
- **Zero Trust Frontend Price:** Total harga wajib dihitung ulang di `order-service` menggunakan data dari `menu-service`.
- **Fault Isolation:** Jika `menu-service` mati (`docker stop`), `order-service` mengembalikan HTTP `503` saat membuat pesanan baru, namun pelanggan tetap bisa melacak pesanan lama dan kasir tetap bisa memproses pesanan aktif.
- **Validasi Input:** Gunakan `Zod` di seluruh endpoint dan *parameterized queries* (`mysql2/promise`).
- **Resource Limits (VPS 8 GB):** `mysql: 1G`, `menu-service: 256M`, `order-service: 256M`, `admin-service: 256M`, `gateway: 128M` (total ±1,9 GB, sisa RAM untuk OS/Docker). MySQL: `--innodb-buffer-pool-size=256M --max-connections=100`.
- **Restart & Health:** `restart: unless-stopped` semua container; `depends_on` dengan `condition: service_healthy` (MySQL, menu-service) memakai endpoint `/health`.
- **Zona waktu:** `TZ=Asia/Jakarta` di semua container (termasuk MySQL) agar `order_code` dan perhitungan kedaluwarsa konsisten.
- **Log:** Driver `json-file` dengan `max-size: 10m`, `max-file: 3` agar disk tidak penuh.
- **Environment:** `MIDTRANS_SERVER_KEY` hanya boleh ada di `.env` backend. Semua file skrip/SQL wajib menggunakan line ending **LF** (penting karena dikembangkan di Windows, dijalankan di Ubuntu; tambahkan `.gitattributes` `* text=auto eol=lf`). `.env` tidak boleh di-commit; sediakan `.env.example`.

---

## 7. Fase Pengerjaan
1. **Web lokal (tanpa Midtrans):** DB init SQL, menu-service, order-service, frontend, Nginx via `docker compose up`. Alur **tunai + admin/kasir** selesai penuh dulu karena tidak butuh akun Midtrans.
2. **Midtrans Sandbox:** daftar akun gratis di dashboard Midtrans, ambil Sandbox Server Key & Client Key, lalu tambahkan alur online dan uji dari HP.
3. **Konfigurasi VPS Ubuntu:** install Docker Engine + Compose plugin, `ufw allow 22` dan `ufw allow <APP_PORT>` (port 3306/3001/3002 tidak dibuka), clone repo, isi `.env`, `docker compose up -d --build`. Opsional: swap 2 GB.
