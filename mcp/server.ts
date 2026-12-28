#!/usr/bin/env node
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import {
  FORMATS,
  KINDS,
  balanceAnswerPositions,
  isSkewedMultipleChoiceBatch,
  sanitizeQuestions,
  summarizeAnswerDistribution,
  type Question,
} from "../api/_lib/exams.js";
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
    .describe(
      "Indeks kunci jawaban (mulai 0) untuk multiple_choice atau true_false (0=Benar, 1=Salah). WAJIB sebarkan correctIndex secara merata ke seluruh opsi (0/A, 1/B, 2/C, 3/D), JANGAN selalu 0 (A).",
    ),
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
  explanation: z
    .string()
    .max(2000)
    .optional()
    .describe("Pembahasan / penjelasan jawaban berdasarkan konsep atau isi jawaban (jangan menyebut huruf opsi A/B/C/D)"),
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
  version: "1.3.0",
});

server.resource(
  "question-schema",
  "ulanganku://question-schema",
  {
    description: "Panduan lengkap format soal dan pengaturan lanjutan Ulanganku untuk AI Agent.",
    mimeType: "text/markdown",
  },
  async () => ({
    contents: [
      {
        uri: "ulanganku://question-schema",
        mimeType: "text/markdown",
        text: [
          "# Skema Soal & Pengaturan Ulanganku",
          "",
          "## Alur Autentikasi Akun Google",
          "- Jika belum login, tool apa pun akan mengembalikan `loginUrl`. Tampilkan `loginUrl` kepada pengguna agar ia login dengan akun Google yang diinginkan, lalu panggil `complete_login` atau ulangi tool.",
          "- Gunakan `whoami` untuk mengecek akun Google yang sedang tersambung beserta status PRO, atau `logout_google` untuk berganti akun.",
          "",
          "## Format Soal (9 Tipe Jawaban)",
          "- `multiple_choice`: `options` (2-8 string), `correctIndex` (integer 0..N-1). **Penting:** sebarkan `correctIndex` secara merata ke seluruh opsi (0/A, 1/B, 2/C, 3/D), JANGAN menumpuk jawaban pada indeks 0 (A). Server/MCP juga menyeimbangkan posisi kunci jawaban secara otomatis kecuali `preserveOptionOrder: true`.",
          "- `multiple_select`: `options` (2-8 string), `correctIndices` (array integer unik 0..N-1, minimal 1).",
          "- `true_false`: `correctIndex` (0 = Benar, 1 = Salah). `options` otomatis diisi `['Benar', 'Salah']`.",
          "- `short_answer`: `acceptedAnswers` (1-10 string variasi jawaban benar).",
          "- `fill_blank`: `acceptedAnswers` (1-10 string isian rumpang benar).",
          "- `numeric`: `acceptedAnswers` (1-10 string angka/pecahan/desimal/persen benar).",
          "- `essay`: `rubric` (panduan penilaian untuk guru/AI grader).",
          "- `matching`: `matchPairs` (2-10 objek `{ left, right }`).",
          "- `ordering`: `orderItems` (2-10 string) dan `correctOrder` (permutasi indeks 0..N-1).",
          "- `explanation`: tulis pembahasan berdasarkan konsep/isi jawaban benar tanpa menyebut huruf opsi (A/B/C/D).",
          "",
          "## Soal Berbasis Cerita / Bacaan",
          "- Isi field `story` dengan teks bacaan lengkap dan set `kind: 'story'`.",
          "- `story` mendukung format Markdown (tebal, miring, daftar, kutipan, serta **tabel Markdown** `| Kolom 1 | Kolom 2 |\\n| --- | --- |\\n| ... | ... |`) yang akan dirender sebagai tabel HTML rapi untuk siswa.",
          "- `format` tetap menentukan bentuk jawaban (misal `kind: 'story'`, `format: 'multiple_choice'`).",
          "",
          "## Pengaturan Lanjutan Ulangan & Fitur PRO",
          "- Gunakan `update_exam_settings` untuk mengubah pengaturan lanjutan tanpa menyentuh soal (aman dipakai meskipun sudah ada peserta): `durationMin`, `className`, `instructions`, `shuffle`, `showScore`, `showWrongQuestions` (murid dapat melihat soal yang salah, jawabannya, jawaban benar, dan penjelasan), `allowRetake`, `maxAttempts` (`0` = tanpa batas, atau `2..99` saat `allowRetake` aktif), dan `bannerUrl` (khusus PRO).",
          "- Gunakan `upload_image` / `list_images` untuk mengelola gambar `/api/img/<uuid>` (banner ulangan, logo sekolah, atau gambar soal).",
          "- Gunakan `get_pro_settings`, `update_pro_branding`, dan `update_pro_ai_config` untuk memeriksa status PRO serta mengatur branding sekolah & konfigurasi AI PRO.",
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

// Count each authenticated local MCP tool invocation once, even when it makes several API requests.
const originalTool = server.tool.bind(server);
server.tool = ((...args: any[]) => {
  const name = String(args[0]);
  const callback = args[args.length - 1];
  if (!["login_google", "complete_login", "logout_google"].includes(name) && typeof callback === "function") {
    args[args.length - 1] = async (...callbackArgs: any[]) => {
      try {
        await authedApi("/api/mcp/usage", { method: "POST", body: {} });
        return await callback(...callbackArgs);
      } catch (error) {
        return errResult(error);
      }
    };
  }
  return (originalTool as (...values: any[]) => unknown)(...args);
}) as typeof server.tool;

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
  "Cek status koneksi, akun Google Ulanganku, dan status akses PRO yang sedang aktif di MCP.",
  {},
  async () => {
    try {
      const { data } = await authedApi<{ user: StoredUser | null }>("/api/me");
      const proRes = data.user
        ? await authedApi<{ active: boolean; expiresOn: string | null; daysLeft: number | null }>("/api/pro/status").catch(() => null)
        : null;
      return okResult({
        connected: Boolean(data.user),
        site: getBaseUrl(),
        user: data.user,
        pro: proRes ? { active: proRes.data.active, expiresOn: proRes.data.expiresOn, daysLeft: proRes.data.daysLeft } : null,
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
  "Buat draf ulangan baru di dashboard akun Google pengguna yang sedang login, lengkap dengan metadata, pengaturan lanjutan, banner (PRO), dan daftar soal awal. Kunci pilihan ganda otomatis diseimbangkan merata antar opsi A/B/C/D kecuali preserveOptionOrder=true.",
  {
    title: z.string().min(1).max(120).describe("Judul ulangan"),
    className: z.string().max(40).default("").describe("Nama kelas / mapel (contoh: 'VII · Prakarya')"),
    durationMin: z.number().int().min(1).max(600).default(45).describe("Durasi pengerjaan dalam menit (1-600)"),
    instructions: z.string().max(2000).default("").describe("Petunjuk pengerjaan ulangan untuk murid"),
    shuffle: z.boolean().default(false).describe("Acak urutan soal untuk tiap murid"),
    showScore: z.boolean().default(true).describe("Tampilkan nilai akhir ke murid setelah mengumpulkan"),
    showWrongQuestions: z.boolean().default(false).describe("Izinkan murid melihat soal yang salah, jawabannya, jawaban benar, dan penjelasan setelah selesai"),
    allowRetake: z.boolean().default(false).describe("Izinkan murid mengulang ulangan"),
    maxAttempts: z.number().int().min(0).max(99).default(0).describe("Batas percobaan (0 = tanpa batas, atau minimal 2 jika allowRetake aktif)"),
    bannerUrl: z.string().nullable().optional().describe("URL gambar banner ulangan (/api/img/<uuid>, khusus akun PRO; null untuk tanpa banner)"),
    preserveOptionOrder: z.boolean().default(false).describe("Set true hanya jika urutan opsi pilihan ganda tidak boleh diseimbangkan otomatis"),
    questions: z
      .array(QuestionInputSchema)
      .max(200)
      .optional()
      .describe("Daftar soal awal (opsional; jika kosong, dibuat 1 soal pilihan ganda kosong sebagai kerangka)"),
  },
  async (args) => {
    try {
      if (args.allowRetake && args.maxAttempts === 1) {
        throw new HttpError(400, "Jika boleh mengulang aktif, maksimal percobaan harus 0 (tanpa batas) atau minimal 2.");
      }
      const prepared =
        args.questions && args.questions.length > 0 ? prepareQuestionsForSanitize(args.questions) : undefined;
      const sanitizedQuestions =
        prepared ? (args.preserveOptionOrder ? prepared : balanceAnswerPositions(prepared, [])) : undefined;
      const { data, user } = await authedApi<{ exam: any }>("/api/exams", {
        method: "POST",
        body: {
          title: args.title.trim().slice(0, 120),
          className: args.className.trim().slice(0, 40),
          durationMin: args.durationMin,
          instructions: args.instructions.trim().slice(0, 2000),
          shuffle: args.shuffle,
          showScore: args.showScore,
          showWrongQuestions: args.showWrongQuestions,
          allowRetake: args.allowRetake,
          maxAttempts: args.maxAttempts,
          ...(args.bannerUrl !== undefined ? { bannerUrl: args.bannerUrl } : {}),
          ...(sanitizedQuestions ? { questions: sanitizedQuestions } : {}),
        },
      });
      return okResult({
        message: "Draf ulangan berhasil dibuat di dashboard Ulanganku.",
        site: getBaseUrl(),
        owner: { email: user.email, name: user.name },
        editorUrl: `${getBaseUrl()}/dashboard/ulangan/${data.exam.id}`,
        answerKeyDistribution: summarizeAnswerDistribution(data.exam.questions ?? []),
        exam: data.exam,
      });
    } catch (error) {
      return errResult(error);
    }
  },
);

server.tool(
  "add_questions",
  "Tambahkan satu atau beberapa soal baru ke ulangan yang sudah ada (ditolak jika sudah ada murid yang mengerjakan). Kunci pilihan ganda diseimbangkan terhadap soal yang sudah ada kecuali preserveOptionOrder=true.",
  {
    examId: z.string().uuid().describe("UUID ulangan tujuan"),
    preserveOptionOrder: z.boolean().default(false).describe("Set true hanya jika urutan opsi pilihan ganda tidak boleh diseimbangkan otomatis"),
    questions: z.array(QuestionInputSchema).min(1).max(200).describe("Daftar soal yang akan ditambahkan"),
  },
  async ({ examId, preserveOptionOrder, questions }) => {
    try {
      const { data: currentData } = await authedApi<{ exam: any }>(`/api/exams/${examId}`);
      const current = currentData.exam;
      if (current.participants > 0) {
        throw new HttpError(409, "Soal terkunci karena sudah ada murid yang mengerjakan.");
      }

      const existing: Question[] =
        current.questions.length === 1 &&
        !String(current.questions[0].text ?? "").trim() &&
        Array.isArray(current.questions[0].options) &&
        current.questions[0].options.every((o: string) => !o.trim())
          ? []
          : current.questions;
      const prepared = prepareQuestionsForSanitize(questions);
      const incoming = preserveOptionOrder ? prepared : balanceAnswerPositions(prepared, existing);

      const merged = sanitizeQuestions([...existing, ...incoming]);
      const { data: updatedData } = await authedApi<{ exam: any }>(`/api/exams/${examId}`, {
        method: "PUT",
        body: { questions: merged },
      });
      return okResult({
        message: `${incoming.length} soal berhasil ditambahkan (total ${updatedData.exam.questions.length} soal).`,
        answerKeyDistribution: summarizeAnswerDistribution(updatedData.exam.questions ?? []),
        exam: updatedData.exam,
      });
    } catch (error) {
      return errResult(error);
    }
  },
);

server.tool(
  "update_exam",
  "Perbarui metadata/pengaturan lanjutan ulangan (judul, kelas, durasi, petunjuk, acak soal, tampilkan nilai, lihat soal yang salah, boleh mengulang, maksimal percobaan, banner PRO) dan/atau ganti daftar soalnya.",
  {
    examId: z.string().uuid().describe("UUID ulangan"),
    title: z.string().min(1).max(120).optional(),
    className: z.string().max(40).optional(),
    durationMin: z.number().int().min(1).max(600).optional(),
    instructions: z.string().max(2000).optional(),
    shuffle: z.boolean().optional(),
    showScore: z.boolean().optional(),
    showWrongQuestions: z.boolean().optional().describe("Izinkan murid melihat soal yang salah, jawabannya, jawaban benar, dan penjelasan setelah selesai"),
    allowRetake: z.boolean().optional(),
    maxAttempts: z.number().int().min(0).max(99).optional(),
    bannerUrl: z.string().nullable().optional().describe("URL gambar banner ulangan (/api/img/<uuid>, khusus PRO; null untuk menghapus banner)"),
    preserveOptionOrder: z.boolean().default(false).describe("Set true hanya jika urutan opsi pilihan ganda baru tidak boleh diseimbangkan otomatis"),
    questions: z.array(QuestionInputSchema).max(200).optional().describe("Jika diisi, mengganti seluruh daftar soal ulangan"),
  },
  async ({ examId, questions, preserveOptionOrder, ...metadata }) => {
    try {
      if (metadata.allowRetake && metadata.maxAttempts === 1) {
        throw new HttpError(400, "Jika boleh mengulang aktif, maksimal percobaan harus 0 (tanpa batas) atau minimal 2.");
      }
      const payload: Record<string, unknown> = { ...metadata };
      if (questions !== undefined) {
        const sanitized = prepareQuestionsForSanitize(questions);
        if (!preserveOptionOrder) {
          const { data: currentData } = await authedApi<{ exam: any }>(`/api/exams/${examId}`);
          const current = currentData.exam;
          const isBlankPlaceholder =
            current.questions.length === 1 &&
            !String(current.questions[0].text ?? "").trim() &&
            Array.isArray(current.questions[0].options) &&
            current.questions[0].options.every((o: string) => !o.trim());
          if (isBlankPlaceholder) {
            payload.questions = balanceAnswerPositions(sanitized, []);
          } else {
            const existingIds = new Set((current.questions as Question[]).map((q) => q.id));
            const untouchedExisting = sanitized.filter((q) => existingIds.has(q.id));
            const newlyAdded = sanitized.filter((q) => !existingIds.has(q.id));
            if (newlyAdded.length > 0 && isSkewedMultipleChoiceBatch(newlyAdded)) {
              const balancedNew = balanceAnswerPositions(newlyAdded, untouchedExisting);
              let newIdx = 0;
              payload.questions = sanitized.map((q) => (existingIds.has(q.id) ? q : balancedNew[newIdx++]));
            } else {
              payload.questions = sanitized;
            }
          }
        } else {
          payload.questions = sanitized;
        }
      }
      const { data } = await authedApi<{ exam: any }>(`/api/exams/${examId}`, {
        method: "PUT",
        body: payload,
      });
      return okResult({
        message: "Ulangan berhasil diperbarui.",
        answerKeyDistribution: summarizeAnswerDistribution(data.exam.questions ?? []),
        exam: data.exam,
      });
    } catch (error) {
      return errResult(error);
    }
  },
);

server.tool(
  "update_exam_settings",
  "Edit pengaturan lanjutan ulangan (judul, kelas, durasi, petunjuk, acak soal, tampilkan nilai, lihat soal yang salah, boleh mengulang, maksimal percobaan, dan banner ulangan khusus PRO) tanpa menyentuh soal. Tetap bisa dijalankan meski sudah ada murid yang mengerjakan.",
  {
    examId: z.string().uuid().describe("UUID ulangan"),
    title: z.string().min(1).max(120).optional(),
    className: z.string().max(40).optional(),
    durationMin: z.number().int().min(1).max(600).optional(),
    instructions: z.string().max(2000).optional(),
    shuffle: z.boolean().optional(),
    showScore: z.boolean().optional(),
    showWrongQuestions: z.boolean().optional().describe("Izinkan murid melihat soal yang salah, jawabannya, jawaban benar, dan penjelasan setelah selesai"),
    allowRetake: z.boolean().optional(),
    maxAttempts: z.number().int().min(0).max(99).optional().describe("0 = tanpa batas, atau 2–99 jika allowRetake aktif"),
    bannerUrl: z.string().nullable().optional().describe("URL gambar banner (/api/img/<uuid>, khusus PRO; null untuk menghapus banner)"),
  },
  async ({ examId, ...settings }) => {
    try {
      if (settings.allowRetake && settings.maxAttempts === 1) {
        throw new HttpError(400, "Jika boleh mengulang aktif, maksimal percobaan harus 0 (tanpa batas) atau minimal 2.");
      }
      const { data } = await authedApi<{ exam: any }>(`/api/exams/${examId}`, {
        method: "PUT",
        body: settings,
      });
      const proRes = await authedApi<{ active: boolean }>("/api/pro/status").catch(() => null);
      return okResult({
        message: "Pengaturan lanjutan ulangan berhasil diperbarui.",
        proActive: Boolean(proRes?.data.active),
        settings: {
          title: data.exam.title,
          className: data.exam.className,
          durationMin: data.exam.durationMin,
          instructions: data.exam.instructions,
          shuffle: data.exam.shuffle,
          showScore: data.exam.showScore,
          showWrongQuestions: data.exam.showWrongQuestions,
          allowRetake: data.exam.allowRetake,
          maxAttempts: data.exam.maxAttempts,
          bannerUrl: data.exam.bannerUrl,
        },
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
    query: z.string().max(100).optional().describe("Kata kunci pencarian nama/deskripsi/mapel/kreator"),
    curriculum: z.string().max(80).optional().describe("Filter kurikulum (Kurikulum Merdeka)"),
    level: z.string().max(60).optional().describe("Filter jenjang pendidikan (SD / MI, SMP / MTs, SMA / MA, SMK / MAK)"),
    subject: z.string().max(60).optional().describe("Filter mata pelajaran"),
    grade: z.string().max(80).optional().describe("Filter kelas/stage"),
  },
  async ({ query, curriculum, level, subject, grade }) => {
    try {
      const params = new URLSearchParams();
      if (query) params.set("q", query);
      if (curriculum) params.set("curriculum", curriculum);
      if (level) params.set("level", level);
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

server.tool(
  "list_images",
  "Lihat daftar gambar yang pernah diunggah milik akun ini (/api/img/<uuid>) untuk dipakai pada banner ulangan, logo sekolah, atau gambar soal.",
  {
    limit: z.number().int().min(1).max(100).default(30).describe("Jumlah maksimal gambar yang dikembalikan"),
  },
  async ({ limit }) => {
    try {
      const { data } = await authedApi<{ images: any[] }>(`/api/images?limit=${limit}`);
      return okResult(data);
    } catch (error) {
      return errResult(error);
    }
  },
);

server.tool(
  "upload_image",
  "Unggah gambar baru (JPG, PNG, atau WebP maksimal 1,5 MB) agar mendapat URL /api/img/<uuid> untuk banner ulangan, logo sekolah, atau gambar soal.",
  {
    dataUrl: z.string().optional().describe("Data URL gambar (data:image/jpeg|png|webp;base64,...)"),
    base64: z.string().optional().describe("Base64 mentah gambar (jika tidak mengirim dataUrl)"),
    mimeType: z.enum(["image/jpeg", "image/png", "image/webp"]).optional().describe("MIME type jika mengirim field base64"),
    filename: z.string().max(80).optional().describe("Nama file opsional"),
  },
  async ({ dataUrl, base64, mimeType, filename }) => {
    try {
      let resolvedDataUrl = (dataUrl ?? "").trim();
      if (!resolvedDataUrl && base64?.trim()) {
        if (!mimeType) {
          throw new HttpError(400, "mimeType wajib diisi (image/jpeg, image/png, atau image/webp) saat mengirim base64.");
        }
        resolvedDataUrl = `data:${mimeType};base64,${base64.trim().replace(/\s+/g, "")}`;
      }
      if (!resolvedDataUrl) {
        throw new HttpError(400, "Kirim dataUrl atau pasangan base64 + mimeType.");
      }
      const { data } = await authedApi<{ url: string }>("/api/images", {
        method: "POST",
        body: { dataUrl: resolvedDataUrl, ...(filename ? { filename } : {}) },
      });
      return okResult({
        message: "Gambar berhasil diunggah.",
        url: data.url,
      });
    } catch (error) {
      return errResult(error);
    }
  },
);

server.tool(
  "get_pro_settings",
  "Lihat status akses PRO akun, branding halaman ulangan (nama sekolah, warna aksen, logo), dan konfigurasi AI kustom.",
  {},
  async () => {
    try {
      const [statusRes, brandingRes, aiRes] = await Promise.all([
        authedApi<{ active: boolean; expiresOn: string | null; daysLeft: number | null }>("/api/pro/status"),
        authedApi<{ active: boolean; branding: any }>("/api/pro/branding"),
        authedApi<{ active: boolean; config: any }>("/api/pro/ai-config"),
      ]);
      return okResult({
        pro: {
          active: statusRes.data.active,
          expiresOn: statusRes.data.expiresOn,
          daysLeft: statusRes.data.daysLeft,
        },
        branding: brandingRes.data.branding,
        aiConfig: aiRes.data.config,
      });
    } catch (error) {
      return errResult(error);
    }
  },
);

server.tool(
  "update_pro_branding",
  "Ubah branding PRO halaman ulangan murid (nama sekolah, warna aksen hex, logo sekolah /api/img/<uuid>). Khusus akun PRO.",
  {
    schoolName: z.string().max(60).optional().describe("Nama sekolah yang tampil di header halaman ulangan"),
    accent: z.string().nullable().optional().describe("Warna aksen hex (#RRGGBB, kontras minimal 3:1 terhadap putih) atau null untuk reset"),
    logoUrl: z.string().nullable().optional().describe("URL logo (/api/img/<uuid>, mendukung PNG/WebP transparan tanpa latar belakang) atau null untuk menghapus"),
  },
  async ({ schoolName, accent, logoUrl }) => {
    try {
      const { data: currentRes } = await authedApi<{ active: boolean; branding: { schoolName: string; accent: string | null; logoUrl: string | null } }>("/api/pro/branding");
      const merged = {
        schoolName: schoolName !== undefined ? schoolName : currentRes.branding.schoolName,
        accent: accent !== undefined ? accent : currentRes.branding.accent,
        logoUrl: logoUrl !== undefined ? logoUrl : currentRes.branding.logoUrl,
      };
      const { data } = await authedApi<{ active: boolean; branding: any }>("/api/pro/branding", {
        method: "PUT",
        body: merged,
      });
      return okResult({
        message: "Branding PRO berhasil diperbarui.",
        ...data,
      });
    } catch (error) {
      return errResult(error);
    }
  },
);

server.tool(
  "update_pro_ai_config",
  "Ubah konfigurasi asisten AI PRO (aktifkan topik bebas dan atur customPrompt bergaya Markdown/README.md). Khusus akun PRO.",
  {
    enabled: z.boolean().optional().describe("Aktifkan topik percakapan kustom"),
    customPrompt: z.string().max(6000).optional().describe("Instruksi & topik AI kustom (Markdown, maksimal 6000 karakter)"),
  },
  async ({ enabled, customPrompt }) => {
    try {
      const { data: currentRes } = await authedApi<{ active: boolean; config: { enabled: boolean; customPrompt: string } }>("/api/pro/ai-config");
      const merged = {
        enabled: enabled !== undefined ? enabled : currentRes.config.enabled,
        customPrompt: customPrompt !== undefined ? customPrompt : currentRes.config.customPrompt,
      };
      const { data } = await authedApi<{ active: boolean; config: any }>("/api/pro/ai-config", {
        method: "PUT",
        body: merged,
      });
      return okResult({
        message: "Konfigurasi AI PRO berhasil diperbarui.",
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
