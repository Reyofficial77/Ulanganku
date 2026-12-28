<h1 align="center">Ulanganku</h1>

<p align="center">
  <strong>Bahasa Indonesia</strong> | <a href="./README.en.md">English</a> | <a href="./README.ms.md">Bahasa Melayu</a>
</p>


https://github.com/user-attachments/assets/dd4e811d-0a24-4752-a415-0de03c655c77


Platform ulangan online untuk guru dan sekolah: guru login dengan Google, menyusun atau membuat soal (termasuk dengan bantuan AI & MCP), menerbitkan tautan `https://domain-kamu/{namaUlangan}`, lalu murid langsung mengerjakan tanpa perlu akun atau login.

Untuk panduan instalasi lokal, konfigurasi environment variables, OAuth, database, dan deployment ke Vercel, lihat [SETUP.md](./SETUP.md). Untuk integrasi AI Agent melalui Model Context Protocol, lihat [mcp/README.md](./mcp/README.md).

---

## Inspirasi dari Google Form

Ulanganku terinspirasi dari **kesederhanaan Google Form**: guru cukup membuka browser, menulis pertanyaan, menekan publish/share, dan membagikan satu tautan singkat kepada murid tanpa proses pendaftaran kelas yang rumit.

Namun dalam praktiknya, Google Form dirancang sebagai pembuat formulir dan survei umum—bukan aplikasi ujian khusus sekolah. Guru yang memakai Google Form untuk ulangan harian, UTS, atau UAS sering harus memasang add-on pihak ketiga untuk timer, berhadapan dengan keterbatasan format soal (seperti menjodohkan, mengurutkan, pecahan matematika, atau aksara Jawa), kesulitan menilai jawaban isian/uraian secara otomatis, serta tidak bisa menampilkan pembahasan soal yang salah tanpa sekaligus membocorkan kunci jawaban.

**Ulanganku** mempertahankan alur berbagi tautan secepat Google Form, sambil membangun kontrol ujian, penilaian AI, dan analitik kelas langsung di dalam satu aplikasi.

---

## Kelebihan Dibanding Google Form

- **Timer ujian bawaan & tervalidasi server**: batas waktu pengerjaan dihitung dari `started_at` di server dengan toleransi pengumpulan otomatis saat waktu habis, serta peringatan konfirmasi jika murid tidak sengaja menekan tombol kembali/keluar. Di Google Form, timer membutuhkan add-on eksternal.
- **Murid mengerjakan tanpa login**: murid cukup membuka tautan `/{namaUlangan}` dan mengisi nama lengkap tanpa harus masuk ke akun Google.
- **9 format jawaban + konten kaya**: mendukung pilihan ganda, pilihan ganda kompleks (*multiple select*), benar/salah, jawaban singkat, isian rumpang, numerik, menjodohkan (*matching*), mengurutkan (*ordering*), dan uraian (*essay*), lengkap dengan bacaan/cerita Markdown, tabel Markdown, gambar soal, rendering pecahan vertikal, serta keyboard aksara Jawa otomatis saat soal terdeteksi berbahasa/beraksara Jawa.
- **Penilaian AI otomatis + koreksi manual**: jawaban singkat, isian rumpang, numerik, dan uraian dinilai otomatis oleh Gemini (`gemini-3.5-flash-lite` dengan fallback otomatis ke model sehat lainnya), dan guru tetap dapat meninjau atau mengubah nilai per soal dari halaman **Hasil**.
- **Pengaturan lanjutan khusus ujian**:
  - Acak urutan soal per sesi murid dan tampilkan/sembunyikan nilai akhir.
  - **Lihat soal yang salah saat selesai**: menampilkan daftar soal yang salah/belum tepat beserta jawaban murid, jawaban yang benar, dan penjelasan jawaban setelah ujian selesai.
  - Kontrol mengulang & batas maksimal percobaan per perangkat (`allowRetake` dan `maxAttempts`), dengan statistik mengambil nilai terbaik per perangkat.
  - Mode **Preview** interaktif untuk menguji ulangan dari sudut pandang murid sebelum dipublikasikan, plus kustomisasi banner ulangan, warna aksen, nama, dan logo sekolah (PRO).
- **Auto-save & pemulihan sesi**: jawaban murid tersimpan otomatis berkala; jika koneksi terputus atau tab tertutup, murid dapat melanjutkan sesi pada perangkat yang sama.
- **Live monitoring & analitik**: pantau peserta yang sedang mengerjakan, terputus, atau selesai beserta distribusi nilai dan deteksi soal tersulit.
- **Template, Bantuan AI, & MCP**: tersedia 47 template soal bawaan siap pakai sesuai Kurikulum Merdeka (jenjang SD/MI, SMP/MTs, SMA/MA, dan SMK/MAK), katalog template publik/pribadi dengan nama kreator, generator soal AI batch hingga 200 soal dengan distribusi kunci A/B/C/D seimbang, serta integrasi Remote & Local MCP agar AI Agent (ChatGPT, Claude, Cursor, Antigravity, Gemini CLI) dapat menyusun ulangan langsung ke dashboard guru.

---

## Kekurangan Dibanding Google Form

- **Belum terintegrasi otomatis dengan ekosistem Google Workspace**: belum ada ekspor satu klik ke Google Sheets, sinkronisasi nilai otomatis ke Google Classroom, atau lampiran langsung dari Google Drive seperti pada Google Form.
- **Identitas murid berbasis perangkat tanpa login**: karena murid tidak login dengan akun Google, pelacakan percobaan bergantung pada `device_id` di browser. Jika murid berpindah perangkat atau menghapus penyimpanan browser, sistem menganggapnya sebagai perangkat baru.
- **Fokus ujian, bukan pembuat formulir serbaguna**: belum mendukung logika percabangan bagian (*conditional sections / go to section based on answer*), pengumpulan unggahan file dari responden, grid skala linear/Likert untuk survei, atau kolaborasi pengeditan real-time banyak guru pada satu ulangan secara bersamaan.
- **Ketergantungan setup & kuota saat self-host**: jika dijalankan mandiri (di luar layanan terkelola), admin perlu menyiapkan Vercel, Neon Postgres, kredensial Google OAuth, dan `GEMINI_API_KEY`, serta tunduk pada kuota/rate limit API masing-masing penyedia.
- **Penilaian AI tetap butuh pengawasan guru**: untuk soal uraian bernuansa kompleks atau saat API AI mengalami lonjakan trafik, hasil penilaian AI sebaiknya tetap ditinjau guru melalui halaman hasil.

---

## Perbandingan Singkat

| Aspek | Ulanganku | Google Form |
| --- | --- | --- |
| Akses murid | Tanpa login (cukup nama) | Tanpa login atau wajib Google Workspace |
| Timer ujian | Bawaan + validasi deadline di server | Membutuhkan add-on pihak ketiga |
| Format soal | 9 tipe (termasuk menjodohkan, mengurutkan, numerik, tabel Markdown, aksara Jawa) | Fokus formulir umum (tidak ada matching/ordering/aksara Jawa bawaan) |
| Penilaian isian & uraian | Otomatis oleh AI + koreksi manual guru | Manual atau pencocokan teks persis |
| Ulasan soal salah | Didukung (`showWrongQuestions`, soal salah, jawaban murid, jawaban benar, & penjelasan setelah selesai) | Umumnya menampilkan semua skor/kunci atau hanya daftar benar-salah |
| Integrasi Sheets / Classroom | Belum tersedia (native) | Native di Google Workspace |
| Survei bercabang & upload file murid | Belum tersedia | Tersedia lengkap |

---

## Tipe Soal & Fitur Utama

Setiap soal memiliki bobot `1–100`, gambar opsional (disimpan di database dan dilayani lewat `/api/img/:id`), serta kolom penjelasan jawaban opsional.

| Tipe / Format | Penilaian |
| --- | --- |
| Pilihan ganda, pilihan ganda kompleks, Benar/Salah | Otomatis di server |
| Menjodohkan (*matching*), Mengurutkan (*ordering*) | Otomatis di server |
| Jawaban singkat, Isian rumpang, Numerik | Validator matematis/teks (normalisasi huruf, koma/titik desimal, pecahan/persen) + penilaian AI |
| Uraian (*essay*) | Penilaian AI berbasis rubrik + koreksi manual oleh guru |
| Soal cerita, Soal cerita + gambar, Soal bergambar | Mendukung teks bacaan & tabel Markdown dengan format jawaban di atas |

Fitur tambahan di dashboard:
- **Mengerjakan berkali-kali**: aktifkan `Boleh mengulang` dan atur `Maksimal percobaan` (kosongkan untuk tanpa batas, atau minimal `2`). Tiap percobaan tercatat terpisah dan statistik memakai nilai tertinggi per perangkat.
- **Kunci otomatis terkunci saat ada peserta**: setelah ada minimal 1 murid mulai mengerjakan, daftar soal otomatis dikunci agar penilaian adil, sementara pengaturan lanjutan (durasi, kelas, petunjuk, acak soal, tampilkan nilai, lihat soal salah, boleh mengulang, banner) tetap dapat diubah.

---

## Tech Stack & Struktur Proyek

- **Frontend**: React 19, TypeScript 5.7, Vite 8, Tailwind CSS v4 (`src/`)
- **Backend**: Vercel Serverless Functions Node.js (`api/index.ts`, `api/auth/logout.ts`, `api/_lib/*`)
- **Database**: Neon Serverless Postgres (`schema.sql` dan migrasi otomatis di `api/_lib/db.ts`)
- **AI**: Google AI Studio Gemini API (`api/_lib/gemini.ts`, `api/_lib/ai-grading.ts`, `api/_lib/pro.ts`)
- **MCP**: Remote HTTP MCP + OAuth 2.1 PKCE (`api/_lib/mcp-remote.ts`) dan Local stdio MCP (`mcp/server.ts`)
- **Routing SPA & API**: `vercel.json`

### Daftar Route Aplikasi

| URL | Fungsi |
| --- | --- |
| `/` | Landing page |
| `/login` | Login Google (guru) |
| `/dashboard` | Beranda dashboard, ringkasan, dan aktivitas terbaru |
| `/dashboard/ulangan`, `/dashboard/ulangan/:id` | Daftar ulangan & editor soal/pengaturan |
| `/dashboard/hasil`, `/dashboard/hasil/:id` | Hasil, analitik kelas, dan koreksi per murid |
| `/dashboard/pengaturan` | Tema, warna aksen, dan konfigurasi AI kustom (PRO) |
| `/dashboard/pro`, `/unlockpro` | Pengaturan branding PRO & aktivasi akses PRO |
| `/preview/:id` | Simulasi pengerjaan ulangan untuk guru |
| `/template`, `/template/:slug`, `/dashboard/template` | Katalog template publik dan pengelolaan template guru |
| `/{namaUlangan}` | Halaman pengerjaan ulangan untuk murid (tanpa login) |

URL ulangan selalu memakai origin yang sedang dibuka (`window.location.origin`), sehingga otomatis mengikuti domain produksi atau preview yang aktif.

---

## Dokumentasi Terkait

- [SETUP.md](./SETUP.md) — panduan setup lokal, environment variables, database Neon, Google OAuth, Gemini API, deployment Vercel, dan optimasi performa.
- [mcp/README.md](./mcp/README.md) — panduan menghubungkan Remote MCP (`/api/mcp`) dan Local stdio MCP ke ChatGPT, Claude, Cursor, Antigravity, atau Gemini CLI.

## Ulanganku AI

Konfigurasi database AI, harga model, migrasi, dan pengujian tersedia di [AI_SETUP.md](./AI_SETUP.md).
