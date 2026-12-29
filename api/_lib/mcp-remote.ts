import { consumeFreeMcpCall } from "./ai-db.js";
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createHash, randomBytes } from "node:crypto";
import { q, qAuth } from "./db.js";
import {
  FORMATS,
  KINDS,
  SUMMARY_SQL,
  balanceAnswerPositions,
  isSkewedMultipleChoiceBatch,
  publishProblem,
  sanitizeQuestions,
  summarizeAnswerDistribution,
  toExam,
  toSummary,
  validateSlug,
  type Question,
} from "./exams.js";
import { buildAuthUrl } from "./google.js";
import { getIp, HttpError, json, safeEqual } from "./http.js";
import { listUserImages, saveUploadedImage } from "./images.js";
import {
  assertOwnImageUrl,
  getBranding,
  getProAiConfig,
  getProSummary,
  isProUser,
  saveBranding,
  saveProAiConfig,
} from "./pro.js";
import { checkDistributedRateLimit } from "./rate-limit.js";
import { STATE_COOKIE, extractMcpBearerToken, serializeSessionStateCookie, type SessionUser } from "./session.js";
import { listTemplates, useTemplate } from "./templates.js";

export type RemoteCtx = {
  req: VercelRequest;
  res: VercelResponse;
  url: URL;
  segs: string[];
  method: string;
  body: Record<string, any>;
  secure: boolean;
  origin: string;
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

const SUPPORTED_PROTOCOLS = new Set(["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"]);
const DEFAULT_PROTOCOL = "2025-06-18";

export function applyMcpCors(res: VercelResponse) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Authorization, Content-Type, Accept, MCP-Protocol-Version, Mcp-Session-Id",
  );
  res.setHeader("Access-Control-Expose-Headers", "WWW-Authenticate, MCP-Protocol-Version, Mcp-Session-Id");
}

function parseRequestBody(req: VercelRequest, fallback: Record<string, any>): any {
  let raw: unknown = req.body;
  if (Buffer.isBuffer(raw)) raw = raw.toString("utf8");
  if (raw && typeof raw === "object") return raw;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return {};
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      try {
        return JSON.parse(trimmed);
      } catch {
        return {};
      }
    }
    const params = new URLSearchParams(trimmed);
    const obj: Record<string, string> = {};
    for (const [k, v] of params.entries()) obj[k] = v;
    return obj;
  }
  return fallback;
}

function isAllowedRedirectUri(raw: unknown): raw is string {
  if (typeof raw !== "string" || raw.length > 500) return false;
  try {
    const u = new URL(raw);
    if (u.hash) return false;
    if (u.protocol === "https:") return true;
    if (u.protocol === "http:" && (u.hostname === "localhost" || u.hostname === "127.0.0.1")) return true;
    return false;
  } catch {
    return false;
  }
}

export async function handleWellKnown(ctx: RemoteCtx) {
  applyMcpCors(ctx.res);
  if (ctx.method === "OPTIONS") return ctx.res.status(204).end();
  if (ctx.method !== "GET") throw new HttpError(405, "Metode tidak diizinkan.");

  const sub = ctx.segs[1] ?? "";
  if (sub === "oauth-protected-resource") {
    return json(ctx.res, 200, {
      resource: `${ctx.origin}/api/mcp`,
      authorization_servers: [ctx.origin],
      bearer_methods_supported: ["header"],
      scopes_supported: ["mcp:tools"],
      resource_name: "Ulanganku MCP",
    });
  }

  if (sub === "oauth-authorization-server" || sub === "openid-configuration") {
    return json(ctx.res, 200, {
      issuer: ctx.origin,
      authorization_endpoint: `${ctx.origin}/api/mcp/oauth/authorize`,
      token_endpoint: `${ctx.origin}/api/mcp/oauth/token`,
      registration_endpoint: `${ctx.origin}/api/mcp/oauth/register`,
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code"],
      token_endpoint_auth_methods_supported: ["none", "client_secret_post"],
      code_challenge_methods_supported: ["S256"],
      scopes_supported: ["mcp:tools"],
    });
  }

  throw new HttpError(404, "Metadata tidak ditemukan.");
}

function oauthErrorPage(title: string, message: string, status = 400) {
  const esc = (v: string) => v.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);
  return {
    status,
    html: `<!doctype html><html lang="id"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${esc(title)} - Ulanganku</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f6f8fb;font-family:system-ui,sans-serif;color:#0f1b2d}
main{width:min(420px,90vw);padding:28px;border:1px solid #e2e7ee;border-radius:12px;background:#fff;text-align:center}
h1{font-size:20px;margin:0 0 10px}p{color:#5c6b80;font-size:14px;line-height:1.6;margin:0}</style></head>
<body><main><h1>${esc(title)}</h1><p>${esc(message)}</p></main></body></html>`,
  };
}

export async function handleMcpOAuth(ctx: RemoteCtx) {
  applyMcpCors(ctx.res);
  if (ctx.method === "OPTIONS") return ctx.res.status(204).end();

  const action = ctx.segs[2];

  if (action === "register" && ctx.method === "POST") {
    const body = parseRequestBody(ctx.req, ctx.body);
    const rawUris = body?.redirect_uris;
    if (!Array.isArray(rawUris) || rawUris.length < 1 || rawUris.length > 10 || !rawUris.every(isAllowedRedirectUri)) {
      return json(ctx.res, 400, { error: "invalid_redirect_uri", error_description: "redirect_uris harus berisi 1–10 URL HTTPS/localhost yang valid." });
    }
    const clientName = typeof body?.client_name === "string" ? body.client_name.trim().slice(0, 80) || "MCP Client" : "MCP Client";
    const clientId = `ul_client_${randomBytes(16).toString("hex")}`;
    await qAuth(
      "INSERT INTO mcp_oauth_clients (client_id, client_name, redirect_uris) VALUES ($1, $2, $3::jsonb)",
      [clientId, clientName, JSON.stringify(rawUris)],
    );
    return json(ctx.res, 201, {
      client_id: clientId,
      client_name: clientName,
      redirect_uris: rawUris,
      grant_types: ["authorization_code"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    });
  }

  if (action === "authorize" && ctx.method === "GET") {
    const sp = ctx.url.searchParams;
    const responseType = sp.get("response_type") ?? "";
    const clientId = sp.get("client_id") ?? "";
    const redirectUri = sp.get("redirect_uri") ?? "";
    const codeChallenge = sp.get("code_challenge") ?? "";
    const codeChallengeMethod = sp.get("code_challenge_method") ?? "";
    const oauthState = (sp.get("state") ?? "").slice(0, 500);
    const scope = (sp.get("scope") ?? "mcp:tools").trim().slice(0, 120) || "mcp:tools";

    if (responseType !== "code") {
      const page = oauthErrorPage("Permintaan tidak valid", "response_type harus bernilai code.");
      ctx.res.setHeader("Content-Type", "text/html; charset=utf-8");
      ctx.res.setHeader("Cache-Control", "no-store");
      ctx.res.setHeader("X-Content-Type-Options", "nosniff");
      ctx.res.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'");
      return ctx.res.status(page.status).send(page.html);
    }
    if (!/^[A-Za-z0-9_-]{43,128}$/.test(codeChallenge) || codeChallengeMethod !== "S256") {
      const page = oauthErrorPage("PKCE wajib (S256)", "Client MCP harus mengirim code_challenge dan code_challenge_method=S256.");
      ctx.res.setHeader("Content-Type", "text/html; charset=utf-8");
      ctx.res.setHeader("Cache-Control", "no-store");
      ctx.res.setHeader("X-Content-Type-Options", "nosniff");
      ctx.res.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'");
      return ctx.res.status(page.status).send(page.html);
    }

    const clients = await qAuth("SELECT client_id, redirect_uris FROM mcp_oauth_clients WHERE client_id = $1 LIMIT 1", [clientId]);
    const client = clients[0];
    const allowedUris: string[] = Array.isArray(client?.redirect_uris) ? client.redirect_uris : [];
    if (!client || !allowedUris.includes(redirectUri)) {
      const page = oauthErrorPage("Client atau Redirect URI tidak valid", "Client OAuth MCP tidak terdaftar atau redirect_uri tidak cocok.");
      ctx.res.setHeader("Content-Type", "text/html; charset=utf-8");
      ctx.res.setHeader("Cache-Control", "no-store");
      ctx.res.setHeader("X-Content-Type-Options", "nosniff");
      ctx.res.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'");
      return ctx.res.status(page.status).send(page.html);
    }

    await qAuth("DELETE FROM mcp_oauth_codes WHERE expires_at < now()");
    const reqId = randomBytes(16).toString("hex");
    await qAuth(
      `INSERT INTO mcp_oauth_codes (req_id, client_id, redirect_uri, code_challenge, oauth_state, scope, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, now() + interval '10 minutes')`,
      [reqId, clientId, redirectUri, codeChallenge, oauthState, scope],
    );

    const state = randomBytes(24).toString("hex");
    ctx.res.setHeader("Set-Cookie", serializeSessionStateCookie(state, "/dashboard", `mcpoauth:${reqId}`, ctx.secure));
    return ctx.res.redirect(302, buildAuthUrl(`${ctx.origin}/api/auth/google/callback`, state));
  }

  if (action === "token" && ctx.method === "POST") {
    const body = parseRequestBody(ctx.req, ctx.body);
    const grantType = String(body?.grant_type ?? "");
    const code = String(body?.code ?? "");
    const redirectUri = String(body?.redirect_uri ?? "");
    const codeVerifier = String(body?.code_verifier ?? "");
    let clientId = typeof body?.client_id === "string" ? body.client_id.trim() : "";

    if (!clientId) {
      const authHeader = String(ctx.req.headers.authorization ?? "");
      const basicMatch = /^Basic\s+([A-Za-z0-9+/=]+)$/i.exec(authHeader.trim());
      if (basicMatch) {
        try {
          const decoded = Buffer.from(basicMatch[1], "base64").toString("utf8");
          const colon = decoded.indexOf(":");
          clientId = decodeURIComponent(colon >= 0 ? decoded.slice(0, colon) : decoded).trim();
        } catch {
          // Abaikan header Basic rusak
        }
      }
    }

    if (grantType !== "authorization_code") {
      return json(ctx.res, 400, { error: "unsupported_grant_type", error_description: "Hanya authorization_code yang didukung." });
    }
    if (!/^[0-9a-f]{48}$/.test(code) || !clientId || !redirectUri || !/^[A-Za-z0-9._~-]{43,128}$/.test(codeVerifier)) {
      return json(ctx.res, 400, { error: "invalid_request", error_description: "Parameter penukaran token tidak valid." });
    }

    const rows = await qAuth(
      `UPDATE mcp_oauth_codes
       SET status = 'consumed'
       WHERE code_hash = $1 AND status = 'issued' AND expires_at > now()
       RETURNING client_id, redirect_uri, code_challenge, scope, user_id`,
      [sha256(code)],
    );
    const row = rows[0];
    if (!row || !row.user_id) {
      return json(ctx.res, 400, { error: "invalid_grant", error_description: "Kode otorisasi kedaluwarsa atau sudah dipakai." });
    }
    if (String(row.client_id) !== clientId || String(row.redirect_uri) !== redirectUri) {
      return json(ctx.res, 400, { error: "invalid_grant", error_description: "client_id atau redirect_uri tidak cocok." });
    }

    const computedChallenge = createHash("sha256").update(codeVerifier).digest("base64url");
    if (!safeEqual(computedChallenge, String(row.code_challenge))) {
      return json(ctx.res, 400, { error: "invalid_grant", error_description: "Verifikasi PKCE gagal." });
    }

    const clientRows = await qAuth("SELECT client_name FROM mcp_oauth_clients WHERE client_id = $1 LIMIT 1", [clientId]);
    const label = String(clientRows[0]?.client_name || "Remote AI Agent (MCP)").slice(0, 80);

    const rawToken = `ul_mcp_${randomBytes(32).toString("hex")}`;
    await qAuth("INSERT INTO mcp_tokens (token_hash, user_id, label) VALUES ($1, $2, $3)", [
      sha256(rawToken),
      row.user_id,
      label,
    ]);

    return json(ctx.res, 200, {
      access_token: rawToken,
      token_type: "Bearer",
      expires_in: 60 * 60 * 24 * 90,
      scope: String(row.scope || "mcp:tools"),
    });
  }

  throw new HttpError(404, "Endpoint OAuth MCP tidak ditemukan.");
}

export async function completeMcpOAuthCallback(userId: string, mcpOAuthReqId: string): Promise<string | null> {
  if (!/^[0-9a-f]{32}$/.test(mcpOAuthReqId)) return null;
  const authCode = randomBytes(24).toString("hex");
  const rows = await qAuth(
    `UPDATE mcp_oauth_codes
     SET status = 'issued', user_id = $1, code_hash = $2, expires_at = now() + interval '5 minutes'
     WHERE req_id = $3 AND status = 'pending' AND expires_at > now()
     RETURNING redirect_uri, oauth_state`,
    [userId, sha256(authCode), mcpOAuthReqId],
  );
  if (!rows[0]) return null;
  const target = new URL(String(rows[0].redirect_uri));
  target.searchParams.set("code", authCode);
  if (rows[0].oauth_state) target.searchParams.set("state", String(rows[0].oauth_state));
  return target.toString();
}

export async function authenticateMcpBearer(req: VercelRequest): Promise<SessionUser | null> {
  const mcpToken = extractMcpBearerToken(req);
  if (!mcpToken) return null;
  const rows = await qAuth(
    `SELECT u.id, u.email, u.name, u.picture, t.id AS token_id
     FROM mcp_tokens t
     JOIN users u ON u.id = t.user_id
     WHERE t.token_hash = $1 AND t.revoked_at IS NULL AND t.expires_at > now()
     LIMIT 1`,
    [sha256(mcpToken)],
  );
  if (!rows[0]) return null;
  qAuth("UPDATE mcp_tokens SET last_used_at = now() WHERE id = $1", [rows[0].token_id]).catch(() => {});
  return {
    id: String(rows[0].id),
    email: String(rows[0].email ?? ""),
    name: String(rows[0].name ?? ""),
    picture: rows[0].picture ? String(rows[0].picture) : null,
  };
}

/* ------------------------- Remote MCP Tool Definitions ------------------------- */

const QUESTION_ITEM_SCHEMA = {
  type: "object",
  properties: {
    id: { type: "string", minLength: 1, maxLength: 40, description: "ID soal opsional" },
    kind: { type: "string", enum: KINDS, description: "Sama dengan format, atau 'story' untuk soal cerita/tabel" },
    format: { type: "string", enum: FORMATS, description: "Format jawaban soal" },
    text: { type: "string", minLength: 1, maxLength: 3000, description: "Teks pertanyaan" },
    story: { type: "string", maxLength: 6000, description: "Teks bacaan/cerita (Markdown & tabel)" },
    image: { type: "string", description: "URL gambar internal (/api/img/<uuid>), kosongkan untuk tanpa gambar" },
    options: { type: "array", items: { type: "string", maxLength: 500 }, description: "2-8 opsi (multiple_choice/multiple_select)" },
    correctIndex: {
      type: "integer",
      minimum: 0,
      description: "Indeks kunci (0..N-1) untuk multiple_choice/true_false; sebarkan merata antar A/B/C/D",
    },
    correctIndices: { type: "array", items: { type: "integer", minimum: 0 }, description: "Indeks kunci benar (multiple_select)" },
    acceptedAnswers: { type: "array", items: { type: "string", maxLength: 200 }, description: "1-10 jawaban benar (short_answer/fill_blank/numeric)" },
    matchPairs: {
      type: "array",
      items: {
        type: "object",
        properties: {
          left: { type: "string", minLength: 1, maxLength: 300 },
          right: { type: "string", minLength: 1, maxLength: 300 },
        },
        required: ["left", "right"],
      },
      description: "2-10 pasangan (matching)",
    },
    orderItems: { type: "array", items: { type: "string", minLength: 1, maxLength: 300 }, description: "2-10 item urutan (ordering)" },
    correctOrder: { type: "array", items: { type: "integer", minimum: 0 }, description: "Permutasi indeks benar 0..N-1 (ordering)" },
    explanation: {
      type: "string",
      maxLength: 2000,
      description: "Pembahasan konseptual tanpa menyebut huruf opsi A/B/C/D",
    },
    rubric: { type: "string", maxLength: 2000, description: "Rubrik penilaian (essay)" },
    points: { type: "integer", minimum: 1, maximum: 100, default: 1, description: "Bobot nilai (1-100)" },
  },
  required: ["format", "text"],
};

const READ_ONLY_ANNOTATIONS = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const WRITE_CREATE_ANNOTATIONS = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
const WRITE_UPDATE_ANNOTATIONS = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const DESTRUCTIVE_ANNOTATIONS = { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false };

export const REMOTE_TOOLS = [
  {
    name: "whoami",
    description: "Cek akun Google Ulanganku yang terhubung dan status PRO.",
    annotations: READ_ONLY_ANNOTATIONS,
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "list_exams",
    description: "Daftar ulangan milik akun (status, jumlah soal, peserta).",
    annotations: READ_ONLY_ANNOTATIONS,
    inputSchema: {
      type: "object",
      properties: {
        status: { type: "string", enum: ["all", "draft", "published", "closed"], default: "all" },
        limit: { type: "integer", minimum: 1, maximum: 100, default: 30 },
      },
    },
  },
  {
    name: "get_exam",
    description: "Ambil detail lengkap ulangan beserta seluruh daftar soalnya.",
    annotations: READ_ONLY_ANNOTATIONS,
    inputSchema: {
      type: "object",
      properties: { examId: { type: "string", format: "uuid" } },
      required: ["examId"],
    },
  },
  {
    name: "create_exam",
    description:
      "Buat draf ulangan baru dengan pengaturan dan soal awal (maks 15 soal disarankan di panggilan awal, tambah sisanya via add_questions). Kunci A/B/C/D otomatis seimbang kecuali preserveOptionOrder=true.",
    annotations: WRITE_CREATE_ANNOTATIONS,
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string", minLength: 1, maxLength: 120 },
        className: { type: "string", maxLength: 40, default: "" },
        durationMin: { type: "integer", minimum: 1, maximum: 600, default: 45 },
        instructions: { type: "string", maxLength: 2000, default: "" },
        shuffle: { type: "boolean", default: false },
        showScore: { type: "boolean", default: true },
        showWrongQuestions: { type: "boolean", default: false, description: "Tampilkan pembahasan soal salah setelah selesai" },
        allowRetake: { type: "boolean", default: false },
        maxAttempts: { type: "integer", minimum: 0, maximum: 99, default: 0, description: "0 = tanpa batas, atau 2-99 jika allowRetake aktif" },
        bannerUrl: { type: "string", description: "URL banner /api/img/<uuid> (khusus PRO; gunakan list_images untuk cek gambar yang sudah ada)" },
        preserveOptionOrder: { type: "boolean", default: false, description: "True untuk menonaktifkan penyeimbangan opsi otomatis" },
        questions: { type: "array", maxItems: 200, items: QUESTION_ITEM_SCHEMA },
      },
      required: ["title"],
    },
  },
  {
    name: "add_questions",
    description: "Tambahkan batch soal ke ulangan yang belum dikerjakan murid. Disarankan 10-15 soal per panggilan untuk menghindari timeout.",
    annotations: WRITE_CREATE_ANNOTATIONS,
    inputSchema: {
      type: "object",
      properties: {
        examId: { type: "string", format: "uuid" },
        preserveOptionOrder: { type: "boolean", default: false },
        questions: { type: "array", minItems: 1, maxItems: 200, items: QUESTION_ITEM_SCHEMA },
      },
      required: ["examId", "questions"],
    },
  },
  {
    name: "update_exam",
    description: "Perbarui metadata, pengaturan, dan/atau daftar soal ulangan.",
    annotations: WRITE_UPDATE_ANNOTATIONS,
    inputSchema: {
      type: "object",
      properties: {
        examId: { type: "string", format: "uuid" },
        title: { type: "string", minLength: 1, maxLength: 120 },
        className: { type: "string", maxLength: 40 },
        durationMin: { type: "integer", minimum: 1, maximum: 600 },
        instructions: { type: "string", maxLength: 2000 },
        shuffle: { type: "boolean" },
        showScore: { type: "boolean" },
        showWrongQuestions: { type: "boolean" },
        allowRetake: { type: "boolean" },
        maxAttempts: { type: "integer", minimum: 0, maximum: 99 },
        bannerUrl: { type: "string", description: "URL banner /api/img/<uuid> (khusus PRO), kirim \"\" untuk menghapus" },
        preserveOptionOrder: { type: "boolean", default: false },
        questions: { type: "array", maxItems: 200, items: QUESTION_ITEM_SCHEMA },
      },
      required: ["examId"],
    },
  },
  {
    name: "update_exam_settings",
    description: "Ubah pengaturan ulangan dan banner PRO tanpa menyentuh soal (aman meski sudah ada peserta).",
    annotations: WRITE_UPDATE_ANNOTATIONS,
    inputSchema: {
      type: "object",
      properties: {
        examId: { type: "string", format: "uuid" },
        title: { type: "string", minLength: 1, maxLength: 120 },
        className: { type: "string", maxLength: 40 },
        durationMin: { type: "integer", minimum: 1, maximum: 600 },
        instructions: { type: "string", maxLength: 2000 },
        shuffle: { type: "boolean" },
        showScore: { type: "boolean" },
        showWrongQuestions: { type: "boolean" },
        allowRetake: { type: "boolean" },
        maxAttempts: { type: "integer", minimum: 0, maximum: 99, description: "0 = tanpa batas, atau 2-99 jika allowRetake aktif" },
        bannerUrl: { type: "string", description: "URL banner /api/img/<uuid> (khusus PRO), kirim \"\" untuk menghapus" },
      },
      required: ["examId"],
    },
  },
  {
    name: "delete_question",
    description: "Hapus satu soal dari ulangan berdasarkan questionId (ditolak jika sudah ada peserta).",
    annotations: DESTRUCTIVE_ANNOTATIONS,
    inputSchema: {
      type: "object",
      properties: {
        examId: { type: "string", format: "uuid" },
        questionId: { type: "string", minLength: 1, maxLength: 40 },
      },
      required: ["examId", "questionId"],
    },
  },
  {
    name: "publish_exam",
    description: "Validasi soal lalu terbitkan ulangan dengan slug URL publik.",
    annotations: WRITE_UPDATE_ANNOTATIONS,
    inputSchema: {
      type: "object",
      properties: {
        examId: { type: "string", format: "uuid" },
        slug: { type: "string", minLength: 3, maxLength: 60 },
      },
      required: ["examId"],
    },
  },
  {
    name: "close_exam",
    description: "Tutup ulangan yang sedang dipublikasikan agar murid baru tidak bisa mulai.",
    annotations: DESTRUCTIVE_ANNOTATIONS,
    inputSchema: {
      type: "object",
      properties: { examId: { type: "string", format: "uuid" } },
      required: ["examId"],
    },
  },
  {
    name: "list_templates",
    description: "Cari template ulangan bawaan (publik) atau template pribadi.",
    annotations: READ_ONLY_ANNOTATIONS,
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", maxLength: 100 },
        curriculum: { type: "string", maxLength: 80 },
        level: { type: "string", maxLength: 60 },
        subject: { type: "string", maxLength: 60 },
        grade: { type: "string", maxLength: 80 },
      },
    },
  },
  {
    name: "create_exam_from_template",
    description: "Buat draf ulangan baru secara instan dari sebuah template.",
    annotations: WRITE_CREATE_ANNOTATIONS,
    inputSchema: {
      type: "object",
      properties: { templateId: { type: "string", format: "uuid" } },
      required: ["templateId"],
    },
  },
  {
    name: "list_images",
    description: "Lihat daftar gambar yang sudah diunggah (/api/img/<uuid>) untuk banner, logo, atau soal.",
    annotations: READ_ONLY_ANNOTATIONS,
    inputSchema: {
      type: "object",
      properties: {
        limit: { type: "integer", minimum: 1, maximum: 100, default: 30 },
      },
    },
  },
  {
    name: "upload_image",
    description: "Unggah gambar baru (JPG/PNG/WebP maks 1,5 MB) untuk mendapat URL /api/img/<uuid>. Cek list_images dulu bila gambar sudah pernah diunggah.",
    annotations: WRITE_CREATE_ANNOTATIONS,
    inputSchema: {
      type: "object",
      properties: {
        dataUrl: { type: "string", description: "Data URL gambar (data:image/jpeg|png|webp;base64,...)" },
        base64: { type: "string", description: "Base64 mentah gambar (jika tidak mengirim dataUrl)" },
        mimeType: { type: "string", enum: ["image/jpeg", "image/png", "image/webp"], description: "MIME type jika mengirim base64" },
        filename: { type: "string", maxLength: 80 },
      },
    },
  },
  {
    name: "get_pro_settings",
    description: "Lihat status PRO, branding sekolah, dan konfigurasi AI kustom.",
    annotations: READ_ONLY_ANNOTATIONS,
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "update_pro_branding",
    description: "Ubah branding PRO halaman ulangan murid (nama sekolah, warna aksen #RRGGBB, logo /api/img/<uuid>).",
    annotations: WRITE_UPDATE_ANNOTATIONS,
    inputSchema: {
      type: "object",
      properties: {
        schoolName: { type: "string", maxLength: 60 },
        accent: { type: "string", description: "Warna hex #RRGGBB atau \"\" untuk reset" },
        logoUrl: { type: "string", description: "URL logo /api/img/<uuid> atau \"\" untuk menghapus" },
      },
    },
  },
  {
    name: "update_pro_ai_config",
    description: "Ubah konfigurasi asisten AI PRO (topik kustom dan customPrompt Markdown).",
    annotations: WRITE_UPDATE_ANNOTATIONS,
    inputSchema: {
      type: "object",
      properties: {
        enabled: { type: "boolean" },
        customPrompt: { type: "string", maxLength: 6000 },
      },
    },
  },
];

const QUESTION_SCHEMA_DOC = [
  "# Skema Soal & Pengaturan Ulanganku",
  "",
  "## Format Soal (9 Tipe Jawaban)",
  "- `multiple_choice`: `options` (2-8 string), `correctIndex` (integer 0..N-1). **Penting:** sebarkan `correctIndex` secara merata ke seluruh opsi (0/A, 1/B, 2/C, 3/D), JANGAN menumpuk jawaban pada indeks 0 (A). Server juga menyeimbangkan posisi kunci jawaban secara otomatis kecuali `preserveOptionOrder: true`.",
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
].join("\n");

function prepareQuestionsForSanitize(rawItems: unknown): Question[] {
  if (!Array.isArray(rawItems)) throw new HttpError(400, "Format soal tidak valid.");
  const prepared = rawItems.map((raw) => {
    const item = (raw && typeof raw === "object" ? raw : {}) as Record<string, any>;
    const story = typeof item.story === "string" ? item.story.trim() : "";
    const format = typeof item.format === "string" ? item.format : "multiple_choice";
    const kind = typeof item.kind === "string" && item.kind ? item.kind : (story ? "story" : format);
    return {
      ...item,
      id: typeof item.id === "string" && item.id.trim() ? item.id.trim() : randomBytes(6).toString("hex"),
      kind,
      format,
      story,
      image: item.image ?? null,
      options: Array.isArray(item.options) ? item.options : [],
      correctIndex: item.correctIndex ?? 0,
      correctIndices: Array.isArray(item.correctIndices) ? item.correctIndices : [],
      acceptedAnswers: Array.isArray(item.acceptedAnswers) ? item.acceptedAnswers : [],
      matchPairs: Array.isArray(item.matchPairs) ? item.matchPairs : [],
      orderItems: Array.isArray(item.orderItems) ? item.orderItems : [],
      correctOrder: Array.isArray(item.correctOrder) ? item.correctOrder : [],
      explanation: typeof item.explanation === "string" ? item.explanation : "",
      rubric: typeof item.rubric === "string" ? item.rubric : "",
      points: item.points ?? 1,
    };
  });
  return sanitizeQuestions(prepared);
}

async function loadOwnedExam(examId: string, userId: string) {
  if (!UUID_RE.test(examId)) throw new HttpError(404, "Ulangan tidak ditemukan.");
  const rows = await q(
    `SELECT e.*, (SELECT count(DISTINCT s.device_id)::int FROM submissions s WHERE s.exam_id = e.id) AS participants_n
     FROM exams e WHERE e.id = $1 AND e.owner_id = $2`,
    [examId, userId],
  );
  if (!rows[0]) throw new HttpError(404, "Ulangan tidak ditemukan.");
  return { ...toExam(rows[0]), participants: Number(rows[0].participants_n) };
}

async function assertOwnImages(questions: Question[], userId: string) {
  const ids = [
    ...new Set(
      questions
        .map((question) => question.image?.replace("/api/img/", "").toLowerCase())
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  if (ids.length === 0) return;
  const placeholders = ids.map((_, i) => `$${i + 2}`).join(", ");
  const rows = await q(`SELECT id FROM images WHERE owner_id = $1 AND id::text IN (${placeholders})`, [userId, ...ids]);
  if (rows.length !== ids.length) throw new HttpError(400, "Ada gambar soal yang tidak ditemukan. Unggah ulang gambarnya.");
}

function compactExamResponse(exam: ReturnType<typeof toExam> & { participants: number }, origin: string) {
  return {
    id: exam.id,
    title: exam.title,
    className: exam.className,
    durationMin: exam.durationMin,
    instructions: exam.instructions,
    status: exam.status,
    slug: exam.slug,
    url: exam.slug ? `${origin}/${exam.slug}` : null,
    editorUrl: `${origin}/dashboard/ulangan/${exam.id}`,
    shuffle: exam.shuffle,
    showScore: exam.showScore,
    showWrongQuestions: exam.showWrongQuestions,
    allowRetake: exam.allowRetake,
    maxAttempts: exam.maxAttempts,
    bannerUrl: exam.bannerUrl,
    questionCount: exam.questions.length,
    questionIds: exam.questions.map((item) => item.id),
    participants: exam.participants,
    updatedAt: exam.updatedAt,
    publishedAt: exam.publishedAt,
  };
}

function optInt(value: unknown, fallback: number): number {
  if (value === undefined || value === null || value === "") return fallback;
  return Number(value);
}

function optBool(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

async function callRemoteTool(name: string, args: Record<string, any>, user: SessionUser, origin: string) {
  if (name === "whoami") {
    return { connected: true, site: origin, user, pro: await getProSummary(user) };
  }

  if (name === "list_exams") {
    const status = typeof args.status === "string" ? args.status : "all";
    const parsedLimit = optInt(args.limit, 30);
    const limit = Number.isInteger(parsedLimit) ? Math.min(100, Math.max(1, parsedLimit)) : 30;
    const rows =
      status === "all" || !["draft", "published", "closed"].includes(status)
        ? await q(`${SUMMARY_SQL} WHERE e.owner_id = $1 ORDER BY e.updated_at DESC LIMIT $2`, [user.id, limit])
        : await q(`${SUMMARY_SQL} WHERE e.owner_id = $1 AND e.status = $2 ORDER BY e.updated_at DESC LIMIT $3`, [
            user.id,
            status,
            limit,
          ]);
    return { site: origin, owner: { email: user.email, name: user.name }, exams: rows.map(toSummary) };
  }

  if (name === "get_exam") {
    const exam = await loadOwnedExam(String(args.examId ?? ""), user.id);
    return { exam };
  }

  if (name === "create_exam") {
    const title = String(args.title ?? "").trim().slice(0, 120) || "Ulangan tanpa judul";
    const className = typeof args.className === "string" ? args.className.trim().slice(0, 40) : "";
    const instructions = typeof args.instructions === "string" ? args.instructions.trim().slice(0, 2000) : "";
    const durationMin = optInt(args.durationMin, 45);
    if (!Number.isInteger(durationMin) || durationMin < 1 || durationMin > 600) {
      throw new HttpError(400, "Durasi harus antara 1 dan 600 menit.");
    }
    const shuffle = optBool(args.shuffle, false);
    const showScore = optBool(args.showScore, true);
    const showWrongQuestions = optBool(args.showWrongQuestions, false);
    const allowRetake = optBool(args.allowRetake, false);
    const maxAttempts = optInt(args.maxAttempts, 0);
    if (!Number.isInteger(maxAttempts) || maxAttempts < 0 || maxAttempts > 99) {
      throw new HttpError(400, "Maksimal percobaan harus 0 (tanpa batas) sampai 99.");
    }
    if (allowRetake && maxAttempts === 1) {
      throw new HttpError(400, "Jika boleh mengulang aktif, maksimal percobaan harus 0 (tanpa batas) atau minimal 2.");
    }

    let bannerUrl: string | null = null;
    if (typeof args.bannerUrl === "string" && args.bannerUrl.trim() !== "") {
      if (!(await isProUser(user.id))) throw new HttpError(403, "Banner ulangan khusus pengguna PRO.");
      bannerUrl = await assertOwnImageUrl(args.bannerUrl, user.id);
    }

    let questions: Question[];
    if (Array.isArray(args.questions) && args.questions.length > 0) {
      const prepared = prepareQuestionsForSanitize(args.questions);
      questions = args.preserveOptionOrder === true ? prepared : balanceAnswerPositions(prepared, []);
      await assertOwnImages(questions, user.id);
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

    const rows = await q(
      `INSERT INTO exams (owner_id, title, class_name, duration_min, instructions, shuffle, show_score, show_wrong_questions, allow_retake, max_attempts, banner_url, questions)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb) RETURNING *`,
      [user.id, title, className, durationMin, instructions, shuffle, showScore, showWrongQuestions, allowRetake, maxAttempts, bannerUrl, JSON.stringify(questions)],
    );
    const exam = { ...toExam(rows[0]), participants: 0 };
    return {
      message: "Draf ulangan berhasil dibuat di dashboard Ulanganku.",
      site: origin,
      owner: { email: user.email, name: user.name },
      editorUrl: `${origin}/dashboard/ulangan/${exam.id}`,
      answerKeyDistribution: summarizeAnswerDistribution(exam.questions),
      exam: compactExamResponse(exam, origin),
    };
  }

  if (name === "add_questions") {
    const examId = String(args.examId ?? "");
    const current = await loadOwnedExam(examId, user.id);
    if (current.participants > 0) {
      throw new HttpError(409, "Soal terkunci karena sudah ada murid yang mengerjakan.");
    }
    if (!Array.isArray(args.questions) || args.questions.length === 0) {
      throw new HttpError(400, "Daftar soal wajib diisi.");
    }
    const existing =
      current.questions.length === 1 &&
      !current.questions[0].text.trim() &&
      current.questions[0].options.every((o) => !o.trim())
        ? []
        : current.questions;
    const prepared = prepareQuestionsForSanitize(args.questions);
    const incoming = args.preserveOptionOrder === true ? prepared : balanceAnswerPositions(prepared, existing);
    const merged = sanitizeQuestions([...existing, ...incoming]);
    await assertOwnImages(merged, user.id);

    await q("UPDATE exams SET questions = $1::jsonb, updated_at = now() WHERE id = $2 AND owner_id = $3", [
      JSON.stringify(merged),
      examId,
      user.id,
    ]);
    const updated = await loadOwnedExam(examId, user.id);
    return {
      message: `${incoming.length} soal berhasil ditambahkan (total ${updated.questions.length} soal).`,
      addedQuestionIds: incoming.map((item) => item.id),
      answerKeyDistribution: summarizeAnswerDistribution(updated.questions),
      exam: compactExamResponse(updated, origin),
    };
  }

  if (name === "update_exam") {
    const examId = String(args.examId ?? "");
    const current = await loadOwnedExam(examId, user.id);
    const title = (typeof args.title === "string" ? args.title : current.title).trim().slice(0, 120);
    if (!title) throw new HttpError(400, "Judul ulangan wajib diisi.");
    const className = (typeof args.className === "string" ? args.className : current.className).trim().slice(0, 40);
    const instructions = (typeof args.instructions === "string" ? args.instructions : (current.instructions ?? "")).trim().slice(0, 2000);
    const durationMin = optInt(args.durationMin, current.durationMin);
    if (!Number.isInteger(durationMin) || durationMin < 1 || durationMin > 600) {
      throw new HttpError(400, "Durasi harus antara 1 dan 600 menit.");
    }
    const shuffle = optBool(args.shuffle, current.shuffle);
    const showScore = optBool(args.showScore, current.showScore);
    const showWrongQuestions = optBool(args.showWrongQuestions, current.showWrongQuestions);
    const allowRetake = optBool(args.allowRetake, current.allowRetake);
    const maxAttempts = optInt(args.maxAttempts, current.maxAttempts);
    if (!Number.isInteger(maxAttempts) || maxAttempts < 0 || maxAttempts > 99) {
      throw new HttpError(400, "Maksimal percobaan harus 0 (tanpa batas) sampai 99.");
    }
    if (allowRetake && maxAttempts === 1) {
      throw new HttpError(400, "Jika boleh mengulang aktif, maksimal percobaan harus 0 (tanpa batas) atau minimal 2.");
    }

    let bannerUrl: string | null = current.bannerUrl;
    if (args.bannerUrl !== undefined) {
      const nextBanner = typeof args.bannerUrl === "string" ? args.bannerUrl.trim() : "";
      if (!nextBanner) bannerUrl = null;
      else if (nextBanner !== current.bannerUrl) {
        if (!(await isProUser(user.id))) throw new HttpError(403, "Banner ulangan khusus pengguna PRO.");
        bannerUrl = await assertOwnImageUrl(nextBanner, user.id);
      }
    }

    let nextQuestions = current.questions;
    if (Array.isArray(args.questions)) {
      const sanitized = prepareQuestionsForSanitize(args.questions);
      if (current.participants > 0 && JSON.stringify(sanitized) !== JSON.stringify(current.questions)) {
        throw new HttpError(409, "Soal terkunci karena sudah ada murid yang mengerjakan.");
      }
      if (args.preserveOptionOrder !== true) {
        const isBlankPlaceholder =
          current.questions.length === 1 &&
          !current.questions[0].text.trim() &&
          current.questions[0].options.every((o) => !o.trim());
        if (isBlankPlaceholder) {
          nextQuestions = balanceAnswerPositions(sanitized, []);
        } else {
          const existingIds = new Set(current.questions.map((q) => q.id));
          const untouchedExisting = sanitized.filter((q) => existingIds.has(q.id));
          const newlyAdded = sanitized.filter((q) => !existingIds.has(q.id));
          if (newlyAdded.length > 0 && isSkewedMultipleChoiceBatch(newlyAdded)) {
            const balancedNew = balanceAnswerPositions(newlyAdded, untouchedExisting);
            let newIdx = 0;
            nextQuestions = sanitized.map((q) => (existingIds.has(q.id) ? q : balancedNew[newIdx++]));
          } else {
            nextQuestions = sanitized;
          }
        }
      } else {
        nextQuestions = sanitized;
      }
      await assertOwnImages(nextQuestions, user.id);
    }

    await q(
      `UPDATE exams
       SET title = $1, class_name = $2, duration_min = $3, instructions = $4,
           shuffle = $5, show_score = $6, allow_retake = $7, max_attempts = $8,
           banner_url = $9, questions = $10::jsonb, show_wrong_questions = $13, updated_at = now()
       WHERE id = $11 AND owner_id = $12`,
      [title, className, durationMin, instructions, shuffle, showScore, allowRetake, maxAttempts, bannerUrl, JSON.stringify(nextQuestions), examId, user.id, showWrongQuestions],
    );
    const updated = await loadOwnedExam(examId, user.id);
    return {
      message: "Ulangan berhasil diperbarui.",
      answerKeyDistribution: summarizeAnswerDistribution(updated.questions),
      exam: compactExamResponse(updated, origin),
    };
  }

  if (name === "update_exam_settings") {
    const examId = String(args.examId ?? "");
    const current = await loadOwnedExam(examId, user.id);
    const title = (typeof args.title === "string" ? args.title : current.title).trim().slice(0, 120);
    if (!title) throw new HttpError(400, "Judul ulangan wajib diisi.");
    const className = (typeof args.className === "string" ? args.className : current.className).trim().slice(0, 40);
    const instructions = (typeof args.instructions === "string" ? args.instructions : (current.instructions ?? "")).trim().slice(0, 2000);
    const durationMin = optInt(args.durationMin, current.durationMin);
    if (!Number.isInteger(durationMin) || durationMin < 1 || durationMin > 600) {
      throw new HttpError(400, "Durasi harus antara 1 dan 600 menit.");
    }
    const shuffle = optBool(args.shuffle, current.shuffle);
    const showScore = optBool(args.showScore, current.showScore);
    const showWrongQuestions = optBool(args.showWrongQuestions, current.showWrongQuestions);
    const allowRetake = optBool(args.allowRetake, current.allowRetake);
    const maxAttempts = optInt(args.maxAttempts, current.maxAttempts);
    if (!Number.isInteger(maxAttempts) || maxAttempts < 0 || maxAttempts > 99) {
      throw new HttpError(400, "Maksimal percobaan harus 0 (tanpa batas) sampai 99.");
    }
    if (allowRetake && maxAttempts === 1) {
      throw new HttpError(400, "Jika boleh mengulang aktif, maksimal percobaan harus 0 (tanpa batas) atau minimal 2.");
    }

    const proActive = await isProUser(user.id);
    let bannerUrl: string | null = current.bannerUrl;
    if (args.bannerUrl !== undefined) {
      const nextBanner = typeof args.bannerUrl === "string" ? args.bannerUrl.trim() : "";
      if (!nextBanner) bannerUrl = null;
      else if (nextBanner !== current.bannerUrl) {
        if (!proActive) throw new HttpError(403, "Banner ulangan khusus pengguna PRO.");
        bannerUrl = await assertOwnImageUrl(nextBanner, user.id);
      }
    }

    await q(
      `UPDATE exams
       SET title = $1, class_name = $2, duration_min = $3, instructions = $4,
           shuffle = $5, show_score = $6, allow_retake = $7, max_attempts = $8,
           banner_url = $9, show_wrong_questions = $12, updated_at = now()
       WHERE id = $10 AND owner_id = $11`,
      [title, className, durationMin, instructions, shuffle, showScore, allowRetake, maxAttempts, bannerUrl, examId, user.id, showWrongQuestions],
    );
    const updated = await loadOwnedExam(examId, user.id);
    return {
      message: "Pengaturan lanjutan ulangan berhasil diperbarui.",
      proActive,
      exam: compactExamResponse(updated, origin),
    };
  }

  if (name === "delete_question") {
    const examId = String(args.examId ?? "");
    const questionId = String(args.questionId ?? "");
    const current = await loadOwnedExam(examId, user.id);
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
      user.id,
    ]);
    return { message: "Soal berhasil dihapus.", remainingQuestions: next.length };
  }

  if (name === "publish_exam") {
    const examId = String(args.examId ?? "");
    const exam = await loadOwnedExam(examId, user.id);
    const problem = publishProblem(exam.questions);
    if (problem) throw new HttpError(422, problem);
    const slug = exam.slug && exam.publishedAt ? exam.slug : validateSlug(typeof args.slug === "string" ? args.slug : undefined);
    try {
      await q(
        `UPDATE exams SET status = 'published', slug = $1, published_at = COALESCE(published_at, now()), updated_at = now()
         WHERE id = $2 AND owner_id = $3`,
        [slug, examId, user.id],
      );
    } catch (error: any) {
      if (error?.code === "23505" || /unique/i.test(String(error?.message))) {
        throw new HttpError(409, "URL ini sudah dipakai ulangan lain.");
      }
      throw error;
    }
    const published = await loadOwnedExam(examId, user.id);
    return { message: "Ulangan berhasil dipublikasikan.", url: `${origin}/${slug}`, exam: compactExamResponse(published, origin) };
  }

  if (name === "close_exam") {
    const examId = String(args.examId ?? "");
    await loadOwnedExam(examId, user.id);
    await q("UPDATE exams SET status = 'closed', updated_at = now() WHERE id = $1 AND owner_id = $2", [examId, user.id]);
    const closed = await loadOwnedExam(examId, user.id);
    return { message: "Ulangan berhasil ditutup.", exam: compactExamResponse(closed, origin) };
  }

  if (name === "list_templates") {
    const params = new URLSearchParams();
    if (typeof args.query === "string" && args.query) params.set("q", args.query);
    if (typeof args.curriculum === "string" && args.curriculum) params.set("curriculum", args.curriculum);
    if (typeof args.level === "string" && args.level) params.set("level", args.level);
    if (typeof args.subject === "string" && args.subject) params.set("subject", args.subject);
    if (typeof args.grade === "string" && args.grade) params.set("grade", args.grade);
    return listTemplates(params, user.id);
  }

  if (name === "create_exam_from_template") {
    const created = await useTemplate(user.id, String(args.templateId ?? ""));
    return {
      message: "Draf ulangan berhasil dibuat dari template.",
      editorUrl: `${origin}/dashboard/ulangan/${created.exam.id}`,
      ...created,
    };
  }

  if (name === "list_images") {
    const parsedLimit = optInt(args.limit, 30);
    const limit = Number.isInteger(parsedLimit) ? parsedLimit : 30;
    return listUserImages(user.id, limit);
  }

  if (name === "upload_image") {
    let resolvedDataUrl = typeof args.dataUrl === "string" ? args.dataUrl.trim() : "";
    if (!resolvedDataUrl && typeof args.base64 === "string" && args.base64.trim()) {
      const mimeType = typeof args.mimeType === "string" ? args.mimeType.trim().toLowerCase() : "";
      if (!["image/jpeg", "image/png", "image/webp"].includes(mimeType)) {
        throw new HttpError(400, "mimeType wajib diisi (image/jpeg, image/png, atau image/webp) saat mengirim base64.");
      }
      resolvedDataUrl = `data:${mimeType};base64,${args.base64.trim().replace(/\s+/g, "")}`;
    }
    if (!resolvedDataUrl) {
      throw new HttpError(400, "Kirim dataUrl atau pasangan base64 + mimeType.");
    }
    const saved = await saveUploadedImage(user.id, resolvedDataUrl, typeof args.filename === "string" ? args.filename : undefined);
    return { message: "Gambar berhasil diunggah.", ...saved };
  }

  if (name === "get_pro_settings") {
    const [pro, brandingRes, aiRes] = await Promise.all([
      getProSummary(user),
      getBranding(user),
      getProAiConfig(user),
    ]);
    return {
      pro,
      branding: brandingRes.branding,
      aiConfig: aiRes.config,
    };
  }

  if (name === "update_pro_branding") {
    const current = (await getBranding(user)).branding;
    const merged = {
      schoolName: typeof args.schoolName === "string" ? args.schoolName : current.schoolName,
      accent: args.accent !== undefined ? (typeof args.accent === "string" && args.accent.trim() ? args.accent : null) : current.accent,
      logoUrl: args.logoUrl !== undefined ? (typeof args.logoUrl === "string" && args.logoUrl.trim() ? args.logoUrl : null) : current.logoUrl,
    };
    const updated = await saveBranding(user, merged);
    return { message: "Branding PRO berhasil diperbarui.", ...updated };
  }

  if (name === "update_pro_ai_config") {
    const current = (await getProAiConfig(user)).config;
    const merged = {
      enabled: args.enabled !== undefined ? Boolean(args.enabled) : current.enabled,
      customPrompt: typeof args.customPrompt === "string" ? args.customPrompt : current.customPrompt,
    };
    const updated = await saveProAiConfig(user, merged);
    return { message: "Konfigurasi AI PRO berhasil diperbarui.", ...updated };
  }

  throw new HttpError(404, `Tool tidak dikenal: ${name}`);
}

export async function handleJsonRpcMessage(msg: any, user: SessionUser, origin: string): Promise<Record<string, any> | null> {
  if (!msg || typeof msg !== "object" || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
    return { jsonrpc: "2.0", id: msg?.id ?? null, error: { code: -32600, message: "Invalid Request" } };
  }

  const isNotification = msg.id === undefined || msg.id === null;
  const method = msg.method as string;
  const params = (msg.params && typeof msg.params === "object" ? msg.params : {}) as Record<string, any>;

  if (isNotification) {
    return null;
  }

  try {
    if (method === "initialize") {
      const requested = typeof params.protocolVersion === "string" ? params.protocolVersion : DEFAULT_PROTOCOL;
      const protocolVersion = SUPPORTED_PROTOCOLS.has(requested) ? requested : DEFAULT_PROTOCOL;
      return {
        jsonrpc: "2.0",
        id: msg.id,
        result: {
          protocolVersion,
          capabilities: { tools: {}, resources: {} },
          serverInfo: { name: "ulanganku-mcp", version: "1.4.0" },
          instructions:
            "Gunakan tool Ulanganku untuk membuat dan mengelola ulangan di akun Google pengguna. Untuk ulangan >15 soal, buat draf dengan create_exam (maks 10-15 soal awal) lalu tambahkan sisanya per batch lewat add_questions. Cek list_images lebih dulu sebelum upload_image untuk gambar/banner yang sudah ada. Sebarkan correctIndex merata ke A/B/C/D tanpa menyebut huruf opsi di explanation. Referensi skema lengkap: resource `ulanganku://question-schema`.",
        },
      };
    }

    if (method === "ping") {
      return { jsonrpc: "2.0", id: msg.id, result: {} };
    }

    if (method === "tools/list") {
      return { jsonrpc: "2.0", id: msg.id, result: { tools: REMOTE_TOOLS } };
    }

    if (method === "tools/call") {
      const toolName = String(params.name ?? "");
      const toolArgs = (params.arguments && typeof params.arguments === "object" ? params.arguments : {}) as Record<string, any>;
      try {
        if (!(await isProUser(user.id))) await consumeFreeMcpCall(user.id);
        const result = await callRemoteTool(toolName, toolArgs, user, origin);
        return {
          jsonrpc: "2.0",
          id: msg.id,
          result: { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] },
        };
      } catch (toolError) {
        if (!(toolError instanceof HttpError)) console.error("MCP tool call error:", toolError);
        const message = toolError instanceof HttpError
          ? `[HTTP ${toolError.status}] ${toolError.message}`
          : "Terjadi kesalahan internal server.";
        return {
          jsonrpc: "2.0",
          id: msg.id,
          result: { isError: true, content: [{ type: "text", text: `Error: ${message}` }] },
        };
      }
    }

    if (method === "resources/list") {
      return {
        jsonrpc: "2.0",
        id: msg.id,
        result: {
          resources: [
            {
              uri: "ulanganku://question-schema",
              name: "question-schema",
              description: "Panduan lengkap format soal Ulanganku (9 tipe jawaban + soal cerita & tabel Markdown) untuk AI Agent.",
              mimeType: "text/markdown",
            },
          ],
        },
      };
    }

    if (method === "resources/read") {
      const uri = String(params.uri ?? "");
      if (uri !== "ulanganku://question-schema") {
        return { jsonrpc: "2.0", id: msg.id, error: { code: -32002, message: `Resource not found: ${uri}` } };
      }
      return {
        jsonrpc: "2.0",
        id: msg.id,
        result: { contents: [{ uri, mimeType: "text/markdown", text: QUESTION_SCHEMA_DOC }] },
      };
    }

    return { jsonrpc: "2.0", id: msg.id, error: { code: -32601, message: `Method not found: ${method}` } };
  } catch (err) {
    console.error("MCP JSON-RPC error:", err);
    return {
      jsonrpc: "2.0",
      id: msg.id,
      error: { code: -32603, message: "Terjadi kesalahan internal server." },
    };
  }
}

export async function handleRemoteMcp(ctx: RemoteCtx) {
  applyMcpCors(ctx.res);
  if (ctx.method === "OPTIONS") return ctx.res.status(204).end();

  const payload = ctx.method === "POST" ? parseRequestBody(ctx.req, ctx.body) : null;
  const reqProto = String(ctx.req.headers["mcp-protocol-version"] ?? "").trim();
  const baseProtocol = SUPPORTED_PROTOCOLS.has(reqProto) ? reqProto : DEFAULT_PROTOCOL;
  ctx.res.setHeader("MCP-Protocol-Version", baseProtocol);

  const user = await authenticateMcpBearer(ctx.req);
  const rl = user
    ? await checkDistributedRateLimit("mcp-remote-user", user.id, 180, 60_000)
    : await checkDistributedRateLimit("mcp-remote-anon", getIp(ctx.req), 60, 60_000);
  if (!rl.allowed) {
    ctx.res.setHeader("Retry-After", String(rl.retryAfterSec));
    const rpcId = payload && !Array.isArray(payload) ? (payload.id ?? null) : null;
    return json(ctx.res, 429, {
      jsonrpc: "2.0",
      id: rpcId,
      error: { code: -32000, message: "Terlalu banyak permintaan MCP. Tunggu sebentar lalu coba lagi." },
    });
  }

  if (!user) {
    ctx.res.setHeader(
      "WWW-Authenticate",
      `Bearer resource_metadata="${ctx.origin}/.well-known/oauth-protected-resource", scope="mcp:tools"`,
    );
    return json(ctx.res, 401, {
      error: "unauthorized",
      error_description: "Autentikasi Bearer MCP diperlukan. Hubungkan akun Google Ulanganku melalui OAuth.",
    });
  }

  // Pastikan pengguna tersinkronisasi di tabel users.
  await q(
    `INSERT INTO users (id, email, name, picture)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (id) DO UPDATE SET
       email = EXCLUDED.email,
       name = EXCLUDED.name,
       picture = EXCLUDED.picture`,
    [user.id, user.email, user.name || user.email.split("@")[0], user.picture],
  );

  if (ctx.method === "DELETE") return ctx.res.status(204).end();
  if (ctx.method === "GET") {
    ctx.res.setHeader("Allow", "POST, DELETE, OPTIONS");
    return json(ctx.res, 405, { error: "Gunakan POST JSON-RPC 2.0 untuk berkomunikasi dengan Remote MCP server ini." });
  }
  if (ctx.method !== "POST") {
    ctx.res.setHeader("Allow", "POST, DELETE, OPTIONS");
    return json(ctx.res, 405, { error: "Metode tidak diizinkan." });
  }

  if (Array.isArray(payload)) {
    if (payload.length === 0 || payload.length > 20) {
      return json(ctx.res, 400, {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32600, message: "Batch JSON-RPC harus berisi 1 sampai 20 pesan." },
      });
    }
    const responses = (await Promise.all(payload.map((item) => handleJsonRpcMessage(item, user, ctx.origin)))).filter(Boolean);
    if (responses.length === 0) return ctx.res.status(202).end();
    const initProto = responses.find((r) => typeof r?.result?.protocolVersion === "string")?.result?.protocolVersion;
    if (initProto) ctx.res.setHeader("MCP-Protocol-Version", initProto);
    return json(ctx.res, 200, responses);
  }

  const single = await handleJsonRpcMessage(payload, user, ctx.origin);
  if (!single) return ctx.res.status(202).end();
  if (typeof single.result?.protocolVersion === "string") {
    ctx.res.setHeader("MCP-Protocol-Version", single.result.protocolVersion);
  }
  return json(ctx.res, 200, single);
}
