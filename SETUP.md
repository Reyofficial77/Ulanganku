# Panduan Setup & Deployment Ulanganku

Dokumen ini berisi panduan teknis untuk menjalankan **Ulanganku** secara lokal, mengonfigurasi database, Google OAuth, Gemini API, MCP Server, serta melakukan deployment ke Vercel. Untuk pengenalan proyek dan perbandingan dengan Google Form, lihat [README.md](./README.md).

---

## 1. Prasyarat

- **Node.js** `24.x` dan **pnpm** `10.x` (lihat [.mise.toml](./.mise.toml))
- **Vercel CLI** (diperlukan untuk menjalankan frontend + serverless function `/api/*` bersamaan saat pengembangan lokal)
- Akun **Vercel** dan database **Neon Postgres**
- Project di **Google Cloud Console** untuk Google OAuth 2.0
- API key **Google AI Studio** (`GEMINI_API_KEY`) untuk fitur AI (chatbot, generator soal, dan penilaian jawaban terbuka)

---

## 2. Setup Lokal

1. Instal dependensi:

   ```bash
   pnpm install
   ```

2. Salin berkas contoh environment variables:

   ```bash
   cp .env.example .env
   ```

   Isi nilai variabel di `.env` sesuai konfigurasi pada bagian [Environment Variables](#3-environment-variables). Jangan pernah menaruh API key atau secret di kode frontend maupun meng-commit `.env`.

3. Jalankan server pengembangan penuh (frontend + `/api`):

   ```bash
   vercel dev
   ```

   > Catatan: menjalankan `pnpm dev` saja hanya menyalakan Vite frontend tanpa endpoint serverless `/api/*`.

### Daftar Script di `package.json`

| Perintah | Fungsi |
| --- | --- |
| `pnpm dev` | Menjalankan Vite dev server (frontend saja) |
| `pnpm build` | Build produksi frontend ke `dist/` |
| `pnpm preview` | Pratinjau hasil build Vite |
| `pnpm format` | Memformat kode dengan `oxfmt` |
| `pnpm mcp:build` | Compile local stdio MCP server ke `mcp/dist/` |
| `pnpm mcp:start` | Menjalankan local stdio MCP server (`node mcp/dist/mcp/server.js`) |

Pemeriksaan TypeScript sebelum deploy/commit:

```bash
npx tsc --noEmit
npx tsc -p api/tsconfig.json --noEmit
```

---

## 3. Environment Variables

Atur variabel berikut di `.env` (lokal) dan di **Vercel → Project Settings → Environment Variables** (Production, Preview, dan/atau Development):

| Variabel | Wajib | Keterangan |
| --- | --- | --- |
| `DATABASE_URL` | Ya | Connection string Neon Postgres (terisi otomatis jika memakai Vercel Storage → Neon; fallback `POSTGRES_URL` juga didukung) |
| `GOOGLE_CLIENT_ID` | Ya | Client ID OAuth Web Application dari Google Cloud Console |
| `GOOGLE_CLIENT_SECRET` | Ya | Client Secret OAuth dari Google Cloud Console |
| `SESSION_SECRET` | Ya | String acak minimal 32 karakter untuk menandatangani cookie sesi JWT (misalnya `openssl rand -hex 32`) |
| `GEMINI_API_KEY` | Ya (untuk AI) | API key dari Google AI Studio. Hanya dibaca di server, tidak pernah dikirim ke browser |
| `GEMINI_MODEL` | Opsional | Model default untuk chatbot publik & generator AI (default: `gemini-4-hydrogen`) |
| `AI_GRADER_MODEL` | Opsional | Model utama penilai jawaban terbuka murid (default: `gemini-3.5-flash-lite`) |
| `ULANGANKU_BASE_URL` | Opsional | Base URL untuk MCP stdio lokal (default: `https://www.myulangan.my.id`) |

---

## 4. Database (Neon Postgres & Migrasi)

1. Di dashboard Vercel, buka **Storage → Create → Neon (Postgres)** dan hubungkan ke proyek agar `DATABASE_URL` terisi otomatis.
2. Skema database akan dibuat dan dimigrasi secara otomatis pada request API pertama setelah deploy melalui `ensureSchema()` di [api/_lib/db.ts](./api/_lib/db.ts), sekaligus mengisi **24 template bawaan**.
3. Status versi skema dicatat di tabel `schema_meta`. **Jangan menghapus tabel `schema_meta`** di database produksi kecuali Anda memang ingin memaksa proses migrasi ulang.
4. Referensi DDL lengkap tersedia di [schema.sql](./schema.sql) bila ingin memeriksa struktur tabel atau menjalankan query manual di Neon SQL Editor.

---

## 5. Google OAuth

1. Buka **Google Cloud Console → APIs & Services → Credentials → Create Credentials → OAuth client ID → Web application**.
2. Daftarkan **Authorized JavaScript origins** untuk semua domain yang dipakai, misalnya:
   - `https://ulanganku.vercel.app`
   - `https://www.myulangan.my.id`
   - `http://localhost:3000` (untuk lokal)
   - `http://localhost:8443` (untuk `vite`/`vite preview` lokal di repo ini)
3. Daftarkan **Authorized redirect URIs**:
   - `https://ulanganku.vercel.app/api/auth/google/callback`
   - `https://www.myulangan.my.id/api/auth/google/callback`
   - *(Opsional, bila domain apex dipakai)* `https://myulangan.my.id/api/auth/google/callback`
   - `http://localhost:3000/api/auth/google/callback` (untuk `vercel dev` lokal)
   - `http://localhost:8443/api/auth/google/callback` (untuk `vite`/`vite preview` lokal di repo ini; sesuaikan dengan port aktual bila berbeda)
4. Catatan:
   - URL preview Vercel (`*-git-*.vercel.app`) harus didaftarkan satu per satu di Google Cloud Console jika ingin menguji login Google pada URL preview tersebut.
   - Proses logout memakai endpoint terpisah [api/auth/logout.ts](./api/auth/logout.ts) agar penghapusan cookie sesi tetap berhasil tanpa bergantung pada koneksi database atau validasi sesi.

---

## 6. Konfigurasi Gemini AI

1. Buat API key di [Google AI Studio](https://aistudio.google.com/apikey) dan isi ke `GEMINI_API_KEY`.
2. Backend memanggil endpoint `https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent` melalui [api/_lib/gemini.ts](./api/_lib/gemini.ts):
   - **Chatbot ("Bantuan AI")**: memakai `GEMINI_MODEL` (default `gemini-4-hydrogen`). Endpoint publik membatasi panjang riwayat percakapan, rate limit per IP per instance serverless, dan timeout. Pengguna PRO dapat memilih model di area chat (`gemini-3.5-flash-lite`, `gemini-3.6-flash`, `gemini-3.7-flash`, `gemini-3.8-flash`, `gemini-4-argon`, `gemini-4-hydrogen`) dengan validasi ulang di server.
   - **Penilaian jawaban terbuka**: jawaban singkat, isian rumpang, numerik, dan uraian dinilai oleh `AI_GRADER_MODEL` (default `gemini-3.5-flash-lite`) melalui [api/_lib/ai-grading.ts](./api/_lib/ai-grading.ts) dengan fallback otomatis ke model sehat lain apabila terjadi `503` atau gangguan sementara.
   - **Generator ulangan AI**: memproses permintaan hingga 200 soal secara bertahap (batch), memvalidasi struktur & kemiripan soal, dan menyimpan hasil per batch agar progres tetap aman jika batch berikutnya gagal.
   - **Ketahanan fallback**: fitur AI PRO dan `/api/chatbot` menggunakan `geminiTextWithFallback` / `geminiGenerateWithFallback` untuk berpindah otomatis saat model utama mengalami lonjakan trafik (`503`) atau timeout.

---

## 7. Deployment ke Vercel & Performa

Konfigurasi routing dan keamanan sudah didefinisikan di [vercel.json](./vercel.json):
- Build command: `pnpm run build`, output directory: `dist`.
- Rewrites untuk `/.well-known/*` dan `/api/*` diarahkan ke `/api/index`, sementara route aplikasi lain diarahkan ke `index.html` (SPA fallback).
- Serverless function `api/index.ts` dikonfigurasi dengan `maxDuration: 30` detik serta header keamanan HTTP (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, `Strict-Transport-Security`).

**Tips performa:**
- Samakan **Function Region** di Vercel (**Project Settings → Functions → Function Region**) dengan region database Neon (misalnya sama-sama Singapura `sin1`) untuk meminimalkan latensi query.
- Setelah migrasi awal selesai, `ensureSchema()` hanya menjalankan 1 query ringan ke `schema_meta` per cold start.

---

## 8. Setup MCP Server (Opsional)

Ulanganku menyediakan dua mode MCP server:
1. **Remote MCP (`/api/mcp`)** — mendukung Streamable HTTP + OAuth 2.1 (PKCE + Dynamic Client Registration) untuk ChatGPT Web, Claude Web, Cursor, Antigravity, Gemini CLI, dan Claude Code tanpa instalasi lokal.
2. **Local MCP (`stdio`)** — dijalankan secara lokal setelah menjalankan `pnpm run mcp:build`.

Panduan konfigurasi lengkap dan daftar tools MCP tersedia di [mcp/README.md](./mcp/README.md).
