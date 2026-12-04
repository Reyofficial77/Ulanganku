#!/usr/bin/env node
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { FORMATS, KINDS, sanitizeQuestions, type Question } from "../api/_lib/exams.js";
import { HttpError } from "../api/_lib/http.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const DEFAULT_BASE_URL = "https://www.myulangan.my.id";
const AUTH_DIR = join(homedir(), ".ulanganku");
const AUTH_FILE = join(AUTH_DIR, "mcp-auth.json");
const PENDING_FILE = join(AUTH_DIR, "mcp-pending.json");

/** Muat .env opsional (misal untuk override ULANGANKU_BASE_URL) tanpa menimpa env yang sudah ada. */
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

function getBaseUrl(): string {
  const raw = process.env.ULANGANKU_BASE_URL?.trim() || DEFAULT_BASE_URL;
  return raw.replace(/\/+$/, "");
}

type StoredUser = {
  id: string;
  email: string;
  name: string;
  picture?: string | null;
};

type StoredAuthEntry = {
  token: string;
  user: StoredUser;
  savedAt: string;
};

type AuthStore = Record<string, StoredAuthEntry>;

type PendingLogin = {
  requestId: string;
  pollSecret: string;
  loginUrl: string;
  expiresAt: number;
  label: string;
};

type PendingStore = Record<string, PendingLogin>;

class LoginRequiredError extends Error {
  constructor(
    public loginUrl: string,
    public alreadyPending: boolean,
  ) {
    super(
      alreadyPending
        ? "Login Google belum diselesaikan di browser."
        : "Akun Google Ulanganku belum terhubung.",
    );
  }
}

function readJsonStore<T extends Record<string, any>>(filePath: string): T {
  try {
    if (!existsSync(filePath)) return {} as T;
    const parsed = JSON.parse(readFileSync(filePath, "utf8"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as T) : ({} as T);
  } catch {
    return {} as T;
  }
}

function writeJsonStore(filePath: string, store: Record<string, any>) {
  if (!existsSync(AUTH_DIR)) {
    mkdirSync(AUTH_DIR, { recursive: true, mode: 0o700 });
  }
  try {
    chmodSync(AUTH_DIR, 0o700);
  } catch {
    // Abaikan jika OS (Windows) tidak memakai chmod POSIX.
  }
  writeFileSync(filePath, JSON.stringify(store, null, 2), { encoding: "utf8", mode: 0o600 });
}

function getStoredAuth(baseUrl: string): StoredAuthEntry | null {
  const store = readJsonStore<AuthStore>(AUTH_FILE);
  const entry = store[baseUrl];
  if (!entry || typeof entry.token !== "string" || !entry.token.startsWith("ul_mcp_")) return null;
  return entry;
}

function saveStoredAuth(baseUrl: string, entry: StoredAuthEntry) {
  const store = readJsonStore<AuthStore>(AUTH_FILE);
  store[baseUrl] = entry;
  writeJsonStore(AUTH_FILE, store);
}

function clearStoredAuth(baseUrl: string) {
  const store = readJsonStore<AuthStore>(AUTH_FILE);
  if (baseUrl in store) {
    delete store[baseUrl];
    writeJsonStore(AUTH_FILE, store);
  }
}

function getPendingLogin(baseUrl: string): PendingLogin | null {
  const store = readJsonStore<PendingStore>(PENDING_FILE);
  const entry = store[baseUrl];
  if (!entry || typeof entry.requestId !== "string" || typeof entry.pollSecret !== "string") return null;
  if (Date.now() >= Number(entry.expiresAt ?? 0)) {
    clearPendingLogin(baseUrl);
    return null;
  }
  return entry;
}

function savePendingLogin(baseUrl: string, pending: PendingLogin) {
  const store = readJsonStore<PendingStore>(PENDING_FILE);
  store[baseUrl] = pending;
  writeJsonStore(PENDING_FILE, store);
}

function clearPendingLogin(baseUrl: string) {
  const store = readJsonStore<PendingStore>(PENDING_FILE);
  if (baseUrl in store) {
    delete store[baseUrl];
    writeJsonStore(PENDING_FILE, store);
  }
}

async function rawHttp<T = any>(
  path: string,
  options: { method?: string; body?: unknown; token?: string | null; timeoutMs?: number } = {},
): Promise<{ status: number; data: T }> {
  const baseUrl = getBaseUrl();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 20_000);
  try {
    const headers: Record<string, string> = { Accept: "application/json" };
    if (options.token) headers.Authorization = `Bearer ${options.token}`;
    if (options.body !== undefined) headers["Content-Type"] = "application/json";

    const response = await fetch(`${baseUrl}${path}`, {
      method: options.method ?? "GET",
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });
    const text = await response.text();
    let data: any = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = { error: text.slice(0, 300) };
    }
    return { status: response.status, data };
  } finally {
    clearTimeout(timer);
  }
}

async function startGoogleLogin(label = "AI Agent (MCP)"): Promise<PendingLogin> {
  const baseUrl = getBaseUrl();
  const { status, data } = await rawHttp("/api/mcp/auth/start", { method: "POST", body: {} });
  if (status < 200 || status >= 300 || !data?.requestId || !data?.pollSecret || !data?.loginUrl) {
    throw new HttpError(status || 502, data?.error || "Gagal memulai sesi login Google MCP.");
  }
  const pending: PendingLogin = {
    requestId: String(data.requestId),
    pollSecret: String(data.pollSecret),
    loginUrl: String(data.loginUrl),
    expiresAt: Date.now() + Number(data.expiresInSeconds ?? 600) * 1000,
    label,
  };
  savePendingLogin(baseUrl, pending);
  return pending;
}

async function pollPendingLogin(pending: PendingLogin): Promise<{ status: "pending" | "approved" | "expired"; entry?: StoredAuthEntry }> {
  const baseUrl = getBaseUrl();
  const { status, data } = await rawHttp("/api/mcp/auth/poll", {
    method: "POST",
    body: {
      requestId: pending.requestId,
      pollSecret: pending.pollSecret,
      label: pending.label,
    },
  });
  if (status === 200 && data?.status === "approved" && data?.token && data?.user) {
    const entry: StoredAuthEntry = {
      token: String(data.token),
      user: {
        id: String(data.user.id),
        email: String(data.user.email),
        name: String(data.user.name),
        picture: data.user.picture ? String(data.user.picture) : null,
      },
      savedAt: new Date().toISOString(),
    };
    saveStoredAuth(baseUrl, entry);
    clearPendingLogin(baseUrl);
    return { status: "approved", entry };
  }
  if (status === 200 && data?.status === "pending") {
    return { status: "pending" };
  }
  if (status === 410 || data?.status === "expired" || data?.status === "consumed") {
    clearPendingLogin(baseUrl);
    return { status: "expired" };
  }
  throw new HttpError(status || 502, data?.error || "Gagal memeriksa status login Google MCP.");
}

async function ensureLoggedIn(): Promise<StoredAuthEntry> {
  const baseUrl = getBaseUrl();
  const stored = getStoredAuth(baseUrl);
  if (stored) return stored;

  const pending = getPendingLogin(baseUrl);
  if (pending) {
    const polled = await pollPendingLogin(pending);
    if (polled.status === "approved" && polled.entry) return polled.entry;
    if (polled.status === "pending") {
      throw new LoginRequiredError(pending.loginUrl, true);
    }
  }

  const started = await startGoogleLogin();
  throw new LoginRequiredError(started.loginUrl, false);
}

async function authedApi<T = any>(
  path: string,
  options: { method?: string; body?: unknown } = {},
): Promise<{ data: T; user: StoredUser }> {
  const baseUrl = getBaseUrl();
  const auth = await ensureLoggedIn();
  const res = await rawHttp<T & { error?: string }>(path, { ...options, token: auth.token });

  if (res.status === 401) {
    clearStoredAuth(baseUrl);
    const started = await startGoogleLogin();
    throw new LoginRequiredError(started.loginUrl, false);
  }
  if (res.status < 200 || res.status >= 300) {
    throw new HttpError(res.status, res.data?.error || `Permintaan API gagal (HTTP ${res.status}).`);
  }
  return { data: res.data, user: auth.user };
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
  if (error instanceof LoginRequiredError) {
    return {
      isError: true,
      content: [
        {
          type: "text" as const,
          text: JSON.stringify(
            {
              actionRequired: "GOOGLE_LOGIN",
              message: error.alreadyPending
                ? "Pengguna belum menyelesaikan login Google. Minta pengguna membuka tautan berikut dan masuk dengan akun Google Ulanganku yang diinginkan, lalu panggil tool `complete_login` (atau ulangi tool ini)."
                : "Untuk menyimpan ulangan ke akun Google pengguna, minta pengguna membuka tautan login berikut di browser dan memilih akun Google-nya, lalu panggil tool `complete_login` (atau ulangi tool ini).",
              loginUrl: error.loginUrl,
              site: getBaseUrl(),
            },
            null,
            2,
          ),
        },
      ],
    };
  }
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
  version: "1.1.0",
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
          "## Alur Autentikasi Akun Google",
          "- Jika belum login, tool apa pun akan mengembalikan `loginUrl`. Tampilkan `loginUrl` kepada pengguna agar ia login dengan akun Google yang diinginkan, lalu panggil `complete_login` atau ulangi tool.",
          "- Gunakan `whoami` untuk mengecek akun Google yang sedang tersambung, atau `logout_google` untuk berganti akun.",
          "",
          "## Format Soal (9 Tipe Jawaban)",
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
          "- `story` mendukung format Markdown (tebal, miring, daftar, kutipan, serta **tabel Markdown** `| Kolom 1 | Kolom 2 |\\n| --- | --- |\\n| ... | ... |`) yang akan dirender sebagai tabel HTML rapi untuk siswa.",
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

/* ------------------------- Auth Tools (Google OAuth) ------------------------- */

server.tool(
  "login_google",
  "Memulai login akun Google Ulanganku agar AI Agent dapat menyimpan soal ke dashboard pengguna. Mengembalikan tautan loginUrl untuk dibuka oleh pengguna.",
  {
    force: z.boolean().default(false).describe("Set true untuk mengganti akun / meminta tautan login baru"),
    label: z.string().max(80).default("AI Agent (MCP)").describe("Nama perangkat/agent yang tersambung"),
  },
  async ({ force, label }) => {
    try {
      const baseUrl = getBaseUrl();
      if (!force) {
        const existing = getStoredAuth(baseUrl);
        if (existing) {
          const check = await rawHttp<{ user: StoredUser | null }>("/api/me", { token: existing.token });
          if (check.status === 200 && check.data?.user) {
            return okResult({
              alreadyLoggedIn: true,
              site: baseUrl,
              user: check.data.user,
              message: `Sudah tersambung ke akun Google ${check.data.user.email}. Gunakan force=true atau logout_google jika ingin ganti akun.`,
            });
          }
          clearStoredAuth(baseUrl);
        }
      } else {
        const existing = getStoredAuth(baseUrl);
        if (existing) {
          await rawHttp("/api/mcp/auth/revoke", { method: "POST", body: {}, token: existing.token }).catch(() => {});
          clearStoredAuth(baseUrl);
        }
        clearPendingLogin(baseUrl);
      }

      const started = await startGoogleLogin(label);
      return okResult({
        status: "pending",
        site: baseUrl,
        loginUrl: started.loginUrl,
        expiresInSeconds: Math.max(1, Math.round((started.expiresAt - Date.now()) / 1000)),
        instruction:
          "Minta pengguna membuka loginUrl di browser dan memilih akun Google yang ulangannya ingin dikelola. Setelah selesai, panggil `complete_login`.",
      });
    } catch (error) {
      return errResult(error);
    }
  },
);

server.tool(
  "complete_login",
  "Menunggu/memeriksa penyelesaian login Google setelah pengguna membuka loginUrl, lalu menyimpan sesi akun secara lokal.",
  {
    waitSeconds: z.number().int().min(0).max(30).default(3).describe("Lama polling maksimal dalam detik (0-30)"),
  },
  async ({ waitSeconds }) => {
    try {
      const baseUrl = getBaseUrl();
      const existing = getStoredAuth(baseUrl);
      if (existing) {
        return okResult({ status: "approved", site: baseUrl, user: existing.user });
      }
      const pending = getPendingLogin(baseUrl);
      if (!pending) {
        const started = await startGoogleLogin();
        return okResult({
          status: "pending",
          site: baseUrl,
          loginUrl: started.loginUrl,
          message: "Belum ada permintaan login aktif. Tautan login baru telah dibuat; silakan buka loginUrl di browser lalu panggil complete_login lagi.",
        });
      }

      const deadline = Date.now() + waitSeconds * 1000;
      while (true) {
        const polled = await pollPendingLogin(pending);
        if (polled.status === "approved" && polled.entry) {
          return okResult({
            status: "approved",
            site: baseUrl,
            user: polled.entry.user,
            message: `Berhasil tersambung dengan akun Google ${polled.entry.user.email}.`,
          });
        }
        if (polled.status === "expired") {
          const started = await startGoogleLogin();
          return okResult({
            status: "expired",
            site: baseUrl,
            loginUrl: started.loginUrl,
            message: "Tautan login sebelumnya kedaluwarsa. Gunakan loginUrl baru ini lalu panggil complete_login lagi.",
          });
        }
        if (Date.now() >= deadline) {
          return okResult({
            status: "pending",
            site: baseUrl,
            loginUrl: pending.loginUrl,
            message: "Pengguna belum menyelesaikan login Google di browser. Pastikan pengguna sudah mengklik Izinkan/Masuk di browser, lalu panggil complete_login lagi.",
          });
        }
        await new Promise((resolveDelay) => setTimeout(resolveDelay, 1200));
      }
    } catch (error) {
      return errResult(error);
    }
  },
);

server.tool(
  "whoami",
  "Cek status koneksi dan akun Google Ulanganku yang sedang aktif di MCP.",
  {},
  async () => {
    try {
      const { data } = await authedApi<{ user: StoredUser | null }>("/api/me");
      return okResult({
        connected: Boolean(data.user),
        site: getBaseUrl(),
        user: data.user,
      });
    } catch (error) {
      return errResult(error);
    }
  },
);

server.tool(
  "logout_google",
  "Putuskan sambungan akun Google saat ini dan cabut token MCP agar dapat berganti ke akun Google lain.",
  {},
  async () => {
    try {
      const baseUrl = getBaseUrl();
      const existing = getStoredAuth(baseUrl);
      if (existing) {
        await rawHttp("/api/mcp/auth/revoke", { method: "POST", body: {}, token: existing.token }).catch(() => {});
        clearStoredAuth(baseUrl);
      }
      clearPendingLogin(baseUrl);
      return okResult({
        ok: true,
        site: baseUrl,
        message: "Sesi akun Google MCP telah diputuskan. Panggil login_google untuk masuk dengan akun lain.",
      });
    } catch (error) {
      return errResult(error);
    }
  },
);

/* ------------------------- Exam & Template Tools ------------------------- */

server.tool(
  "list_exams",
  "Daftar semua ulangan milik akun Google Ulanganku yang sedang login (beserta status, jumlah soal, dan peserta).",
  {
    status: z.enum(["all", "draft", "published", "closed"]).default("all").describe("Filter status ulangan"),
    limit: z.number().int().min(1).max(100).default(30).describe("Jumlah maksimal hasil"),
  },
  async ({ status, limit }) => {
    try {
      const { data, user } = await authedApi<{ exams: any[] }>("/api/exams");
      const filtered = (data.exams ?? [])
        .filter((exam) => status === "all" || exam.status === status)
        .slice(0, limit);
      return okResult({
        site: getBaseUrl(),
        owner: { email: user.email, name: user.name },
        exams: filtered,
      });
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
      const { data } = await authedApi<{ exam: any }>(`/api/exams/${examId}`);
      return okResult(data);
    } catch (error) {
      return errResult(error);
    }
  },
);

server.tool(
  "create_exam",
  "Buat draf ulangan baru di dashboard akun Google pengguna yang sedang login, lengkap dengan metadata dan daftar soal awal (mendukung 9 format soal + soal cerita).",
  {
    title: z.string().min(1).max(120).describe("Judul ulangan"),
    className: z.string().max(40).default("").describe("Nama kelas / mapel (contoh: 'VII · Prakarya')"),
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
      const sanitizedQuestions =
        args.questions && args.questions.length > 0 ? prepareQuestionsForSanitize(args.questions) : undefined;
      const { data, user } = await authedApi<{ exam: any }>("/api/exams", {
        method: "POST",
        body: {
          title: args.title.trim().slice(0, 120),
          className: args.className.trim().slice(0, 40),
          durationMin: args.durationMin,
          instructions: args.instructions.trim().slice(0, 2000),
          shuffle: args.shuffle,
          showScore: args.showScore,
          allowRetake: args.allowRetake,
          maxAttempts: args.maxAttempts,
          ...(sanitizedQuestions ? { questions: sanitizedQuestions } : {}),
        },
      });
      return okResult({
        message: "Draf ulangan berhasil dibuat di dashboard Ulanganku.",
        site: getBaseUrl(),
        owner: { email: user.email, name: user.name },
        editorUrl: `${getBaseUrl()}/dashboard/ulangan/${data.exam.id}`,
        exam: data.exam,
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
      const { data: currentData } = await authedApi<{ exam: any }>(`/api/exams/${examId}`);
      const current = currentData.exam;
      if (current.participants > 0) {
        throw new HttpError(409, "Soal terkunci karena sudah ada murid yang mengerjakan.");
      }

      const incoming = prepareQuestionsForSanitize(questions);
      const existing: Question[] =
        current.questions.length === 1 &&
        !String(current.questions[0].text ?? "").trim() &&
        Array.isArray(current.questions[0].options) &&
        current.questions[0].options.every((o: string) => !o.trim())
          ? []
          : current.questions;

      const merged = sanitizeQuestions([...existing, ...incoming]);
      const { data: updatedData } = await authedApi<{ exam: any }>(`/api/exams/${examId}`, {
        method: "PUT",
        body: { questions: merged },
      });
      return okResult({
        message: `${incoming.length} soal berhasil ditambahkan (total ${updatedData.exam.questions.length} soal).`,
        exam: updatedData.exam,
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
  async ({ examId, questions, ...metadata }) => {
    try {
      const payload: Record<string, unknown> = { ...metadata };
      if (questions !== undefined) {
        payload.questions = prepareQuestionsForSanitize(questions);
      }
      const { data } = await authedApi<{ exam: any }>(`/api/exams/${examId}`, {
        method: "PUT",
        body: payload,
      });
      return okResult({
        message: "Ulangan berhasil diperbarui.",
        exam: data.exam,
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
      const { data: currentData } = await authedApi<{ exam: any }>(`/api/exams/${examId}`);
      const current = currentData.exam;
      if (current.participants > 0) {
        throw new HttpError(409, "Soal terkunci karena sudah ada murid yang mengerjakan.");
      }
      const next = (current.questions as Question[]).filter((item) => item.id !== questionId);
      if (next.length === current.questions.length) {
        throw new HttpError(404, "Soal dengan ID tersebut tidak ditemukan di ulangan ini.");
      }
      const { data: updatedData } = await authedApi<{ exam: any }>(`/api/exams/${examId}`, {
        method: "PUT",
        body: { questions: next },
      });
      return okResult({
        message: "Soal berhasil dihapus.",
        remainingQuestions: updatedData.exam.questions.length,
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
  async ({ examId, slug }) => {
    try {
      const { data } = await authedApi<{ exam: any; url: string }>(`/api/exams/${examId}/publish`, {
        method: "POST",
        body: slug ? { slug } : {},
      });
      return okResult({
        message: "Ulangan berhasil dipublikasikan.",
        url: data.url,
        exam: data.exam,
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
      const { data } = await authedApi<{ exam: any }>(`/api/exams/${examId}/close`, {
        method: "POST",
        body: {},
      });
      return okResult({
        message: "Ulangan berhasil ditutup.",
        exam: data.exam,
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
      const params = new URLSearchParams();
      if (query) params.set("q", query);
      if (subject) params.set("subject", subject);
      if (grade) params.set("grade", grade);
      const qs = params.toString();
      const stored = getStoredAuth(getBaseUrl());
      const res = await rawHttp<{ templates?: any[]; error?: string }>(`/api/templates${qs ? `?${qs}` : ""}`, {
        token: stored?.token ?? null,
      });
      if (res.status < 200 || res.status >= 300) {
        throw new HttpError(res.status, res.data?.error || `Gagal mengambil template (HTTP ${res.status}).`);
      }
      return okResult(res.data);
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
      const { data } = await authedApi<{ exam: any }>(`/api/templates/${templateId}/use`, {
        method: "POST",
        body: {},
      });
      return okResult({
        message: "Draf ulangan berhasil dibuat dari template.",
        editorUrl: `${getBaseUrl()}/dashboard/ulangan/${data.exam.id}`,
        ...data,
      });
    } catch (error) {
      return errResult(error);
    }
  },
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(`Ulanganku MCP server berjalan (stdio) -> ${getBaseUrl()}`);
}

main().catch((error) => {
  console.error("Fatal MCP server error:", error);
  process.exit(1);
});
