# Ulanganku MCP Server

Model Context Protocol (MCP) server agar AI Agent (Antigravity, Claude Desktop, Cursor, VS Code, dll.) dapat tersambung langsung ke proyek **Ulanganku** untuk membuat, mengedit, dan menerbitkan soal ulangan secara terstruktur.

## Fitur Tools

| Tool | Fungsi |
|---|---|
| `list_exams` | Melihat daftar ulangan milik guru |
| `get_exam` | Membaca detail & seluruh soal dari satu ulangan |
| `create_exam` | Membuat draf ulangan baru beserta soal (mendukung 9 format + soal cerita) |
| `add_questions` | Menambahkan soal baru ke ulangan yang sudah ada |
| `update_exam` | Memperbarui metadata ulangan dan/atau daftar soal |
| `delete_question` | Menghapus satu soal dari ulangan |
| `publish_exam` | Memvalidasi & menerbitkan ulangan dengan slug publik |
| `close_exam` | Menutup ulangan yang sedang aktif |
| `list_templates` | Mencari template ulangan bawaan maupun pribadi |
| `create_exam_from_template` | Membuat draf ulangan dari template |

Resource: `ulanganku://question-schema` (panduan skema 9 format soal).

## Cara Menjalankan & Menghubungkan

### 1. Build MCP Server

```bash
pnpm run mcp:build
```

### 2. Atur Environment Variable

Pastikan file `.env` di root proyek (atau blok `env` di konfigurasi MCP client) memiliki:

- `DATABASE_URL` — URL koneksi Neon PostgreSQL
- `ULANGANKU_USER_EMAIL` (atau `ULANGANKU_USER_ID`) — email akun Google guru yang sudah pernah login ke Ulanganku
- `ULANGANKU_BASE_URL` *(opsional)* — domain produksi untuk URL publik saat `publish_exam`

### 3. Konfigurasi di MCP Client (Claude Desktop / Cursor / Antigravity)

```json
{
  "mcpServers": {
    "ulanganku": {
      "command": "node",
      "args": [
        "C:/Users/ASUS VIVOBOOK/Documents/ulanganku_work/mcp/dist/mcp/server.js"
      ],
      "env": {
        "DATABASE_URL": "postgresql://...",
        "ULANGANKU_USER_EMAIL": "guru@contoh.com",
        "ULANGANKU_BASE_URL": "https://ulanganku.vercel.app"
      }
    }
  }
}
```

## Keamanan

- **Scoping Akun Ketat**: Setiap query dan mutasi dibatasi pada `owner_id` dari akun yang dikonfigurasi (`ULANGANKU_USER_EMAIL` / `ULANGANKU_USER_ID`) — mencegah akses lintas akun (IDOR/BOLA).
- **Validasi Identik dengan API Web**: Seluruh soal melewati `sanitizeQuestions()`, `publishProblem()`, dan `validateSlug()` dari `api/_lib/exams.ts`.
- **Kunci Integritas Peserta**: Soal tidak dapat diubah/dihapus jika sudah ada murid yang mulai mengerjakan (`participants > 0`).
