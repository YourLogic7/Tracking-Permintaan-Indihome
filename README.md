# InfoPermintaan

Antarmuka Vite + React dengan backend Vercel Functions dan MongoDB untuk ruang chat bersama.

## Menjalankan aplikasi

```bash
npm install
npm run dev
```

`npm run build` membuat hasil produksi di `dist/`.

## Backend chat

- Buat database MongoDB Atlas dan siapkan connection string.
- Tambahkan `MONGODB_URI`, `MONGODB_DB` (misalnya `infopermintaan`), `SESSION_SECRET`, dan `ADMIN_PASSWORD` di pengaturan environment variables Vercel. `SESSION_SECRET` harus acak dan minimal 32 karakter; `ADMIN_PASSWORD` minimal 8 karakter. Untuk keamanan, gunakan password yang kuat dan jangan masukkan kredensial ke Git.
- Pastikan `ADMIN_PASSWORD` dan `SESSION_SECRET` diaktifkan untuk environment deployment yang sedang dibuka (Production, Preview, atau Development), lalu redeploy setelah mengubah nilainya.
- Deploy proyek ke Vercel. Endpoint API ada di `api/`; akun dibuat dari dialog chat. Kata sandi disimpan sebagai hash, dan sesi menggunakan cookie HttpOnly.
- Tautan **Mode admin** ada di halaman Tentang Kami. Masuk dengan `ADMIN_PASSWORD` untuk membuat akun, mereset kata sandi, atau menghapus akun pengguna. Reset kata sandi dan penghapusan akun mencabut akses sesi chat lama. Akses admin dijaga backend, bukan hanya tampilan frontend.
- Semua pengguna terdaftar melihat ruang chat yang sama. Admin dan user dapat mengirim pesan; saat user menghapus riwayat, pesan hilang dari ruang chat semua user tetapi tetap tersimpan dan dapat dibaca admin. Penghapusan riwayat oleh admin menghapus pesan dari database untuk semua pengguna, sementara foto tetap tersimpan di Foto ruang chat. Foto dapat dihapus satu per satu dari galeri. Antarmuka memeriksa pesan baru setiap 4 detik; foto dikompres di browser menjadi JPEG maksimal 1 MB sebelum dikirim.
- Pengguna dan admin dapat mengedit teks pada pesan miliknya sendiri dari ruang chat; perubahan diberi penanda **diedit**. Pesan teks tidak dapat dikosongkan, sedangkan teks pada pesan foto boleh dihapus.
- Ruang chat mendukung pesan suara tanpa batas durasi tetap (maksimal 3 MB per rekaman) dan foto dapat ditempel langsung dari clipboard. Perekaman memerlukan izin mikrofon dari browser.
- Tombol **Stiker** menyediakan stiker emoji siap kirim, pembuatan stiker dari foto (dipotong persegi), serta stiker emoji dengan teks. Pembuat stiker mendukung latar polos berwarna, teks multi-baris, dan ukuran teks yang dapat diatur; teks juga bisa ditambahkan pada stiker foto. Stiker buatan disimpan di koleksi pribadi setiap akun (maksimal 50, JPEG maksimal 1 MB) agar dapat dipakai kembali. Pengguna juga dapat menyimpan stiker yang diterima dari pengguna lain ke koleksi pribadi.
- Tombol **Foto ruang chat** menampilkan kumpulan foto dari semua akun yang masih tersimpan di database, dengan pemuatan bertahap. User dapat menyembunyikan satu atau semua foto untuk seluruh user; foto tetap tersimpan dan dapat dilihat admin. Admin dapat menghapus satu atau semua foto secara permanen dari database. Galeri hanya ditampilkan di ruang chat dan memerlukan sesi aktif.
- Di ruang chat admin, admin dapat meminta akses kamera depan untuk user tertentu dari salah satu pesannya. Kamera baru diminta browser setelah user menekan **Izinkan kamera depan**; user dapat menolak atau menghentikan streaming kapan saja. Video dikirim langsung antar-browser melalui WebRTC, tidak disimpan di MongoDB, dan hanya ditampilkan pada chat admin yang berpasangan. Signaling WebRTC menggunakan koleksi `cameraSessions` dan sesi yang kedaluwarsa akan dibersihkan otomatis. Aplikasi harus dibuka lewat HTTPS (localhost juga didukung browser). Untuk koneksi lintas jaringan, pilih salah satu: `TURN_URLS` (dipisahkan koma) dan `TURN_SHARED_SECRET` untuk coturn REST, atau `METERED_TURN_BASE_URL` dan `METERED_TURN_API_KEY` dari [Metered Open Relay](https://www.metered.ca/tools/openrelay/). Credential Metered diambil backend, bukan browser.
- User dapat memulai video call 1:1 dari pesan akun user lain. Admin bukan peserta video call; fitur permintaan akses kamera admin tetap terpisah. Pihak yang menerima harus menyetujui sebelum kamera dan mikrofon aktif; media dialirkan langsung dengan WebRTC dan tidak disimpan. Implementasi memakai STUN gratis secara default; koneksi peer-to-peer mungkin tidak tersedia pada sebagian jaringan, sehingga coturn yang dikelola sendiri (opsi gratis) dapat dikonfigurasi untuk TURN.

`npm run dev` menjalankan Vite untuk antarmuka saja; untuk menjalankan Vercel Functions secara lokal, isi `.env.local` (gunakan `.env.example` sebagai acuan) lalu jalankan `npx vercel dev` dari Vercel CLI.

## Catatan

- Status permintaan tetap data dummy acak, bukan pengecekan sistem pemasangan internet.
- Chat ini merupakan ruang bersama, bukan pesan pribadi. Siapa pun yang membuat akun dapat membaca pesan di ruangan tersebut.
- Untuk deployment publik, atur akses jaringan MongoDB dengan aman dan pertimbangkan pembatasan pendaftaran, moderasi, serta rate limiting.