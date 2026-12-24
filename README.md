# Cafenan 23: Self-Ordering & Payment System (Pragmatic Microservices)

Aplikasi web pemesanan kafe berbasis **QR Code per meja** yang dibangun dengan arsitektur **Pragmatic Microservices** dalam satu monorepo Docker Compose. Pelanggan memindai QR di meja untuk memesan menu, menambahkan catatan kustom, dan membayar secara online (QRIS, E-Wallet, Virtual Account via Midtrans Snap) maupun tunai di kasir.

## Arsitektur Sistem

```mermaid
flowchart LR
    Customer["Pelanggan (HP / QR Meja)"] --> Gateway["Nginx API Gateway (:8080)"]
    Staff["Kasir & Dapur (Desktop /admin)"] --> Gateway

    Gateway -- "/" --> StaticUI["React Customer SPA"]
    Gateway -- "/api/menus" --> MenuSvc["menu-service :3001 (Express)"]
    Gateway -- "/api/orders" --> OrderSvc["order-service :3002 (Express)"]
    Gateway -- "/admin & /api/admin" --> AdminSvc["admin-service :3003 (Express)"]
    Gateway -- "/uploads (read-only)" --> Uploads[("Volume uploads_data")]

    OrderSvc -- "POST /internal/menus/batch (timeout 3s)" --> MenuSvc
    OrderSvc -- "Snap & Core API" --> Midtrans["Midtrans Sandbox"]

    MenuSvc --> Uploads
    MenuSvc --> DBMenu[("MySQL 8.4: db_menu")]
    OrderSvc --> DBOrder[("MySQL 8.4: db_order")]
    AdminSvc --> DBAdmin[("MySQL 8.4: db_admin")]
```

| Komponen | Teknologi | Port Internal | Tanggung Jawab |
| :--- | :--- | :--- | :--- |
| **API Gateway** | Nginx 1.27 Alpine | `80` -> `${APP_PORT:-8080}` | Menyajikan UI pelanggan, reverse proxy 3 service, rate limit, blokir `/internal/*` (403), sajikan `/uploads/` read-only. |
| **Frontend Pelanggan** | React 18 (Vite) + Tailwind v4 | Static | Murni antarmuka pelanggan mobile-first (tanpa kode admin). |
| **Menu Service** | Express.js (Node 20 ESM) | `3001` | CRUD katalog menu, validasi harga batch internal, upload foto (validasi *magic bytes* + konversi WebP <= 800 px via `sharp`). |
| **Order Service** | Express.js (Node 20 ESM) | `3002` | Kalkulasi total *zero-trust*, Midtrans Snap + Active Status Sync + webhook SHA-512, state machine dapur, ubah pesanan, rekap harian, expiry job. |
| **Admin Service** | Express.js (Node 20 ESM) | `3003` | Autentikasi staf JWT `HttpOnly`, skrip seed akun staf, serta menyajikan panel operasional desktop `/admin`. |
| **Database** | MySQL 8.4 (1 Container) | `3306` (internal) | 3 database terpisah (`db_menu`, `db_order`, `db_admin`) dengan 3 user terisolasi (tanpa `JOIN` lintas database). |

## Fitur Utama

### Pelanggan (Mobile-First)
- Deteksi dan kunci nomor meja otomatis dari QR (`/?table=05`), atau pilihan dropdown meja `01` sampai `20`.
- Filter kategori sticky, pencarian menu, indikator item `Habis`, dan catatan kustom per item (maks. 200 karakter).
- Dua metode bayar: **Tunai di Kasir** (menampilkan nomor meja besar) dan **Bayar Online** (Midtrans Snap + Active Status Sync).
- Halaman pelacakan `/order/:order_code` dengan *polling* 10 detik, tombol "Bayar Sekarang" (membuka ulang Snap tanpa duplikasi order), dan tombol "Cek Status Bayar".

### Operasional Staf (`/admin`, Desktop-First)
- **Antrean Pesanan 2 Kolom:** kolom kiri **Menunggu Pembayaran** (tunai diprioritaskan teratas) dan kolom kanan **Antrean Dapur & Barista** (`PAID` -> `PREPARING` -> `COMPLETED`).
- **Ubah Pesanan:** mendukung edit item pada pesanan tunai maupun pesanan lunas yang masih `PENDING` di dapur, otomatis menghitung selisih kurang/lebih bayar di kasir (tunai atau QRIS statis kasir).
- **Notifikasi Suara & Cetak Struk:** chime otomatis (Web Audio API, bisa dibisukan) saat pesanan baru masuk, serta tombol **Cetak Struk** berformat thermal 58mm/80mm (`window.print()`).
- **Kelola Menu:** CRUD menu, toggle ketersediaan 1 klik, serta upload foto otomatis menjadi WebP.
- **Rekap Harian:** ringkasan nyata dari database (Tunai di Laci, Online, Total Lunas) per tanggal lengkap dengan ekspor **Excel (`.xlsx`) berwarna** dan **CSV**.
- **Generator QR Meja:** membuat 20 QR Code otomatis mengikuti alamat/IP server aktif, siap unduh PNG per meja atau cetak A4 massal.

## Struktur Folder

```text
Cafe/
├── docker-compose.yml
├── .env.example
├── .gitattributes
├── README.md
├── DESIGN.md
├── prd_cafe_microservices.md
├── docs/
│   └── DOKUMENTASI.md
├── db/init/
│   ├── 01-schema.sql
│   ├── 02-seed-menu.sql
│   └── 03-users.sh
├── gateway/
│   ├── Dockerfile
│   └── nginx.conf
├── frontend/               # React Customer App (murni pelanggan)
└── backend/
    ├── menu/               # Menu Service (:3001)
    ├── order/              # Order Service (:3002)
    └── admin/              # Admin Service (:3003 + /admin desktop UI)
```

## Menjalankan Secara Lokal

### Prasyarat
- Docker Desktop (WSL 2 di Windows) atau Docker Engine + Docker Compose plugin di Linux.
- Node.js 20+ (opsional, hanya untuk menjalankan unit test langsung di host).

### Langkah Menjalankan
1. Salin file contoh environment lalu sesuaikan password dan kunci Midtrans Sandbox:
   ```powershell
   copy .env.example .env
   ```
2. Bangun dan nyalakan seluruh 5 container:
   ```powershell
   docker compose up -d --build
   docker compose ps
   ```
   Pastikan seluruh 5 container (`mysql`, `menu-service`, `order-service`, `admin-service`, `gateway`) berstatus **healthy**.
3. Akses di browser:
   - Pelanggan (simulasi QR Meja 05): `http://localhost:8080/?table=05`
   - Pelanggan (pilih meja manual): `http://localhost:8080/`
   - Layar Staf / Admin: `http://localhost:8080/admin` (login sesuai `ADMIN_USERNAME` dan `ADMIN_PASSWORD` di `.env`)

*(Jika mengubah file SQL di `db/init/`, reset volume database dengan `docker compose down -v` lalu `docker compose up -d --build`.)*

## Pengujian & Verifikasi

- **Unit Test Logika Inti (9 test):**
  ```powershell
  node --test backend/order/src/logic.test.js
  ```
- **Uji Blokir Endpoint Internal:** buka `http://localhost:8080/internal/menus/batch` di browser; gateway wajib mengembalikan HTTP `403 Forbidden`.
- **Uji Fault Isolation:**
  ```powershell
  docker compose stop menu-service
  ```
  Pembuatan pesanan baru mengembalikan HTTP `503 Service Unavailable`, sedangkan pelacakan `/order/:order_code` dan pemrosesan antrean di `/admin` tetap berjalan normal. Nyalakan kembali dengan `docker compose start menu-service`.
- **Uji Pembayaran Midtrans Sandbox:** gunakan simulator resmi Midtrans (`https://simulator.sandbox.midtrans.com/`) untuk BCA Virtual Account atau QRIS (salin URL gambar QR dari popup Snap -> tempel di simulator QRIS).

## Dokumentasi Lanjutan
- **Dokumentasi Teknis, Kontrak API, & Panduan Deploy VPS Ubuntu:** [docs/DOKUMENTASI.md](docs/DOKUMENTASI.md)
- **Product Requirements Document (PRD):** [prd_cafe_microservices.md](prd_cafe_microservices.md)
- **Panduan Desain Visual:** [DESIGN.md](DESIGN.md)
