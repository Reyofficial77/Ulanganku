# Handoff Codex — Ulanganku

Terakhir diperbarui 28 Desember 2026. Baca juga AGENTS.md, AI_SETUP.md, DISCOUNTS.md, ai-schema.sql dan data/ai-model-pricing.json sebelum melanjutkan.

## Repositori

- Ulanganku Work: /home/rey/Documents/ulanganku_work (React 19, Vite, TypeScript, API Vercel).
- Admin: /home/rey/Documents/ulanganku_admin (PHP, Vercel). Remote https://github.com/Reyofficial77/Ulanganku-Admin.git
- Admin main terakhir diperiksa: PR #2 (pesanan PRO/kredit dan sesi 30 menit), #3 (kode promo), #4 (sidebar dan layout dashboard) telah di-merge. Working tree admin lokal masih memiliki perubahan lama dan berbeda dari main. Jangan menimpa atau menghapusnya.
- Work berada di main dengan banyak perubahan lama yang belum di-commit, termasuk file AI baru. Jangan reset, format seluruh repo, atau commit seluruh perubahan tanpa memeriksa asalnya. CLAUDE.md dan UPDATE.md admin diabaikan Git sesuai permintaan pengguna.

## Tujuan dan keputusan

- Bantuan AI lama di dashboard digantikan Ulanganku AI di sidebar. Bantuan AI landing page tetap ada. AI terbatas pendidikan dan pembuatan soal.
- Database utama dan ALT_DATABASE_URL digunakan aplikasi; AI memakai AI_DATABASE_URL terpisah yang sama pada admin dan work. Jangan gunakan database utama untuk tabel AI karena kapasitas penuh.
- Free mendapat 1.000 kredit harian; PRO Individual 1 bulan 3.000, 3 bulan 5.000, lifetime 10.000. Reset pukul 06.00 WIB. Setelah paket habis kembali 1.000. School PAYG memakai pool patungan dan alokasi kredit oleh pemilik School. Top up tidak kedaluwarsa.
- Pengguna PRO Individual yang berpindah School dapat memilih refund 65% dari harga pembelian penuh atau kredit AI senilai harga penuh. Refund dihubungi dalam 7 hari dengan template WhatsApp dan histori klaim.
- Diskon otomatis dan kode promo dikelola admin. Kode menggantikan diskon otomatis, tidak ditumpuk. Checkout menghitung ulang di server. Pesanan punya jendela pembayaran 30 menit, konfirmasi admin berdasarkan waktu pembayaran yang benar-benar diterima.
- Pengaturan iklan dan announcement tampil di dashboard, bukan landing. Pengguna bisa menyembunyikan iklan. Free dibatasi 10 MCP call per hari.

## Admin iklan dan announcement

- PR #5 https://github.com/Reyofficial77/Ulanganku-Admin/pull/5 dibuat dari main setelah PR #4. Status saat dibuat: terbuka, menunggu merge.
- Sidebar Iklan & Announcement memakai layout dashboard bersama. Admin dapat membuat, mengubah, mengaktifkan dan menonaktifkan konten Markdown, banner HTTPS, kategori dan jadwal WIB.
- PR #6 https://github.com/Reyofficial77/Ulanganku-Admin/pull/6 memindahkan iklan, announcement dan preferensi sembunyikan iklan ke ALT_DATABASE_URL saja. Jalankan dashboard-notices-schema.sql di ALT pada kedua aplikasi dengan database yang sama. Sintaks PHP diperiksa dengan parser. Pengujian admin terautentikasi di deployment belum dilakukan.
- Setelah merge, uji melalui sidebar admin dan pastikan konten tampil pada dashboard Work. Pengguna dapat menyembunyikan iklan melalui preferensi.

## Model AI yang baru diterapkan secara lokal

- Katalog: data/ai-model-pricing.json, 12 model OpenRouter, 100milionseek dan Coarena. Tarif internal dan tarif penyedia dipisahkan. Biaya layanan USD 0,15 per 1 juta token input dan output masing-masing telah ditambahkan ke tarif total.
- Free hanya Nemotron 3.5 Super VL; PRO dapat memilih katalog lainnya. PPLX Decider belum ditemukan di katalog penyedia dan dinonaktifkan sampai terverifikasi.
- api/_lib/ai-models.ts mengatur provider dan validasi akses, ai-service.ts melakukan analisis lampiran terpisah dan jawaban dari model pilihan, menyimpan snapshot tarif dan menghitung kredit dari usage. Batas aplikasi 256K token memakai estimasi konservatif. Gambar dianalisis dengan OpenRouter Nemotron Super VL. PDF diekstrak dengan unpdf, PDF scan harus diunggah sebagai gambar. UI menerima gambar/PDF, belum menerima audio/video walau kemampuan model ditampilkan.
- Harga internal memakai AI_USD_PER_CREDIT. Nilai 0.0025 berarti 1.000 kredit = USD 2,50; nilai ini sebelumnya hanya dugaan. Konfirmasi nilai bisnis sebelum produksi.
- Coarena menyatakan menyimpan request/response. Tinjau privasi data siswa sebelum mengaktifkannya. Tarif dan ketersediaan provider bisa berubah.

## Konfigurasi dan penerapan

- Set AI_DATABASE_URL pada kedua proyek Vercel dengan connection string yang sama. Jangan tulis atau commit rahasia.
- Work memerlukan OPENROUTER_API_KEY, COARENA_API_KEY, MILLIONSEEK_API_KEY sesuai provider dan AI_USD_PER_CREDIT. ADMIN_WHATSAPP untuk checkout/top up. Contoh ada di .env.example.
- Jalankan ai-schema.sql, discount-schema.sql, promo-code-schema.sql, dan payment-receipts-ai.sql pada AI_DATABASE_URL sesuai skema yang sudah ada. payment-receipts-main.sql pada DATABASE_URL dan database alternatif. Skema PRO School aplikasi diperlukan untuk aktivasi School.
- Perubahan katalog/provider terbaru masih lokal dan belum di-push atau diuji dengan API key nyata. Jangan menganggap provider sudah berfungsi. Admin PR #4 sudah merge. PR #5 sudah merge. PR #6 memindahkan penyimpanan iklan dan announcement ke ALT_DATABASE_URL. Perubahan Work masih lokal. Fitur AI admin lain perlu diperiksa terhadap main yang benar sebelum menyimpulkan lengkap.
- Uji lokal dengan server Vite yang sudah berjalan pada PORT (default 8443). Login Google dapat diblokir Playwright; pengguna dapat login manual melalui preview. Jangan meminta API key di chat.

## Verifikasi dan pekerjaan tersisa

- TypeScript frontend dan server serta Vite build terakhir berhasil. Pengujian SQL diskon dan konfirmasi pesanan sebelumnya memakai PGlite lokal. Belum ada pengujian end-to-end provider sungguhan.
- Uji dengan akun Free/PRO/School: akses model, pemilihan model teks setelah analisis gambar/PDF, token usage dan kredit, batas konteks, reset 06.00 WIB, kegagalan provider dan rekonsiliasi reservasi.
- Periksa tarif dan dukungan input aktual setiap provider, terutama PPLX dan 100milionseek. Uji privasi dan kebijakan Coarena. Cek batas durasi fungsi Vercel untuk dua panggilan model.
- Periksa perubahan lokal dan koordinasikan commit terpisah sebelum push. Pengguna meminta admin commit/push main terlebih dahulu atau buat PR jika gagal autentikasi. Push Git HTTPS lokal pernah gagal karena kredensial; konektor GitHub dapat membuat branch/PR. Work diminta diuji lokal dan dipandu karena login Google Playwright diblokir.
- Dokumentasi tambahan: AI_SETUP.md, DISCOUNTS.md, .env.example. Jangan memasukkan file .env atau kredensial ke commit.

## Perintah pemeriksaan

```bash
node node_modules/typescript/bin/tsc --noEmit -p tsconfig.server.json
node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json
node node_modules/vite/bin/vite.js build
node --experimental-strip-types tests/discount-math.test.mjs
git status --short
```
