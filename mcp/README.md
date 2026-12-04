# Ulanganku MCP Server

Model Context Protocol (MCP) server agar AI Agent (Antigravity, Claude Desktop, Cursor, VS Code, dll.) dapat tersambung ke situs **Ulanganku** (`https://www.myulangan.my.id`), meminta pengguna login melalui akun Google-nya, lalu langsung membuat, mengedit, dan menerbitkan soal ulangan ke dashboard akun tersebut.

**Tidak perlu `DATABASE_URL` atau konfigurasi akun manual.**

## Alur Koneksi & Login Google

1. Sambungkan AI Agent ke `ulanganku-mcp`.
2. Saat pengguna meminta AI Agent membuat/melihat ulangan, jika belum tersambung, MCP server otomatis membuat permintaan login Google dan mengembalikan `loginUrl`.
3. AI Agent menampilkan tautan `loginUrl` kepada pengguna. Pengguna cukup membuka tautan tersebut di browser dan memilih **akun Google** yang ulangannya ingin disimpan.
4. AI Agent memanggil `complete_login` (atau mengulangi tool tadi), token disimpan aman di `~/.ulanganku/mcp-auth.json`, dan ulangan langsung masuk ke dashboard situs asli!

## Daftar Tools (14 Tools)

### Autentikasi Google
| Tool | Fungsi |
|---|---|
| `login_google` | Memulai login akun Google dan mengembalikan `loginUrl` (gunakan `force=true` untuk ganti akun) |
| `complete_login` | Menunggu konfirmasi login Google dari browser dan menyimpan sesi akun |
| `whoami` | Melihat akun Google Ulanganku yang sedang tersambung |
| `logout_google` | Mencabut token MCP saat ini agar bisa berganti akun Google |

### Pengelolaan Ulangan & Soal
| Tool | Fungsi |
|---|---|
| `list_exams` | Melihat daftar ulangan milik akun Google yang sedang login |
| `get_exam` | Membaca detail & seluruh soal dari satu ulangan |
| `create_exam` | Membuat draf ulangan baru beserta soal (mendukung 9 format + soal cerita) |
| `add_questions` | Menambahkan soal baru ke ulangan yang sudah ada |
| `update_exam` | Memperbarui metadata ulangan dan/atau daftar soal |
| `delete_question` | Menghapus satu soal dari ulangan |
| `publish_exam` | Memvalidasi & menerbitkan ulangan dengan slug publik |
| `close_exam` | Menutup ulangan yang sedang aktif |
| `list_templates` | Mencari template ulangan bawaan maupun pribadi |
| `create_exam_from_template` | Membuat draf ulangan dari template |

Resource: `ulanganku://question-schema` (panduan skema 9 format soal dan alur autentikasi).

## Cara Menjalankan & Menghubungkan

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

*(Opsional: tambahkan `"env": { "ULANGANKU_BASE_URL": "https://www.myulangan.my.id" }` jika ingin mengarahkan ke domain custom/staging lain.)*

## Keamanan

- **Google OAuth + PKCE-style Poll Secret**: Login diotorisasi langsung di browser melalui Google OAuth resmi Ulanganku (`https://www.myulangan.my.id/api/auth/google/callback`), lalu ditukar dengan token Bearer (`ul_mcp_...`) bertingkat hash SHA-256 di tabel `mcp_tokens` (berlaku 90 hari, dapat dicabut kapan saja via `logout_google`).
- **Scoping Akun Ketat**: Setiap endpoint API (`/api/exams`, `/api/templates`) memvalidasi sesi token ke pemilik akun (`owner_id`) — tidak ada akses lintas akun.
- **Penyimpanan Lokal Aman**: Token disimpan per-domain di `~/.ulanganku/mcp-auth.json` (`0600`).
