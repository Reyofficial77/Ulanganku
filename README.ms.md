<h1 align="center">Ulanganku</h1>

<p align="center">
  <a href="./README.md">Bahasa Indonesia</a> | <a href="./README.en.md">English</a> | <strong>Bahasa Melayu</strong>
</p>

Platform ujian dalam talian untuk guru dan sekolah: guru log masuk dengan Google, menyusun atau menjana soalan (termasuk bantuan AI & MCP), menerbitkan pautan ringkas `https://domain-anda/{namaUjian}`, dan murid terus menjawab tanpa perlu mendaftar akaun atau log masuk.

Untuk panduan pemasangan tempatan, pemboleh ubah persekitaran, Google OAuth, pangkalan data Neon Postgres, dan penerbitan ke Vercel, lihat [SETUP.md](./SETUP.md). Untuk integrasi AI Agent melalui Model Context Protocol, lihat [mcp/README.md](./mcp/README.md).

---

## Keupayaan Utama

- **Pemasa ujian terbina dalam & disahkan pelayan**: Had masa dikira di pelayan daripada `started_at`, lengkap dengan penyerahan automatik apabila masa tamat.
- **Murid menjawab tanpa log masuk**: Murid hanya membuka pautan `/{namaUjian}` dan mengisi nama penuh tanpa akaun Google.
- **9 format soalan + kandungan kaya**: Menyokong aneka pilihan, pilihan berganda, benar/salah, jawapan ringkas, isi tempat kosong, numerik, padanan, susunan, dan esei, termasuk petikan bacaan Markdown, jadual Markdown, gambar soalan, dan paparan pecahan menegak.
- **Penilaian AI automatik + semakan guru**: Jawapan ringkas, isi tempat kosong, numerik, dan esei dinilai oleh Gemini (`gemini-3.5-flash-lite`) dan guru boleh menyemak atau melaraskan markah di halaman **Keputusan**.
- **47 Templat Soalan Kurikulum Merdeka**: Templat terbina dalam merangkumi tahap **SD / MI**, **SMP / MTs**, **SMA / MA**, dan **SMK / MAK** selaras dengan Kurikulum Merdeka terkini, lengkap dengan penapis tahap/kelas/subjek, nama pencipta, dan pratonton soalan.
- **Pemantauan langsung & analitik**: Pantau peserta yang sedang menjawab, terputus sambungan, atau telah menghantar berserta taburan markah.
- **Integrasi MCP Jauh & Tempatan**: Sambungkan pembantu AI (ChatGPT, Claude, Cursor, Antigravity, Gemini CLI) melalui `/api/mcp` atau `mcp/server.ts`.

---

## Laluan Utama Aplikasi

| Laluan | Fungsi |
| --- | --- |
| `/` | Halaman utama |
| `/login` | Log masuk Google untuk guru |
| `/dashboard` | Ringkasan dashboard guru dan aktiviti terkini |
| `/dashboard/ulangan`, `/dashboard/ulangan/:id` | Senarai ujian & editor soalan |
| `/dashboard/hasil`, `/dashboard/hasil/:id` | Keputusan, analitik kelas, dan semakan jawapan |
| `/dashboard/template`, `/template`, `/template/:slug` | Katalog templat kurikulum dan pengurusan templat guru |
| `/preview/:id` | Simulasi paparan murid untuk guru |
| `/{namaUjian}` | Halaman ujian murid (tanpa log masuk) |

---

## Dokumentasi Berkaitan

- [SETUP.md](./SETUP.md) - Panduan pemasangan tempatan, pemboleh ubah persekitaran, Neon Postgres, Google OAuth, dan Vercel.
- [mcp/README.md](./mcp/README.md) - Panduan penyambungan Remote MCP (`/api/mcp`) dan Local stdio MCP.

## Ulanganku AI

Rujuk [AI_SETUP.md](./AI_SETUP.md) untuk pangkalan data AI berasingan, harga model, migrasi dan ujian setempat.
