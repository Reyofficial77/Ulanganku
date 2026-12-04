#!/usr/bin/env node
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { q } from "../api/_lib/db.js";
import {
  FORMATS,
  KINDS,
  SUMMARY_SQL,
  publishProblem,
  sanitizeQuestions,
  toExam,
  toSummary,
  validateSlug,
  type Question,
} from "../api/_lib/exams.js";
import { HttpError } from "../api/_lib/http.js";
import { listTemplates, useTemplate } from "../api/_lib/templates.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Muat .env dari root proyek tanpa menimpa environment variable yang sudah disetel. */
function loadDotEnv() {
  const candidates = [
    resolve(process.cwd(), ".env"),
    resolve(__dirname, "..", "..", "..", ".env"),
    resolve(__dirname, "..", "..", ".env"),
    resolve(__dirname, "..", ".env"),
  ];
  for (const envPath of candidates) {
    if (!existsSync(envPath)) continue;
    const raw = readFileSync(envPath, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key) || process.env[key] !== undefined) continue;
      let val = trimmed.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      process.env[key] = val;
    }
    break;
  }
}

loadDotEnv();

type Owner = { id: string; email: string; name: string };

let cachedOwner: Owner | null = null;

/**
 * Resolusi akun guru pemilik ulangan dari environment variable.
 * Seluruh operasi MCP dibatasi secara ketat pada owner_id ini agar tidak terjadi akses lintas-akun.
 */
async function resolveOwner(): Promise<Owner> {
  if (cachedOwner) return cachedOwner;
  const userId = process.env.ULANGANKU_USER_ID?.trim();
  const userEmail = process.env.ULANGANKU_USER_EMAIL?.trim().toLowerCase();

  if (!userId && !userEmail) {
    throw new Error(
      "ULANGANKU_USER_EMAIL atau ULANGANKU_USER_ID belum diatur di .env / konfigurasi MCP. " +
        "Atur salah satunya ke akun guru yang sudah pernah login ke Ulanganku.",
    );
  }

  const rows = userId
    ? await q("SELECT id, email, name FROM users WHERE id = $1 LIMIT 1", [userId])
    : await q("SELECT id, email, name FROM users WHERE lower(email) = $1 LIMIT 1", [userEmail]);

  if (!rows[0]) {
    throw new Error(
      `Akun guru (${userId ? `id=${userId}` : `email=${userEmail}`}) tidak ditemukan di database Ulanganku. ` +
        "Pastikan akun tersebut sudah pernah login minimal sekali di aplikasi web Ulanganku.",
    );
  }

  cachedOwner = {
    id: String(rows[0].id),
    email: String(rows[0].email),
    name: String(rows[0].name),
  };
  return cachedOwner;
}

async function loadOwnedExam(examId: string, ownerId: string) {
  if (!UUID_RE.test(examId)) throw new HttpError(404, "ID ulangan tidak valid.");
  const rows = await q(
    `SELECT e.*, (SELECT count(*)::int FROM submissions s WHERE s.exam_id = e.id) AS participants_n
     FROM exams e WHERE e.id = $1 AND e.owner_id = $2`,
    [examId, ownerId],
  );
  if (!rows[0]) throw new HttpError(404, "Ulangan tidak ditemukan atau bukan milik akun ini.");
  return { ...toExam(rows[0]), participants: Number(rows[0].participants_n) };
}

async function assertOwnImages(questions: Question[], ownerId: string) {
  const ids = [
    ...new Set(
      questions
        .map((question) => question.image?.replace("/api/img/", "").toLowerCase())
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  if (ids.length === 0) return;
  const placeholders = ids.map((_, i) => `$${i + 2}`).join(", ");
  const rows = await q(`SELECT id FROM images WHERE owner_id = $1 AND id::text IN (${placeholders})`, [ownerId, ...ids]);
  if (rows.length !== ids.length) {
    throw new HttpError(400, "Ada gambar soal yang tidak ditemukan atau bukan milik akun ini.");
  }
}

const MatchPairSchema = z.object({
  left: z.string().min(1).max(300).describe("Sisi kiri / pernyataan yang dijodohkan"),
  right: z.string().min(1).max(300).describe("Sisi kanan / pasangan jawaban yang benar"),
});

const QuestionInputSchema = z.object({
  id: z.string().min(1).max(40).optional().describe("ID unik soal (opsional, dibuat otomatis jika dikosongkan)"),
  kind: z
    .enum(KINDS as [string, ...string[]])
    .optional()
    .describe("Jenis konten: sama dengan format, atau 'story' jika memakai teks bacaan/cerita"),
  format: z
    .enum(FORMATS as [string, ...string[]])
    .describe(
      "Bentuk jawaban: multiple_choice | multiple_select | true_false | short_answer | fill_blank | essay | matching | ordering | numeric",
    ),
  text: z.string().min(1).max(3000).describe("Teks pertanyaan"),
  story: z.string().max(6000).optional().describe("Teks bacaan/cerita/stimulus (isi jika soal berbasis cerita)"),
  image: z.string().nullable().optional().describe("URL gambar internal (/api/img/<uuid>) jika sudah diunggah"),
  options: z.array(z.string().max(500)).optional().describe("Pilihan jawaban (2-8 item untuk multiple_choice/multiple_select)"),
  correctIndex: z
    .number()
    .int()
    .min(0)
    .optional()
    .describe("Indeks kunci jawaban (mulai 0) untuk multiple_choice atau true_false (0=Benar, 1=Salah)"),
  correctIndices: z
    .array(z.number().int().min(0))
    .optional()
    .describe("Daftar indeks kunci jawaban benar (mulai 0) untuk multiple_select"),
  acceptedAnswers: z
    .array(z.string().max(200))
    .optional()
    .describe("Daftar variasi jawaban benar (1-10 item) untuk short_answer, fill_blank, atau numeric"),
  matchPairs: z.array(MatchPairSchema).optional().describe("Daftar pasangan (2-10 item) untuk format matching"),
  orderItems: z.array(z.string().min(1).max(300)).optional().describe("Daftar item (2-10 item) untuk format ordering"),
  correctOrder: z
    .array(z.number().int().min(0))
    .optional()
    .describe("Urutan indeks benar (permutasi 0..N-1) untuk format ordering"),
  explanation: z.string().max(2000).optional().describe("Pembahasan / penjelasan jawaban"),
  rubric: z.string().max(2000).optional().describe("Rubrik penilaian (khusus format essay)"),
  points: z.number().int().min(1).max(100).default(1).describe("Bobot nilai soal (integer 1-100)"),
});

type RawQuestionInput = z.infer<typeof QuestionInputSchema>;

function prepareQuestionsForSanitize(items: RawQuestionInput[]): Question[] {
  const prepared = items.map((item) => {
    const story = (item.story ?? "").trim();
    const kind = item.kind ?? (story ? "story" : item.format);
    return {
      ...item,
      id: item.id?.trim() || randomBytes(6).toString("hex"),
      kind,
      story,
      image: item.image ?? null,
      options: item.options ?? [],
      correctIndex: item.correctIndex ?? 0,
      correctIndices: item.correctIndices ?? [],
      acceptedAnswers: item.acceptedAnswers ?? [],
      matchPairs: item.matchPairs ?? [],
      orderItems: item.orderItems ?? [],
      correctOrder: item.correctOrder ?? [],
      explanation: item.explanation ?? "",
      rubric: item.rubric ?? "",
      points: item.points ?? 1,
    };
  });
  return sanitizeQuestions(prepared);
}

function okResult(data: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
  };
}

function errResult(error: unknown) {
  const message =
    error instanceof HttpError
      ? `[HTTP ${error.status}] ${error.message}`
      : error instanceof Error
        ? error.message
        : String(error);
  return {
    isError: true,
    content: [{ type: "text" as const, text: `Error: ${message}` }],
  };
}

const server = new McpServer({
  name: "ulanganku-mcp",
  version: "1.0.0",
});

server.resource(
  "question-schema",
  "ulanganku://question-schema",
  {
    description: "Panduan lengkap format soal Ulanganku (9 tipe jawaban + soal cerita) untuk AI Agent.",
    mimeType: "text/markdown",
  },
  async () => ({
    contents: [
      {
        uri: "ulanganku://question-schema",
        mimeType: "text/markdown",
        text: [
          "# Skema Soal Ulanganku",
          "",
          "Setiap soal harus menggunakan salah satu `format` berikut:",
          "- `multiple_choice`: `options` (2-8 string), `correctIndex` (integer 0..N-1).",
          "- `multiple_select`: `options` (2-8 string), `correctIndices` (array integer unik 0..N-1, minimal 1).",
          "- `true_false`: `correctIndex` (0 = Benar, 1 = Salah). `options` otomatis diisi `['Benar', 'Salah']`.",
          "- `short_answer`: `acceptedAnswers` (1-10 string variasi jawaban benar).",
          "- `fill_blank`: `acceptedAnswers` (1-10 string isian rumpang benar).",
          "- `numeric`: `acceptedAnswers` (1-10 string angka/pecahan/desimal/persen benar).",
          "- `essay`: `rubric` (panduan penilaian untuk guru/AI grader).",
          "- `matching`: `matchPairs` (2-10 objek `{ left, right }`).",
          "- `ordering`: `orderItems` (2-10 string) dan `correctOrder` (permutasi indeks 0..N-1).",
          "",
          "## Soal Berbasis Cerita / Bacaan",
          "- Isi field `story` dengan teks bacaan lengkap dan set `kind: 'story'`.",
          "- `format` tetap menentukan bentuk jawaban (misal `kind: 'story'`, `format: 'multiple_choice'`).",
          "",
          "## Batasan",
          "- Maksimal 200 soal per ulangan.",
          "- `points` integer 1-100.",
          "- Soal tidak dapat diubah jika sudah ada murid yang mengerjakan (`participants > 0`).",
        ].join("\n"),
      },
    ],
  }),
);

server.tool(
  "list_exams",
  "Daftar semua ulangan milik akun guru Ulanganku yang terhubung (beserta status, jumlah soal, dan peserta).",
  {
    status: z.enum(["all", "draft", "published", "closed"]).default("all").describe("Filter status ulangan"),
    limit: z.number().int().min(1).max(100).default(30).describe("Jumlah maksimal hasil"),
  },
  async ({ status, limit }) => {
    try {
      const owner = await resolveOwner();
      const rows =
        status === "all"
          ? await q(`${SUMMARY_SQL} WHERE e.owner_id = $1 ORDER BY e.updated_at DESC LIMIT $2`, [owner.id, limit])
          : await q(`${SUMMARY_SQL} WHERE e.owner_id = $1 AND e.status = $2 ORDER BY e.updated_at DESC LIMIT $3`, [
              owner.id,
              status,
              limit,
            ]);
      return okResult({ owner: { email: owner.email, name: owner.name }, exams: rows.map(toSummary) });
    } catch (error) {
      return errResult(error);
    }
  },
);

server.tool(
  "get_exam",
  "Ambil detail lengkap satu ulangan beserta seluruh daftar soalnya berdasarkan examId.",
  {
    examId: z.string().uuid().describe("UUID ulangan"),
  },
  async ({ examId }) => {
    try {
      const owner = await resolveOwner();
      const exam = await loadOwnedExam(examId, owner.id);
      return okResult({ exam });
    } catch (error) {
      return errResult(error);
    }
  },
);

server.tool(
  "create_exam",
  "Buat draf ulangan baru di Ulanganku, lengkap dengan metadata dan daftar soal awal (mendukung 9 format soal + soal cerita).",
  {
    title: z.string().min(1).max(120).describe("Judul ulangan"),
    className: z.string().max(40).default("").describe("Nama kelas / mapel (contoh: 'VIII-A · IPA')"),
    durationMin: z.number().int().min(1).max(600).default(45).describe("Durasi pengerjaan dalam menit (1-600)"),
    instructions: z.string().max(2000).default("").describe("Petunjuk pengerjaan ulangan untuk murid"),
    shuffle: z.boolean().default(false).describe("Acak urutan soal untuk tiap murid"),
    showScore: z.boolean().default(true).describe("Tampilkan nilai akhir ke murid setelah mengumpulkan"),
    allowRetake: z.boolean().default(false).describe("Izinkan murid mengulang ulangan"),
    maxAttempts: z.number().int().min(0).max(99).default(0).describe("Batas percobaan (0 = tanpa batas jika allowRetake aktif)"),
    questions: z
      .array(QuestionInputSchema)
      .max(200)
      .optional()
      .describe("Daftar soal awal (opsional; jika kosong, dibuat 1 soal pilihan ganda kosong sebagai kerangka)"),
  },
  async (args) => {
    try {
      const owner = await resolveOwner();
      let questions: Question[];
      if (args.questions && args.questions.length > 0) {
        questions = prepareQuestionsForSanitize(args.questions);
        await assertOwnImages(questions, owner.id);
      } else {
        questions = [
          {
            id: randomBytes(6).toString("hex"),
            kind: "multiple_choice",
            format: "multiple_choice",
            text: "",
            story: "",
            image: null,
            options: ["", "", "", ""],
            correctIndex: 0,
            acceptedAnswers: [],
            explanation: "",
            rubric: "",
            points: 1,
          },
        ];
      }

      const [row] = await q(
        `INSERT INTO exams (owner_id, title, class_name, duration_min, instructions, shuffle, show_score, allow_retake, max_attempts, questions)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb)
         RETURNING *`,
        [
          owner.id,
          args.title.trim().slice(0, 120),
          args.className.trim().slice(0, 40),
          args.durationMin,
          args.instructions.trim().slice(0, 2000),
          args.shuffle,
          args.showScore,
          args.allowRetake,
          args.maxAttempts,
          JSON.stringify(questions),
        ],
      );
      return okResult({
        message: "Draf ulangan berhasil dibuat.",
        exam: { ...toExam(row), participants: 0 },
      });
    } catch (error) {
      return errResult(error);
    }
  },
);

server.tool(
  "add_questions",
  "Tambahkan satu atau beberapa soal baru ke ulangan yang sudah ada (ditolak jika sudah ada murid yang mengerjakan).",
  {
    examId: z.string().uuid().describe("UUID ulangan tujuan"),
    questions: z.array(QuestionInputSchema).min(1).max(200).describe("Daftar soal yang akan ditambahkan"),
  },
  async ({ examId, questions }) => {
    try {
      const owner = await resolveOwner();
      const current = await loadOwnedExam(examId, owner.id);
      if (current.participants > 0) {
        throw new HttpError(409, "Soal terkunci karena sudah ada murid yang mengerjakan.");
      }

      const incoming = prepareQuestionsForSanitize(questions);
      // Hapus soal kerangka kosong bawaan jika ulangan baru berisi 1 soal kosong tak terisi.
      const existing =
        current.questions.length === 1 &&
        !current.questions[0].text.trim() &&
        current.questions[0].options.every((o) => !o.trim())
          ? []
          : current.questions;

      const merged = sanitizeQuestions([...existing, ...incoming]);
      await assertOwnImages(merged, owner.id);

      await q("UPDATE exams SET questions = $1::jsonb, updated_at = now() WHERE id = $2 AND owner_id = $3", [
        JSON.stringify(merged),
        examId,
        owner.id,
      ]);
      const updated = await loadOwnedExam(examId, owner.id);
      return okResult({
        message: `${incoming.length} soal berhasil ditambahkan (total ${updated.questions.length} soal).`,
        exam: updated,
      });
    } catch (error) {
      return errResult(error);
    }
  },
);

server.tool(
  "update_exam",
  "Perbarui metadata ulangan (judul, kelas, durasi, petunjuk, pengaturan) dan/atau ganti daftar soalnya.",
  {
    examId: z.string().uuid().describe("UUID ulangan"),
    title: z.string().min(1).max(120).optional(),
    className: z.string().max(40).optional(),
    durationMin: z.number().int().min(1).max(600).optional(),
    instructions: z.string().max(2000).optional(),
    shuffle: z.boolean().optional(),
    showScore: z.boolean().optional(),
    allowRetake: z.boolean().optional(),
    maxAttempts: z.number().int().min(0).max(99).optional(),
    questions: z.array(QuestionInputSchema).max(200).optional().describe("Jika diisi, mengganti seluruh daftar soal ulangan"),
  },
  async (args) => {
    try {
      const owner = await resolveOwner();
      const current = await loadOwnedExam(args.examId, owner.id);

      let nextQuestions = current.questions;
      if (args.questions !== undefined) {
        const sanitized = prepareQuestionsForSanitize(args.questions);
        if (current.participants > 0 && JSON.stringify(sanitized) !== JSON.stringify(current.questions)) {
          throw new HttpError(409, "Soal terkunci karena sudah ada murid yang mengerjakan.");
        }
        await assertOwnImages(sanitized, owner.id);
        nextQuestions = sanitized;
      }

      await q(
        `UPDATE exams
         SET title = $1, class_name = $2, duration_min = $3, instructions = $4,
             shuffle = $5, show_score = $6, allow_retake = $7, max_attempts = $8,
             questions = $9::jsonb, updated_at = now()
         WHERE id = $10 AND owner_id = $11`,
        [
          (args.title ?? current.title).trim().slice(0, 120),
          (args.className ?? current.className).trim().slice(0, 40),
          args.durationMin ?? current.durationMin,
          (args.instructions ?? current.instructions).trim().slice(0, 2000),
          args.shuffle ?? current.shuffle,
          args.showScore ?? current.showScore,
          args.allowRetake ?? current.allowRetake,
          args.maxAttempts ?? current.maxAttempts,
          JSON.stringify(nextQuestions),
          args.examId,
          owner.id,
        ],
      );
      return okResult({
        message: "Ulangan berhasil diperbarui.",
        exam: await loadOwnedExam(args.examId, owner.id),
      });
    } catch (error) {
      return errResult(error);
    }
  },
);

server.tool(
  "delete_question",
  "Hapus satu soal dari ulangan berdasarkan questionId (ditolak jika sudah ada murid yang mengerjakan).",
  {
    examId: z.string().uuid().describe("UUID ulangan"),
    questionId: z.string().min(1).max(40).describe("ID soal yang akan dihapus"),
  },
  async ({ examId, questionId }) => {
    try {
      const owner = await resolveOwner();
      const current = await loadOwnedExam(examId, owner.id);
      if (current.participants > 0) {
        throw new HttpError(409, "Soal terkunci karena sudah ada murid yang mengerjakan.");
      }
      const next = current.questions.filter((item) => item.id !== questionId);
      if (next.length === current.questions.length) {
        throw new HttpError(404, "Soal dengan ID tersebut tidak ditemukan di ulangan ini.");
      }
      await q("UPDATE exams SET questions = $1::jsonb, updated_at = now() WHERE id = $2 AND owner_id = $3", [
        JSON.stringify(next),
        examId,
        owner.id,
      ]);
      return okResult({
        message: "Soal berhasil dihapus.",
        remainingQuestions: next.length,
      });
    } catch (error) {
      return errResult(error);
    }
  },
);

server.tool(
  "publish_exam",
  "Validasi kelengkapan soal lalu terbitkan (publish) ulangan dengan slug URL publik.",
  {
    examId: z.string().uuid().describe("UUID ulangan"),
    slug: z
      .string()
      .min(3)
      .max(60)
      .optional()
      .describe("Slug URL publik (huruf kecil, angka, tanda hubung; wajib untuk publish pertama kali)"),
  },
  async ({ examId, slug: rawSlug }) => {
    try {
      const owner = await resolveOwner();
      const exam = await loadOwnedExam(examId, owner.id);
      const problem = publishProblem(exam.questions);
      if (problem) throw new HttpError(422, problem);

      const slug = exam.slug && exam.publishedAt ? exam.slug : validateSlug(rawSlug);
      try {
        await q(
          `UPDATE exams SET status = 'published', slug = $1, published_at = COALESCE(published_at, now()), updated_at = now()
           WHERE id = $2 AND owner_id = $3`,
          [slug, examId, owner.id],
        );
      } catch (error: any) {
        if (error?.code === "23505" || /unique/i.test(String(error?.message))) {
          throw new HttpError(409, "Slug URL ini sudah dipakai ulangan lain.");
        }
        throw error;
      }

      const baseUrl = (process.env.ULANGANKU_BASE_URL?.trim() || "https://ulanganku.vercel.app").replace(/\/+$/, "");
      return okResult({
        message: "Ulangan berhasil dipublikasikan.",
        url: `${baseUrl}/${slug}`,
        exam: await loadOwnedExam(examId, owner.id),
      });
    } catch (error) {
      return errResult(error);
    }
  },
);

server.tool(
  "close_exam",
  "Tutup ulangan yang sedang dipublikasikan agar murid baru tidak bisa mulai mengerjakan.",
  {
    examId: z.string().uuid().describe("UUID ulangan"),
  },
  async ({ examId }) => {
    try {
      const owner = await resolveOwner();
      await loadOwnedExam(examId, owner.id);
      await q("UPDATE exams SET status = 'closed', updated_at = now() WHERE id = $1 AND owner_id = $2", [examId, owner.id]);
      return okResult({
        message: "Ulangan berhasil ditutup.",
        exam: await loadOwnedExam(examId, owner.id),
      });
    } catch (error) {
      return errResult(error);
    }
  },
);

server.tool(
  "list_templates",
  "Cari dan lihat daftar template ulangan bawaan (publik) maupun template pribadi milik guru.",
  {
    query: z.string().max(100).optional().describe("Kata kunci pencarian nama/deskripsi/mapel"),
    subject: z.string().max(60).optional().describe("Filter mata pelajaran"),
    grade: z.string().max(80).optional().describe("Filter jenjang/kelas"),
  },
  async ({ query, subject, grade }) => {
    try {
      const owner = await resolveOwner();
      const params = new URLSearchParams();
      if (query) params.set("q", query);
      if (subject) params.set("subject", subject);
      if (grade) params.set("grade", grade);
      const result = await listTemplates(params, owner.id);
      return okResult(result);
    } catch (error) {
      return errResult(error);
    }
  },
);

server.tool(
  "create_exam_from_template",
  "Buat draf ulangan baru secara instan dari sebuah template (bawaan/publik/pribadi).",
  {
    templateId: z.string().uuid().describe("UUID template dari hasil list_templates"),
  },
  async ({ templateId }) => {
    try {
      const owner = await resolveOwner();
      const created = await useTemplate(owner.id, templateId);
      return okResult({
        message: "Draf ulangan berhasil dibuat dari template.",
        ...created,
      });
    } catch (error) {
      return errResult(error);
    }
  },
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("Ulanganku MCP server berjalan (stdio).");
}

main().catch((error) => {
  console.error("Fatal MCP server error:", error);
  process.exit(1);
});
