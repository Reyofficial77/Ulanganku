# Ulanganku AI — konfigurasi dan pengujian

## Konfigurasi

1. Buat database PostgreSQL khusus AI. Atur `AI_DATABASE_URL` hanya pada server web dan admin.
2. Jalankan `ai-schema.sql` pada database AI tersebut. Migrasi ini tidak mengubah tabel database aplikasi utama.
3. Atur API key penyedia OpenAI-compatible, `AI_USD_PER_CREDIT`, dan `ADMIN_WHATSAPP` pada server.
4. Tarif Ulanganku AI dibaca dari `data/ai-model-pricing.json`. Nilai 1.000 kredit = USD 2,50 hanya contoh awal.
5. Isi `ai_billing_settings.idr_per_credit` dengan tarif konversi rupiah per kredit. Atur harga dan status paket pada `ai_topup_plans`.
6. Integrasikan panel admin untuk konfirmasi top up, pembuatan klaim perpindahan PRO, iklan, dan announcement. Kontrak tersedia di UPDATE.md lokal.

Gunakan satu database AI otoritatif. Koneksi AI tidak menggunakan failover database aplikasi. Jangan mengaktifkan penjualan sebelum admin dapat memverifikasi pembayaran dan merekonsiliasi reservasi yang tertunda.

## Pengujian lokal

- Jalankan `npm run build`, `npx tsc --noEmit`, `npx tsc -p tsconfig.server.json`, dan `npx tsc -p mcp/tsconfig.json --noEmit`.
- Pada database uji kosong, jalankan `ai-schema.sql` lalu `tests/ai-schema.test.sql`. Tes menambahkan data contoh, gunakan database sekali pakai.
- Tes UI tanpa login Google tersedia di `tests/dashboard-smoke.mjs`. Pasang Playwright dan Chromium di lingkungan uji, lalu jalankan `node tests/dashboard-smoke.mjs`. Variabel `PLAYWRIGHT_MODULE` dapat menunjuk modul Playwright yang sudah terpasang. Tes memakai API tiruan dan menjalankan Vite sementara pada port 18443.
- Untuk tes autentikasi sesungguhnya, buka preview lokal, login Google melalui browser biasa, lalu buka Sidebar → AI. Periksa riwayat, pengiriman pesan, saldo, reset WIB, top up, dan preferensi iklan.
- Uji akun Free, setiap paket PRO, anggota dan pemilik School. Periksa 10 panggilan MCP per periode dan penolakan panggilan ke-11. Uji konversi pada order uji dan pastikan pilihan kedua ditolak.
- Landing tetap menampilkan Bantuan AI. Pengumuman hanya muncul pada dashboard. Untuk simulasi maintenance saat seluruh hosting mati diperlukan halaman status terpisah.

## Batas implementasi

Halaman AI menggunakan Gemini langsung, tanpa fallback ke router. Lampiran PNG/JPEG/WebP/PDF maksimal 2 MB dikirim pada pesan saat ini, nama lampiran disimpan dalam riwayat. Harga cache dan reasoning saat ini mengikuti tarif input/output dasar. Validasi harga khusus model dan rekonsiliasi penggunaan diperlukan sebelum peluncuran. Jika respons penyedia tidak pasti, reservasi ditahan untuk pemeriksaan admin. Perpindahan PRO memerlukan pembuatan klaim oleh panel admin ketika aktivasi School.

## Katalog model dan tarif Ulanganku

Ulanganku AI memakai katalog `data/ai-model-pricing.json`. Harga total adalah tarif internal atau tarif daftar penyedia ditambah biaya layanan USD 0,15 per 1 juta token input dan output. Tarif tercatat dalam USD. Model PPLX yang belum ditemukan dalam katalog OpenRouter tetap dinonaktifkan.

Atur `OPENROUTER_API_KEY`, `COARENA_API_KEY`, `MILLIONSEEK_API_KEY` sesuai penyedia yang digunakan dan `AI_USD_PER_CREDIT` sesuai nilai kredit yang ditetapkan. Nilai 0.0025 berarti 1.000 kredit setara USD 2,50. Pastikan nilai ini disetujui sebelum mengaktifkan penagihan.

Lampiran gambar dianalisis melalui OpenRouter Nemotron Super VL. PDF dengan teks diekstrak terlebih dahulu. PDF hasil pindai perlu diunggah sebagai gambar. Analisis lampiran dan jawaban model pilihan dihitung dari penggunaan token masing-masing. Audio dan video tercantum sebagai kemampuan model, tetapi unggahan aplikasi saat ini menerima gambar dan PDF.

Coarena menyimpan permintaan dan respons menurut dokumentasinya. Tinjau ketentuan privasi sebelum mengirim data siswa.

## Iklan dan announcement

Jalankan dashboard-notices-schema.sql pada ALT_DATABASE_URL. Admin dan Work memakai database ALT yang sama untuk konten dan preferensi iklan.
