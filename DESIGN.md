# DESIGN.md: Cafenan 23

Arah desain untuk UI pelanggan dan dashboard staf. Diturunkan dari alur "halaman pesan" template referensi Menuthere (hanya gaya dan alur, bukan logo/foto/teks mereka), dengan palet hangat. Nilai warna dan font adalah perkiraan dari screenshot.

**Design Read:** Reading this as: mobile self-ordering menu and task-focused staff queue for Cafenan 23 customers and cashiers, in a warm cream-and-espresso cafe storefront language, dial `ENERGY 2 / RHYTHM 2 / MOTION 1`.
**Dial:** `ENERGY 2 / RHYTHM 2 / MOTION 1`

## Alasan Keputusan Utama (R-31)
- **Warna:** Krem `#FDEFD3` dan espresso `#6F2F14` memberi identitas kafe hangat dengan rasio kontras >= 6.4:1; kuning `#FFC93C` dikhususkan untuk satu keputusan utama per layar agar fokus aksi langsung terlihat.
- **Tipografi:** `Baloo 2` pada judul memberi karakter ramah khas kedai kopi lokal, sedangkan `Poppins` menjaga keterbacaan harga, deskripsi, dan catatan dapur di layar ponsel.
- **Tata letak:** Pelanggan masuk dari pemindaian QR meja langsung ke pemilihan metode bayar dan daftar menu ber-sidebar kategori sticky tanpa landing page promosi; layar staf menaruh antrean pesanan tunai belum dibayar paling atas tanpa kartu statistik dekoratif.
- **Spasi & Kartu:** Kartu permukaan putih berbatas tegas `#EAD6B8` memisahkan tiap item menu tanpa bayangan berlebihan; bayangan hanya dipakai pada bottom sheet dan bar keranjang melayang sebagai penanda elevasi nyata.
- **Ikon:** Maksimal 4 SVG garis sederhana (`cari`, `keranjang`, `tutup`, `kembali`) yang masing-masing menandai fungsi navigasi/input nyata tanpa pustaka ikon generik.

## Identitas
- Nama: **Cafenan 23**. Logo: wordmark + satu tanda cangkir minimalis (`frontend/public/images/logo.png`, hasil generate, bisa diganti).
- Kesan: hangat, ramah, cepat dipakai satu tangan di HP.

## Palet
- Latar: krem `#FDEFD3`, permukaan kartu putih `#FFFFFF`.
- Teks/judul: cokelat tua `#6F2F14` (isi/deskripsi turunan lebih terang, kontras dicek >= 4.5:1).
- Aksen tunggal: kuning `#FFC93C`, hanya untuk aksi utama (Tambah, Bayar, Terima Tunai). Teks di atas kuning: cokelat tua.
- Status: merah untuk "Habis"/error, hijau untuk "Lunas". Hanya untuk status nyata.

## Tipografi
- Judul: Baloo 2 (bulat tebal), memberi karakter kafe.
- Isi/UI: Poppins. Harga dan angka pakai bobot semibold.
- Tanpa huruf kapital + letter-spacing lebar untuk judul section.

## Bentuk
- Tombol utama: pil. Kartu: radius ~16px. Bottom sheet: radius atas ~24px. Input: radius ~12px.
- Bayangan hanya pada bottom sheet dan bar keranjang (penanda elevasi). Elemen lain datar.
- Tanpa glass, glow, gradien, grid, badge kapsul dekoratif, atau titik status dekoratif.

## Ikon
- Sedikit, outline tipis, hanya yang relevan: keranjang, tutup, cari, kembali.

## Gerak
- Hanya bottom sheet naik/turun dan stepper. Tanpa loop, marquee, atau animasi scroll-reveal.

## Layar pelanggan (mobile-first)
1. **Pilih pembayaran** (setelah scan QR): kartu radio "Bayar Online" / "Bayar Tunai di Kasir", nomor meja terlihat di header.
2. **Menu:** header dengan logo + nomor meja, search bar, sidebar kategori sticky, daftar item (nama, harga, deskripsi, thumbnail kanan, tombol Tambah menimpa tepi bawah thumbnail). Item `is_available = false` tampil abu dengan label "Habis" dan tombol nonaktif.
3. **Detail item** (bottom sheet): foto, nama, harga, stepper jumlah, kolom catatan (maks 200 karakter, penghitung karakter), CTA bawah "Tambah ke Keranjang" menampilkan total.
4. **Keranjang** (bar melayang "Lihat Keranjang" lalu halaman keranjang): daftar item + catatan, total, tombol "Pesan".
5. **Pesanan** (`/order/:order_code`): status bayar dan status dapur, untuk tunai tampil nomor meja besar + "Sebutkan nomor meja X di kasir".
- Empty/loading/error: tiap layar menyebut penyebab dan aksi berikutnya (mis. "Keranjang kosong. Pilih menu dulu").

## Layar staf (`/admin`, desktop-first)
- Dirancang untuk layar monitor meja kasir/dapur: navigasi samping kiri ringkas (`Antrean Pesanan`, `Kelola Menu`), papan antrean 2 kolom (kiri: **Menunggu Pembayaran** dengan tunai paling atas; kanan: **Antrean Dapur & Barista** untuk pesanan lunas), serta tampilan tabel untuk riwayat dan katalog menu. Tanpa kartu statistik, grafik, atau feed aktivitas.
- Dialog ubah pesanan dan form menu (2 kolom dengan pratinjau WebP) tampil terpusat di tengah layar.

## Aset
- Foto menu sementara dibuat otomatis sebagai placeholder (`frontend/public/images/menu/`, dikonversi ke WebP saat build). Staf dapat menggantinya kapan saja lewat tombol "Ganti Foto" (upload file, dengan pratinjau; server mengubahnya ke WebP) atau kolom URL gambar di form menu.
- Tema terang saja, karena tidak ada alasan kuat untuk mode gelap.
