<h1 align="center">Ulanganku</h1>

<p align="center">
  <a href="./README.md">Bahasa Indonesia</a> | <strong>English</strong> | <a href="./README.ms.md">Bahasa Melayu</a>
</p>

An online exam platform for teachers and schools: teachers sign in with Google, author or generate questions (with AI & MCP assistance), publish a short link `https://your-domain/{examSlug}`, and students take the exam immediately without creating an account or logging in.

For local setup, environment variables, Google OAuth, Neon Postgres database, and Vercel deployment instructions, see [SETUP.md](./SETUP.md). For AI Agent integration via the Model Context Protocol, see [mcp/README.md](./mcp/README.md).

---

## Core Capabilities

- **Server-validated exam timer**: Exam deadlines are calculated server-side from `started_at`, with automatic submission when time expires and navigation confirmation safeguards.
- **No student login required**: Students open `/{examSlug}` and enter their name directly without needing a Google account.
- **9 question formats + rich content**: Supports multiple choice, multiple select, true/false, short answer, fill-in-the-blank, numeric, matching, ordering, and essay questions, alongside Markdown reading passages, Markdown tables, embedded question images, vertical fraction rendering, and an automatic Javanese script keyboard when Javanese script/language is detected.
- **Automated AI grading + manual teacher review**: Short answer, fill-in-the-blank, numeric, and essay responses are graded automatically by Gemini (`gemini-3.5-flash-lite` with fallback support), and teachers can inspect and adjust per-question scores on the **Results** page.
- **47 Kurikulum Merdeka Exam Templates**: Built-in templates across **SD / MI**, **SMP / MTs**, **SMA / MA**, and **SMK / MAK** aligned with Indonesia's latest curriculum (Kurikulum Merdeka), complete with level/grade/subject filters, creator attribution, sample question previews, and community/private template management.
- **Live monitoring & analytics**: Track active, disconnected, and submitted participants, score distributions, and hardest-question insights in real time.
- **Remote & Local MCP integration**: Connect AI assistants (ChatGPT, Claude, Cursor, Antigravity, Gemini CLI) via Remote HTTP MCP (`/api/mcp` with OAuth 2.1 PKCE) or Local stdio MCP (`mcp/server.ts`) to inspect templates and draft exams directly in the teacher dashboard.

---

## Question Formats & Grading

Each question carries a weight of `1-100`, an optional image (stored in Postgres and served via `/api/img/:id`), and an optional explanation shown in wrong-question reviews.

| Format | Grading |
| --- | --- |
| Multiple choice, Multiple select, True/False | Graded automatically on the server |
| Matching, Ordering | Graded automatically on the server |
| Short answer, Fill-in-the-blank, Numeric | Mathematical/text normalizer (case, decimal comma/dot, fractions/percentages) + AI grading |
| Essay | Rubric-based AI grading + manual teacher override |
| Story / Story + image / Image | Supports Markdown passages & tables paired with any of the formats above |

---

## Tech Stack & Application Routes

- **Frontend**: React 19, TypeScript 5.7, Vite 8, Tailwind CSS v4 (`src/`)
- **Backend**: Vercel Serverless Functions Node.js (`api/index.ts`, `api/auth/logout.ts`, `api/_lib/*`)
- **Database**: Neon Serverless Postgres (`schema.sql` and automatic migrations in `api/_lib/db.ts`)
- **AI**: Google AI Studio Gemini API (`api/_lib/gemini.ts`, `api/_lib/ai-grading.ts`, `api/_lib/pro.ts`)
- **MCP**: Remote HTTP MCP + OAuth 2.1 PKCE (`api/_lib/mcp-remote.ts`) and Local stdio MCP (`mcp/server.ts`)

| Route | Purpose |
| --- | --- |
| `/` | Landing page |
| `/login` | Teacher Google Sign-In |
| `/dashboard` | Teacher dashboard home, summary metrics, and recent activity |
| `/dashboard/ulangan`, `/dashboard/ulangan/:id` | Exam list & question/settings editor |
| `/dashboard/hasil`, `/dashboard/hasil/:id` | Results, class analytics, and per-student grading |
| `/dashboard/template`, `/template`, `/template/:slug` | Curriculum template catalog, detail preview, and teacher template manager |
| `/dashboard/pengaturan` | Theme, accent color, and custom AI settings (PRO) |
| `/dashboard/pro`, `/unlockpro` | PRO branding settings & PRO activation |
| `/preview/:id` | Interactive student-view exam preview for teachers |
| `/{examSlug}` | Student exam runner (no login required) |

---

## Related Documentation

- [SETUP.md](./SETUP.md) - Local setup, environment variables, Neon DB, Google OAuth, Gemini API, and Vercel deployment.
- [mcp/README.md](./mcp/README.md) - Connecting Remote MCP (`/api/mcp`) and Local stdio MCP to AI clients.

## Ulanganku AI

See [AI_SETUP.md](./AI_SETUP.md) for the separate AI database, model pricing, migrations, and local tests.
