# Changelog Version 3.4

## Pro Plan Sekolah, Chat & Grup Terenkripsi End-to-End (E2EE), dan Redesign Checkout

### Pro Plan Sekolah & Berbagi Akses PRO
- Menambahkan paket **Pro Plan Sekolah** dengan pilihan durasi **Bulanan (30 hari)** dan **Tahunan (365 hari)**:
  - **School Pro Starter** (15 email): Rp 130.000/bulan · Rp 1.250.000/tahun
  - **School Pro Medium** (35 email): Rp 275.000/bulan · Rp 2.575.000/tahun
  - **School Pro Max** (70 email): Rp 450.000/bulan · Rp 4.250.000/tahun
- Tab baru **Paket Sekolah & Anggota** di halaman **Fitur PRO** untuk menambahkan/mencabut akses email anggota secara massal (kuota langsung aktif begitu anggota login Google), mengatur nama sekolah, serta mewariskan branding sekolah (logo, nama sekolah, warna aksen) ke halaman ulangan guru anggota.

### Chat & Grup Komunikasi Realtime E2EE
- Menambahkan menu **Chat** di sidebar dashboard dengan badge jumlah pesan belum dibaca secara realtime (`BroadcastChannel` + delta sync adaptif). Tombol asisten AI mengambang disembunyikan saat berada di halaman Chat agar tidak menghalangi area kirim pesan.
- Mendukung chat 1-on-1 antar email untuk semua pengguna yang login serta pembuatan **Grup Komunikasi** (dengan pilihan cepat anggota sekolah) khusus pemilik dan anggota Pro Plan Sekolah.
- Enkripsi penuh di browser menggunakan Web Crypto API (**ECDH P-256**, **ECDSA P-256**, **AES-256-GCM + AAD**), penyimpanan kunci lokal IndexedDB, backup terenkripsi di server dengan **PIN/Passphrase Pemulihan** (`PBKDF2-SHA256` 310.000 iterasi) + generator kode acak, verifikasi **Safety Number**, distribusi kunci otomatis untuk anggota yang baru mengaktifkan E2EE, rotasi kunci grup otomatis saat anggota dikeluarkan, fitur balas & hapus pesan, serta tombol **Kunci Chat** untuk mengunci sesi perangkat.

### Redesign Halaman Pembayaran (`/unlockpro`)
- Tampilan baru 2 kolom yang mendukung mode terang dan gelap: pilihan paket **PRO Individu** maupun **Pro Plan Sekolah**, kartu metode pembayaran **DANA** dan **GoPay** berlogo SVG, serta panel ringkasan fitur unggulan dan total pembayaran di sisi kanan.
- Formulir pembeli ringkas tanpa alamat penagihan — cukup mengisi **Nama lengkap**, **Nomor telepon** (plus **Nama sekolah** opsional untuk paket sekolah), dilengkapi validasi inline sebelum langsung mengarahkan ke WhatsApp admin.

### Penguatan Keamanan, Skema Database & UI/UX
- Migrasi skema database versi 22 (`school_plans`, `school_plan_members`, `user_chat_keys`, `chat_conversations`, `chat_participants`, `chat_member_keys`, `chat_messages`, serta kolom order pembeli).
- Pengamanan backend & API: penguncian kuota kursi sekolah secara atomik di SQL (`FOR UPDATE`), validasi AAD pesan di sisi server, penutupan celah enumerasi email pada pencarian kunci publik, deteksi tanda tangan ECDSA tidak valid di UI, pembersihan kunci saat reset/logout, rate limiting endpoint mutasi, serta penyempurnaan aksesibilitas dan responsivitas mobile.

---

# Changelog Version 3.3

## Penilaian AI, Generator Lebih Tahan Gagal, dan Pilihan Model

- Jawaban terbuka (jawaban singkat, isian rumpang, numerik, uraian) dinilai otomatis oleh Gemma 4 31B melalui Google AI Studio Gemini API. Penilaian berjalan maksimal 3 jawaban per request dan berlanjut otomatis sampai selesai; guru tetap dapat mengoreksi nilai secara opsional.
- Soal objektif (pilihan ganda, pilihan ganda kompleks, benar/salah, menjodohkan, mengurutkan) dinilai otomatis berdasarkan kunci jawaban, sehingga hasilnya konsisten tanpa menunggu model AI.
- Normalisasi jawaban menerima koma/titik desimal, nol di akhir angka, pecahan, persen, dan beberapa variasi jawaban yang dipisahkan garis miring. Contoh `0,3/0,30` diterima untuk kunci `0,3`, `0,30`, atau `3/10`.
- Generator soal menerima variasi struktur JSON dari model, membedakan duplikat dengan lebih ketat, dan mencoba pemulihan otomatis menggunakan Gemma 4 31B bila batch pertama tidak menghasilkan soal valid.
- Pemilih model PRO menampilkan seluruh model keluarga Gemma yang tersedia melalui Google AI Studio Gemini API.
- Pemilih model ditempatkan satu baris bersama tombol unggah. Teks keterangan format file di samping tombol unggah dihilangkan, dan scrollbar pesan disembunyikan tanpa menghilangkan kemampuan scroll.

# Changelog Version 3.2

## Bantuan AI, Template Soal, dan Pembuatan Soal dari Materi

- Tombol **Bantuan AI** tetap bisa digeser. Saat dilepas, tombol otomatis menempel di sisi kiri atau kanan terdekat dan posisi tersimpan. Efek docking dibuat halus, tersedia menu untuk menempel ke kiri/kanan, reset posisi, atau sembunyikan.
- Panel chat desktop menyesuaikan ruang kosong di sekitar tombol. Pada layar ponsel, chat tampil sebagai bottom sheet agar tidak menutupi area kerja secara acak.
- Lampiran yang gagal dikirim tetap berada di composer supaya pengguna dapat mencoba lagi tanpa memilih file dari awal.
- AI PRO dapat membuat draf ulangan berdasarkan materi yang dilampirkan di chat: gambar/foto (JPG/PNG/WebP/GIF), PDF, DOCX, TXT, MD, CSV, dan JSON. Maksimal 3 file per pesan, 2 MB per file, 3 MB total.
- Isi PDF/DOCX/teks diekstrak menjadi konteks soal. Gambar dianalisis dengan model vision Gemma 4 31B. PDF hasil scan tanpa teks perlu diunggah sebagai gambar halaman.
- Setiap 24 template bawaan memiliki 10 soal lengkap dengan jawaban dan penjelasan (240 soal total). Migrasi database versi 10 memperbarui template bawaan yang sudah tersimpan tanpa menimpa template buatan pengguna.
- Semua fitur upload mengganti nama file sebelum dikirim ke server; nama file asli dari perangkat tidak ikut dikirim.

Catatan deploy: gunakan Node.js 24 dan jalankan `pnpm install` agar dependensi `unpdf` dan `mammoth` tersedia.

---

---

# Changelog Version 3.0

**Ulanganku Changelog V 3.0**

## What's New?

Fitur **PRO** sekarang tersedia. Pihak sekolah dapat upgrade lewat tombol **Upgrade ke PRO** di sidebar dashboard, memilih pembayaran DANA atau GoPay, lalu dikonfirmasi admin lewat WhatsApp.

Pengguna PRO mendapatkan:
- Warna aksen khusus di halaman ulangan murid (hanya di `ulanganku.vercel.app/nama-ulangan`).
- Nama sekolah dan logo sekolah menggantikan nama dan ikon Ulanganku.
- Gambar banner landscape di atas halaman ulangan.
- Chatbot yang dapat membuat draf ulangan dari perintah, serta judul ulangan otomatis.

Promo: uji coba PRO gratis 30 hari untuk akun terdaftar, satu kali per perangkat.

---

# Changelog Version 2.0

**Ulanganku Changelog V 2.0**

## What's New?

Kami menambahkan sebuah chatbot berbasis AI yang dapat anda akses di [Landing Page](https://ulanganku.vercel.app) atau [Dashboard](https://ulanganku.vercel.app/dashboard). Chatbot AI sudah di lengkapi dengan model `gemini-3.8-flash`. 

Kami juga menambahkan fitur log out agar guru dapat mengakses akun lain.

**© 2026 Ulanganku. Platform ulangan digital untuk sekolah.**