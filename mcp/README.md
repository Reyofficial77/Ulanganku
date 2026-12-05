# Ulanganku MCP Server

Model Context Protocol (MCP) server untuk **Ulanganku** (`https://www.myulangan.my.id`) agar AI Agent (**ChatGPT Web**, **Claude Web**, **Claude Desktop**, **Gemini**, **Cursor**, **Antigravity**, dll.) dapat tersambung, mengautentikasi akun Google pengguna secara otomatis via OAuth, lalu membuat, mengedit, dan menerbitkan soal ulangan langsung ke dashboard pengguna.

---

## Opsi 1 — Remote MCP (`https://www.myulangan.my.id/api/mcp`) *(Paling Praktis, Untuk ChatGPT Web & Claude Web)*

Remote MCP sudah mendukung standar penuh **Streamable HTTP + OAuth 2.1 (PKCE + Dynamic Client Registration)**. Tidak perlu menginstal Node.js atau menjalankan server lokal apa pun.

- **URL MCP Server**: `https://www.myulangan.my.id/api/mcp`
- **Authentication**: **OAuth** (otomatis terdeteksi melalui `/.well-known/oauth-protected-resource` dan `/.well-known/oauth-authorization-server`).

### Cara Menghubungkan

1. **Claude Web (`claude.ai`)**:
   - Buka **Settings → Connectors → Add custom connector**
   - Masukkan URL: `https://www.myulangan.my.id/api/mcp`
   - Klik **Connect** → jendela login **Google** Ulanganku otomatis terbuka → pilih akun Google Anda → selesai!
2. **ChatGPT Web (Connectors / Developer Mode)**:
   - Buka **Settings → Apps & Connectors → Create / Add MCP Server**
   - Masukkan URL: `https://www.myulangan.my.id/api/mcp`, pilih autentikasi **OAuth**
   - Klik **Connect** → login dengan akun Google Anda → langsung siap dipakai.
3. **Cursor / Gemini CLI / Claude Code (Remote HTTP)**:
   ```json
   {
     "mcpServers": {
       "ulanganku": {
         "url": "https://www.myulangan.my.id/api/mcp"
       }
     }
   }
   ```

> **Catatan tentang frasa pemicu di chat AI**:
> Jika Anda sudah menambahkan URL MCP di pengaturan Connector/MCP client, Anda cukup mengatakan *"Sambungkan MCP Ulanganku"* atau langsung *"Buatkan 20 soal IPA kelas VII di Ulanganku"* — AI Agent akan langsung memakai koneksi `/api/mcp` (atau memicu login OAuth jika belum tersambung). Di ChatGPT/Claude Web yang belum pernah didaftarkan URL-nya, AI tidak bisa mendaftarkan connector secara sepihak tanpa Anda menambahkan URL `https://www.myulangan.my.id/api/mcp` satu kali di menu Connectors.

---

## Opsi 2 — MCP Lokal (`stdio`)

Cocok untuk client desktop lokal yang memakai transport `stdio`.

### 1. Build MCP Server

```bash
pnpm run mcp:build
```

### 2. Konfigurasi di MCP Client (Claude Desktop / Cursor / Antigravity)

```json
{
  "mcpServers": {
    "ulanganku": {
      "command": "node",
      "args": [
        "C:/Users/ASUS VIVOBOOK/Documents/ulanganku_work/mcp/dist/mcp/server.js"
      ]
    }
  }
}
```

---

## Daftar Tools

### Pengelolaan Ulangan & Soal (Remote & Lokal)
| Tool | Fungsi |
|---|---|
| `whoami` | Melihat akun Google Ulanganku yang sedang tersambung beserta status akses PRO |
| `list_exams` | Melihat daftar ulangan milik akun Google yang sedang login |
| `get_exam` | Membaca detail & seluruh soal dari satu ulangan |
| `create_exam` | Membuat draf ulangan baru beserta soal (9 format + soal cerita & tabel Markdown), pengaturan lanjutan, dan banner (PRO) |
| `add_questions` | Menambahkan soal baru ke ulangan yang sudah ada (dengan penyeimbangan kunci jawaban otomatis) |
| `update_exam` | Memperbarui metadata/pengaturan ulangan (termasuk banner PRO) dan/atau daftar soal |
| `update_exam_settings` | Mengedit pengaturan lanjutan ulangan (durasi, kelas, petunjuk, acak soal, tampilkan nilai, boleh mengulang, batas percobaan, banner PRO) tanpa menyentuh soal |
| `delete_question` | Menghapus satu soal dari ulangan |
| `publish_exam` | Memvalidasi & menerbitkan ulangan dengan slug publik |
| `close_exam` | Menutup ulangan yang sedang aktif |
| `list_templates` | Mencari template ulangan bawaan maupun pribadi |
| `create_exam_from_template` | Membuat draf ulangan dari template |
| `list_images` | Melihat daftar gambar milik akun (`/api/img/<uuid>`) |
| `upload_image` | Mengunggah gambar baru (JPG/PNG/WebP) untuk banner ulangan, logo sekolah, atau gambar soal |
| `get_pro_settings` | Melihat status PRO, branding sekolah, dan konfigurasi AI kustom |
| `update_pro_branding` | Mengatur branding sekolah PRO (nama sekolah, warna aksen, logo) |
| `update_pro_ai_config` | Mengatur konfigurasi topik AI kustom (khusus PRO) |

*Tambahan khusus mode `stdio` lokal: `login_google`, `complete_login`, `logout_google`.*

Resource: `ulanganku://question-schema` (panduan skema 9 format soal + tabel Markdown).

## Keamanan

- **OAuth 2.1 + PKCE S256 + Google OAuth**: Client remote mendaftar lewat RFC 7591 (`/api/mcp/oauth/register`), pengguna menyetujui lewat Google OAuth resmi (`/api/mcp/oauth/authorize`), dan kode otorisasi ditukar dengan token Bearer `ul_mcp_...` ber-hash SHA-256 di `mcp_tokens` (berlaku 90 hari).
- **Bearer-Only di `/api/mcp`**: Endpoint Remote MCP tidak pernah menerima cookie sesi browser, sehingga aman dengan header CORS `Access-Control-Allow-Origin: *`.
- **Scoping Akun Ketat**: Setiap query dan mutasi dibatasi pada `owner_id` akun pemilik token.
