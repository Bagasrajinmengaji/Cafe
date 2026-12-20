# SUPERPROMPT — Cafe Self-Ordering Microservices

Salin seluruh teks di dalam blok di bawah ini dan tempelkan ke Agent Antigravity.

---

```text
Kamu adalah Senior Full-Stack & DevOps Engineer. Bangun proyek "Cafe Self-Ordering & Payment System" dengan arsitektur Pragmatic Microservices di dalam 1 Monorepo.

### 1. TECH STACK & BATASAN KETAT (WAJIB DIPATUHI)
- **Frontend:** React (Vite) + Tailwind CSS (mobile-first untuk pelanggan, bersih & fungsional untuk admin).
- **Backend:** Express.js (Node.js 20+, ESM) terbagi menjadi TEPAT 2 service:
  1. `menu-service` (Port 3001)
  2. `order-service` (Port 3002)
- **Database:** 1 container MariaDB 11.4 dengan 2 database terpisah (`db_menu` dan `db_order`) serta 2 user MariaDB terpisah dengan hak akses terbatas. DILARANG melakukan SQL JOIN lintas database.
- **Gateway:** Nginx (Port 80 internal, diekspos via `${APP_PORT:-8080}`) untuk menyajikan static build React (SPA), reverse proxy `/api/menus` dan `/api/orders`, serta MEMBLOKIR `/internal/*` (return 403).
- **Payment Gateway:** Midtrans Snap (Mode Sandbox) di dalam `order-service` menggunakan `fetch` & `crypto` bawaan Node.js.
  - Aktifkan metode: `other_qris`, `gopay`, `shopeepay`, `bca_va`, `bni_va`, `bri_va`, `mandiri_va`, `permata_va`.
  - Karena deployment menggunakan VPS IP + Port (tanpa domain/HTTPS), gunakan **Active Status Sync** (`POST /api/orders/:order_code/sync-payment` yang memanggil `GET https://api.sandbox.midtrans.com/v2/{order_code}/status`) sebagai mekanisme utama verifikasi pembayaran. Tetap sediakan endpoint `POST /api/orders/midtrans-webhook` dengan verifikasi SHA-512 signature (`crypto.timingSafeEqual`).
- **DILARANG:** Menambah Redis, RabbitMQ, WebSocket/chat real-time, atau service tambahan lain. Untuk kustomisasi pesanan, gunakan kolom teks `custom_note` (maks. 200 karakter) per item.

### 2. STRUKTUR MONOREPO
Buat struktur folder persis seperti ini:
cafe-microservices/
├── docker-compose.yml
├── .env.example
├── database/
│   └── init.sql
├── gateway/
│   ├── Dockerfile          # Multi-stage: build frontend React -> copy ke Nginx
│   └── nginx.conf
├── menu-service/
│   ├── Dockerfile
│   ├── package.json
│   └── src/
├── order-service/
│   ├── Dockerfile
│   ├── package.json
│   └── src/
└── frontend/
    ├── package.json
    ├── index.html          # Muat script Midtrans Snap Sandbox
    └── src/

### 3. ATURAN KEAMANAN & ARSITEKTUR WAJIB
1. **Kalkulasi Harga di Backend:** Frontend HANYA boleh mengirim `table_number` dan `items: [{ menu_id, quantity, custom_note }]`. `order-service` WAJIB memanggil `POST http://menu-service:3001/internal/menus/batch` dengan timeout 3 detik (`AbortSignal.timeout(3000)`) untuk mengambil harga asli dan status `is_available`. Jika `menu-service` mati, kembalikan HTTP `503 Service Unavailable`.
2. **Data Snapshot:** Simpan `menu_name_snapshot` dan `price_at_order` di `db_order.order_items` agar perubahan harga di `db_menu` tidak merusak riwayat transaksi.
3. **Validasi & Query Aman:** Gunakan `zod` untuk validasi request body dan `mysql2/promise` dengan parameterized query.
4. **Autentikasi Admin:** Gunakan JWT yang disimpan di `HttpOnly` cookie untuk endpoint admin (CRUD menu, list semua order, update status order).
5. **QR Meja Otomatis:** Di React, baca query parameter `/?table=05` dan kunci nomor meja di UI. Jika kosong, tampilkan dropdown nomor meja (01–20).
6. **Hemat RAM VPS:** Di `docker-compose.yml`, pasang `healthcheck` untuk MariaDB, `depends_on: condition: service_healthy`, dan `deploy.resources.limits.memory` (`mariadb: 384M`, `menu-service: 128M`, `order-service: 128M`, `gateway: 64M`).

### 4. TAHAPAN EKSEKUSI (KERJAKAN BERTAHAP)
Kerjakan proyek ini dalam 5 tahap secara berurutan. Setelah selesai satu tahap, verifikasi file dan syntax sebelum lanjut ke tahap berikutnya:
- **Tahap 1 (Infrastruktur & DB):** Buat `.env.example`, `docker-compose.yml`, `gateway/nginx.conf`, dan `database/init.sql` (termasuk seed data 8 menu cafe dan 1 akun admin default dengan password ter-hash bcrypt).
- **Tahap 2 (Menu Service):** Bangun `menu-service` lengkap (`GET /health`, CRUD `/api/menus`, dan `POST /internal/menus/batch`) + `Dockerfile`.
- **Tahap 3 (Order Service + Midtrans):** Bangun `order-service` lengkap (auth admin, buat order + validasi ke `menu-service`, integrasi Midtrans Snap, `sync-payment`, webhook SHA-512, update status) + `Dockerfile`.
- **Tahap 4 (Frontend React + Tailwind):** Bangun UI Pelanggan (Katalog, Filter Kategori, Keranjang + `custom_note`, Checkout Midtrans Snap, Halaman Status Order dengan polling 10 detik) dan Dashboard Admin (`/admin` untuk kelola pesanan & menu) + `gateway/Dockerfile` multi-stage.
- **Tahap 5 (Verifikasi):** Pastikan semua file menggunakan line ending LF, tidak ada `MIDTRANS_SERVER_KEY` yang bocor ke frontend, dan berikan perintah singkat untuk menjalankan `docker compose up -d --build` serta cara menguji *fault isolation* (mematikan `menu-service` saat `order-service` tetap berjalan).

Mulai dari **Tahap 1** sekarang.
```