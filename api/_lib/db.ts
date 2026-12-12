import { BUILTIN_TEMPLATES } from "./template-seeds.js";
import { neon } from "@neondatabase/serverless";

type Row = Record<string, any>;
type NeonClient = ReturnType<typeof neon>;
type DbTarget = "primary" | "alt";

const FAILOVER_COOLDOWN_MS = 10 * 60_000; // 10 menit sebelum mencoba primary lagi
const SIZE_CHECK_INTERVAL_MS = 5 * 60_000; // Cek ukuran DB maks tiap 5 menit bila threshold aktif

const FAILOVER_SQLSTATES = new Set([
  "53100", // disk_full
  "53200", // out_of_memory
  "53300", // too_many_connections
  "53400", // configuration_limit_exceeded
  "25006", // read_only_sql_transaction
  "08000", // connection_exception
  "08001", // sqlclient_unable_to_establish_sqlconnection
  "08003", // connection_does_not_exist
  "08004", // sqlserver_rejected_establishment_of_sqlconnection
  "08006", // connection_failure
  "57P01", // admin_shutdown
  "57P02", // crash_shutdown
  "57P03", // cannot_connect_now
]);

const FAILOVER_HTTP_STATUSES = new Set([402, 429, 503, 507]);

const FAILOVER_MESSAGE_RE =
  /\b(?:disk full|no space left|could not extend|insufficient storage|storage (?:quota|limit)|size limit|project size|data transfer quota|compute time quota|quota exceeded|limit exceeded|limit reached|read-only|read only transaction|endpoint is (?:disabled|suspended)|project is suspended|cannot execute .+ in a read-only|out of space|exceeded the .+ quota|too many connections)\b/i;

const clients: Record<DbTarget, NeonClient | null> = { primary: null, alt: null };
const clientUrls: Record<DbTarget, string | null> = { primary: null, alt: null };
const schemaReady: Record<DbTarget, Promise<void> | null> = { primary: null, alt: null };

let failoverUntil = 0;
let failoverReason: string | null = null;
let lastSizeCheckAt = 0;
let lastPrimarySizeMb: number | null = null;

function getPrimaryUrl(): string {
  return (process.env.DATABASE_URL || process.env.POSTGRES_URL || "").trim();
}

function getAltUrl(): string {
  const alt = (process.env.ALT_DATABASE_URL || process.env.ALT_POSTGRES_URL || process.env.DATABASE_URL_ALT || "").trim();
  const primary = getPrimaryUrl();
  if (!alt || alt === primary) return "";
  return alt;
}

export function hasAltDatabase(): boolean {
  return Boolean(getAltUrl());
}

function isForceAlt(): boolean {
  const flag = (process.env.DB_FORCE_ALT || "").trim().toLowerCase();
  return flag === "1" || flag === "true" || flag === "yes";
}

function getFallbackThresholdMb(): number | null {
  const raw = (process.env.DB_FALLBACK_THRESHOLD_MB || "").trim();
  if (!raw) return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function getClientFor(target: DbTarget): NeonClient {
  const url = target === "alt" ? getAltUrl() : getPrimaryUrl();
  if (!url) {
    throw new Error(
      target === "alt"
        ? "ALT_DATABASE_URL belum diatur di environment variables."
        : "DATABASE_URL belum diatur di environment variables.",
    );
  }
  if (clients[target] && clientUrls[target] === url) return clients[target]!;
  clients[target] = neon(url);
  clientUrls[target] = url;
  schemaReady[target] = null;
  return clients[target]!;
}

function extractErrorMessages(error: unknown): string {
  const parts: string[] = [];
  let cur: any = error;
  for (let depth = 0; depth < 4 && cur; depth += 1) {
    if (typeof cur === "string") parts.push(cur);
    else if (typeof cur?.message === "string") parts.push(cur.message);
    if (typeof cur?.detail === "string") parts.push(cur.detail);
    cur = cur?.cause ?? cur?.sourceError;
  }
  return parts.join(" | ");
}

function extractSqlState(error: unknown): string | null {
  let cur: any = error;
  for (let depth = 0; depth < 4 && cur; depth += 1) {
    if (typeof cur?.code === "string" && /^[0-9A-Z]{5}$/.test(cur.code)) return cur.code;
    cur = cur?.cause ?? cur?.sourceError;
  }
  return null;
}

function extractHttpStatus(error: unknown): number | null {
  let cur: any = error;
  for (let depth = 0; depth < 4 && cur; depth += 1) {
    const status = Number(cur?.status ?? cur?.statusCode);
    if (Number.isInteger(status) && status >= 100 && status <= 599) return status;
    cur = cur?.cause ?? cur?.sourceError;
  }
  return null;
}

/** Deteksi apakah error berasal dari kuota/storage penuh, mode read-only, atau database utama tidak dapat dipakai. */
export function isDbCapacityOrFailoverError(error: unknown): boolean {
  const sqlState = extractSqlState(error);
  if (sqlState) {
    // Error logika aplikasi (constraint, tipe data, sintaks) bukan alasan failover.
    if (sqlState.startsWith("22") || sqlState.startsWith("23") || sqlState.startsWith("42")) {
      return false;
    }
    if (FAILOVER_SQLSTATES.has(sqlState)) return true;
  }
  const status = extractHttpStatus(error);
  if (status !== null && FAILOVER_HTTP_STATUSES.has(status)) return true;
  const msg = extractErrorMessages(error);
  return FAILOVER_MESSAGE_RE.test(msg);
}

function activateFailover(reason: string) {
  const wasActive = Date.now() < failoverUntil;
  failoverUntil = Date.now() + FAILOVER_COOLDOWN_MS;
  failoverReason = reason.slice(0, 240);
  if (!wasActive) {
    console.warn("[db] Database utama penuh/terbatas; beralih otomatis ke ALT_DATABASE_URL:", failoverReason);
  }
}

function resolveInitialTarget(): DbTarget {
  const hasPrimary = Boolean(getPrimaryUrl());
  const hasAlt = hasAltDatabase();
  if (!hasPrimary && hasAlt) {
    failoverReason = "DATABASE_URL kosong, menggunakan ALT_DATABASE_URL.";
    return "alt";
  }
  if (hasAlt && isForceAlt()) {
    failoverReason = "DB_FORCE_ALT aktif.";
    return "alt";
  }
  if (hasAlt && Date.now() < failoverUntil) {
    return "alt";
  }
  return "primary";
}

async function checkPrimaryThresholdIfConfigured(): Promise<boolean> {
  const threshold = getFallbackThresholdMb();
  if (threshold === null || !hasAltDatabase()) return false;
  if (Date.now() - lastSizeCheckAt < SIZE_CHECK_INTERVAL_MS) {
    return lastPrimarySizeMb !== null && lastPrimarySizeMb >= threshold;
  }
  lastSizeCheckAt = Date.now();
  try {
    const rows = (await getClientFor("primary").query(
      "SELECT pg_database_size(current_database())::bigint AS bytes",
      [],
    )) as unknown as Row[];
    const bytes = Number(rows[0]?.bytes ?? 0);
    if (Number.isFinite(bytes) && bytes > 0) {
      lastPrimarySizeMb = Math.round((bytes / (1024 * 1024)) * 10) / 10;
      if (lastPrimarySizeMb >= threshold) {
        activateFailover(`Ukuran DB utama ${lastPrimarySizeMb} MB >= batas ${threshold} MB.`);
        return true;
      }
    }
  } catch (error) {
    if (isDbCapacityOrFailoverError(error)) {
      activateFailover(extractErrorMessages(error) || "Primary DB quota/storage check failed.");
      return true;
    }
  }
  return false;
}

/** Jalankan query dengan placeholder $1, $2, ... dan fallback otomatis ke ALT_DATABASE_URL jika DB utama penuh. */
export async function q<T = Row>(text: string, params: unknown[] = []): Promise<T[]> {
  let target = resolveInitialTarget();

  if (target === "primary" && (await checkPrimaryThresholdIfConfigured())) {
    target = "alt";
  }

  try {
    await ensureSchemaFor(target);
    return (await getClientFor(target).query(text, params)) as unknown as T[];
  } catch (error) {
    if (target === "primary" && hasAltDatabase() && isDbCapacityOrFailoverError(error)) {
      activateFailover(extractErrorMessages(error) || "Primary database quota/storage penuh.");
      await ensureSchemaFor("alt");
      return (await getClientFor("alt").query(text, params)) as unknown as T[];
    }
    throw error;
  }
}

export async function getDbHealth() {
  const fallbackConfigured = hasAltDatabase();
  let ok = false;
  let sizeMb: number | null = null;
  let active: DbTarget = resolveInitialTarget();
  let errorMessage: string | null = null;

  try {
    const rows = await q<{ bytes: string | number }>("SELECT pg_database_size(current_database())::bigint AS bytes");
    ok = true;
    active = resolveInitialTarget();
    const bytes = Number(rows[0]?.bytes ?? 0);
    if (Number.isFinite(bytes) && bytes > 0) {
      sizeMb = Math.round((bytes / (1024 * 1024)) * 10) / 10;
      if (active === "primary") lastPrimarySizeMb = sizeMb;
    }
  } catch (error) {
    errorMessage = error instanceof Error ? error.message : "Database error";
  }

  return {
    ok,
    active,
    fallbackConfigured,
    fallbackActive: active === "alt",
    fallbackReason: active === "alt" ? failoverReason : null,
    sizeMb,
    ...(errorMessage ? { error: errorMessage } : {}),
  };
}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL,
    name TEXT NOT NULL,
    picture TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS activity_cleared_at TIMESTAMPTZ`,
  `CREATE TABLE IF NOT EXISTS exams (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    class_name TEXT NOT NULL DEFAULT '',
    duration_min INT NOT NULL DEFAULT 45,
    shuffle BOOLEAN NOT NULL DEFAULT false,
    show_score BOOLEAN NOT NULL DEFAULT true,
    status TEXT NOT NULL DEFAULT 'draft',
    slug TEXT UNIQUE,
    questions JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    published_at TIMESTAMPTZ
  )`,
  `CREATE INDEX IF NOT EXISTS exams_owner_idx ON exams (owner_id, updated_at DESC)`,
  `CREATE TABLE IF NOT EXISTS submissions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    exam_id UUID NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
    student_name TEXT NOT NULL,
    device_id TEXT NOT NULL,
    ip_masked TEXT,
    answers JSONB NOT NULL DEFAULT '{}'::jsonb,
    score NUMERIC,
    correct INT,
    total INT,
    status TEXT NOT NULL DEFAULT 'working',
    started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    submitted_at TIMESTAMPTZ,
    last_activity TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `ALTER TABLE exams ADD COLUMN IF NOT EXISTS allow_retake BOOLEAN NOT NULL DEFAULT false`,
  `ALTER TABLE exams ADD COLUMN IF NOT EXISTS max_attempts INT NOT NULL DEFAULT 0`,
  `ALTER TABLE submissions ADD COLUMN IF NOT EXISTS attempt INT NOT NULL DEFAULT 1`,
  `ALTER TABLE submissions ADD COLUMN IF NOT EXISTS grades JSONB NOT NULL DEFAULT '{}'::jsonb`,
  `ALTER TABLE submissions ADD COLUMN IF NOT EXISTS pending INT NOT NULL DEFAULT 0`,
  `ALTER TABLE submissions ADD COLUMN IF NOT EXISTS terminated_at TIMESTAMPTZ`,
  `ALTER TABLE submissions ADD COLUMN IF NOT EXISTS termination_reason TEXT`,
  `ALTER TABLE submissions ADD COLUMN IF NOT EXISTS banned_until TIMESTAMPTZ`,
  `ALTER TABLE submissions ADD COLUMN IF NOT EXISTS ban_minutes INT`,
  `DO $$
   DECLARE r record;
   BEGIN
     IF EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = current_schema() AND table_name = 'submissions' AND column_name = 'attempt_no'
     ) THEN
       UPDATE submissions SET attempt = GREATEST(attempt, attempt_no) WHERE attempt_no IS NOT NULL;
     END IF;
     FOR r IN
       SELECT conname FROM pg_constraint
       WHERE conrelid = 'submissions'::regclass AND contype = 'u'
     LOOP
       EXECUTE format('ALTER TABLE submissions DROP CONSTRAINT IF EXISTS %I', r.conname);
     END LOOP;
     FOR r IN
       SELECT i.relname AS indexname
       FROM pg_index ix
       JOIN pg_class i ON i.oid = ix.indexrelid
       WHERE ix.indrelid = 'submissions'::regclass
         AND ix.indisunique
         AND NOT ix.indisprimary
         AND i.relname <> 'submissions_attempt_idx'
     LOOP
       EXECUTE format('DROP INDEX IF EXISTS %I', r.indexname);
     END LOOP;
   END $$`,
  `ALTER TABLE submissions DROP CONSTRAINT IF EXISTS submissions_exam_id_device_id_key`,
  `DROP INDEX IF EXISTS submissions_exam_device_attempt_idx`,
  `CREATE UNIQUE INDEX IF NOT EXISTS submissions_attempt_idx ON submissions (exam_id, device_id, attempt)`,
  `CREATE TABLE IF NOT EXISTS login_codes (
    code_hash TEXT PRIMARY KEY,
    nonce_hash TEXT NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS submissions_exam_idx ON submissions (exam_id, last_activity DESC)`,
  `CREATE TABLE IF NOT EXISTS images (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    mime TEXT NOT NULL,
    data TEXT NOT NULL,
    size INT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS images_owner_idx ON images (owner_id)`,
  `ALTER TABLE images ADD COLUMN IF NOT EXISTS filename TEXT`,
  `CREATE TABLE IF NOT EXISTS pro_access (
    email TEXT PRIMARY KEY,
    name TEXT NOT NULL DEFAULT '',
    expires_on DATE NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS pro_orders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    payment_method TEXT,
    plan_code TEXT,
    plan_label TEXT,
    price_idr INT,
    duration_days INT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `ALTER TABLE pro_orders ADD COLUMN IF NOT EXISTS plan_code TEXT`,
  `ALTER TABLE pro_orders ADD COLUMN IF NOT EXISTS plan_label TEXT`,
  `ALTER TABLE pro_orders ADD COLUMN IF NOT EXISTS price_idr INT`,
  `ALTER TABLE pro_orders ADD COLUMN IF NOT EXISTS duration_days INT`,
  `CREATE INDEX IF NOT EXISTS pro_orders_user_idx ON pro_orders (user_id, status, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS pro_trials (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    device_hash TEXT NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS pro_branding (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    accent TEXT,
    school_name TEXT NOT NULL DEFAULT '',
    logo_url TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `ALTER TABLE exams ADD COLUMN IF NOT EXISTS banner_url TEXT`,
  `ALTER TABLE exams ADD COLUMN IF NOT EXISTS instructions TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE exams ADD COLUMN IF NOT EXISTS show_wrong_questions BOOLEAN NOT NULL DEFAULT false`,
  `ALTER TABLE exams ADD COLUMN IF NOT EXISTS teacher_note TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE exams ADD COLUMN IF NOT EXISTS allow_comments BOOLEAN NOT NULL DEFAULT true`,
  `ALTER TABLE exams ADD COLUMN IF NOT EXISTS shuffle_answers BOOLEAN NOT NULL DEFAULT false`,
  `ALTER TABLE exams ADD COLUMN IF NOT EXISTS required_mode TEXT NOT NULL DEFAULT 'all'`,
  `CREATE TABLE IF NOT EXISTS templates (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id TEXT REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    description TEXT NOT NULL DEFAULT '',
    subject TEXT NOT NULL,
    grade_level TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT 'ulangan',
    question_config JSONB NOT NULL DEFAULT '{}'::jsonb,
    question_count INT NOT NULL DEFAULT 10 CHECK (question_count BETWEEN 1 AND 200),
    duration_min INT NOT NULL DEFAULT 45 CHECK (duration_min BETWEEN 1 AND 600),
    difficulty TEXT NOT NULL DEFAULT 'Menengah',
    instructions TEXT NOT NULL DEFAULT '',
    reusable_questions JSONB NOT NULL DEFAULT '[]'::jsonb,
    visibility TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('public', 'private')),
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
    is_builtin BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS templates_owner_idx ON templates (owner_id, updated_at DESC)`,
  `CREATE INDEX IF NOT EXISTS templates_public_idx ON templates (subject, grade_level, status, visibility)`,
  `CREATE TABLE IF NOT EXISTS ai_generation_jobs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    prompt TEXT NOT NULL,
    target_count INT NOT NULL CHECK (target_count BETWEEN 1 AND 200),
    generated_questions JSONB NOT NULL DEFAULT '[]'::jsonb,
    model TEXT NOT NULL,
    instructions TEXT NOT NULL DEFAULT '',
    title TEXT NOT NULL DEFAULT 'Ulangan dari AI',
    class_name TEXT NOT NULL DEFAULT '',
    duration_min INT NOT NULL DEFAULT 45,
    exam_id UUID REFERENCES exams(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'complete', 'failed')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS ai_generation_owner_idx ON ai_generation_jobs (owner_id, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS pro_ai_settings (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    enabled BOOLEAN NOT NULL DEFAULT false,
    custom_prompt TEXT NOT NULL DEFAULT '',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS mcp_auth_requests (
    id TEXT PRIMARY KEY,
    poll_secret_hash TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'consumed')),
    user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS mcp_tokens (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    token_hash TEXT NOT NULL UNIQUE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    label TEXT NOT NULL DEFAULT 'AI Agent (MCP)',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_used_at TIMESTAMPTZ,
    expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '90 days'),
    revoked_at TIMESTAMPTZ
  )`,
  `CREATE INDEX IF NOT EXISTS mcp_tokens_user_idx ON mcp_tokens (user_id, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS mcp_oauth_clients (
    client_id TEXT PRIMARY KEY,
    client_name TEXT NOT NULL DEFAULT 'MCP Client',
    redirect_uris JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS mcp_oauth_codes (
    req_id TEXT PRIMARY KEY,
    client_id TEXT NOT NULL REFERENCES mcp_oauth_clients(client_id) ON DELETE CASCADE,
    redirect_uri TEXT NOT NULL,
    code_challenge TEXT NOT NULL,
    oauth_state TEXT NOT NULL DEFAULT '',
    scope TEXT NOT NULL DEFAULT 'mcp:tools',
    user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
    code_hash TEXT UNIQUE,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'issued', 'consumed')),
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS mcp_oauth_codes_hash_idx ON mcp_oauth_codes (code_hash)`,
  `CREATE TABLE IF NOT EXISTS revoked_sessions (
    jti TEXT PRIMARY KEY,
    user_id TEXT,
    revoked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS revoked_sessions_expires_idx ON revoked_sessions (expires_at)`,
  `CREATE TABLE IF NOT EXISTS rate_limits (
    bucket_key TEXT PRIMARY KEY,
    count INT NOT NULL,
    reset_at TIMESTAMPTZ NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS rate_limits_reset_idx ON rate_limits (reset_at)`,
  `CREATE TABLE IF NOT EXISTS exam_comments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    exam_id UUID NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
    parent_id UUID REFERENCES exam_comments(id) ON DELETE CASCADE,
    device_id TEXT NOT NULL,
    author_name TEXT NOT NULL,
    is_teacher BOOLEAN NOT NULL DEFAULT false,
    content TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS exam_comments_exam_idx ON exam_comments (exam_id, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS exam_comments_parent_idx ON exam_comments (parent_id, created_at ASC)`,
  `CREATE TABLE IF NOT EXISTS exam_comment_likes (
    comment_id UUID NOT NULL REFERENCES exam_comments(id) ON DELETE CASCADE,
    liker_id TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (comment_id, liker_id)
  )`,
  `CREATE INDEX IF NOT EXISTS exam_comment_likes_comment_idx ON exam_comment_likes (comment_id)`,
];

// Naikkan angka ini setiap kali SCHEMA di atas berubah.
const SCHEMA_VERSION = 20;

async function schemaIsCurrent(c: ReturnType<typeof neon>) {
  try {
    const rows = (await c.query(
      `SELECT version,
              (to_regclass('submissions_attempt_idx') IS NOT NULL) AS has_attempt_idx,
              (to_regclass('submissions_exam_device_attempt_idx') IS NULL) AS legacy_idx_gone
         FROM schema_meta WHERE id = 1`,
      [],
    )) as unknown as Row[];
    return Boolean(
      rows[0] &&
      Number(rows[0].version) >= SCHEMA_VERSION &&
      rows[0].has_attempt_idx === true &&
      rows[0].legacy_idx_gone === true,
    );
  } catch {
    return false; // schema_meta belum ada
  }
}

async function migrate(c: ReturnType<typeof neon>) {
  for (const statement of SCHEMA) await c.query(statement, []);
  // Seed semua template dalam satu statement agar cold-start migrasi tidak menjalankan puluhan request DB.
  const seedRows = BUILTIN_TEMPLATES.map((item) => ({
    name: item.name, slug: item.slug, description: item.description, subject: item.subject,
    grade_level: item.gradeLevel, category: item.category, question_config: item.questionConfig,
    question_count: item.questionCount, duration_min: item.durationMin, difficulty: item.difficulty,
    instructions: item.instructions, reusable_questions: item.reusableQuestions,
  }));
  await c.query(
    `INSERT INTO templates
      (owner_id, name, slug, description, subject, grade_level, category, question_config, question_count, duration_min, difficulty, instructions, reusable_questions, visibility, status, is_builtin)
     SELECT NULL, seed.name, seed.slug, seed.description, seed.subject, seed.grade_level, seed.category, seed.question_config,
       seed.question_count, seed.duration_min, seed.difficulty, seed.instructions, seed.reusable_questions, 'public', 'published', true
     FROM jsonb_to_recordset($1::jsonb) AS seed(
       name text, slug text, description text, subject text, grade_level text, category text, question_config jsonb,
       question_count integer, duration_min integer, difficulty text, instructions text, reusable_questions jsonb
     )
     ON CONFLICT (slug) DO UPDATE SET
       name = EXCLUDED.name,
       description = EXCLUDED.description,
       subject = EXCLUDED.subject,
       grade_level = EXCLUDED.grade_level,
       category = EXCLUDED.category,
       question_config = EXCLUDED.question_config,
       question_count = EXCLUDED.question_count,
       duration_min = EXCLUDED.duration_min,
       difficulty = EXCLUDED.difficulty,
       instructions = EXCLUDED.instructions,
       reusable_questions = EXCLUDED.reusable_questions,
       visibility = 'public',
       status = 'published',
       updated_at = now()
     WHERE templates.is_builtin = true`,
    [JSON.stringify(seedRows)],
  );
  await c.query("CREATE TABLE IF NOT EXISTS schema_meta (id INT PRIMARY KEY, version INT NOT NULL)", []);
  await c.query(
    "INSERT INTO schema_meta (id, version) VALUES (1, $1) ON CONFLICT (id) DO UPDATE SET version = EXCLUDED.version",
    [SCHEMA_VERSION],
  );
}

function ensureSchemaFor(target: DbTarget): Promise<void> {
  if (!schemaReady[target]) {
    schemaReady[target] = (async () => {
      const c = getClientFor(target);
      // Jalur cepat (hampir selalu): cukup 1 query untuk memastikan skema sudah terbaru.
      if (await schemaIsCurrent(c)) return;
      // Pada database baru, beberapa request pertama bisa menjalankan migrasi bersamaan dan
      // saling bentrok (CREATE TABLE IF NOT EXISTS tidak sepenuhnya aman dari race). Coba ulang
      // beberapa kali; percobaan berikutnya biasanya sudah mendapati skema selesai dibuat.
      let lastError: unknown;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          await migrate(c);
          return;
        } catch (error) {
          lastError = error;
          // Bila DB utama penuh/kena kuota saat migrasi, langsung hentikan retry agar segera failover ke ALT_DATABASE_URL.
          if (target === "primary" && hasAltDatabase() && isDbCapacityOrFailoverError(error)) {
            throw error;
          }
          await new Promise((resolve) => setTimeout(resolve, 150 * (attempt + 1)));
          if (await schemaIsCurrent(c)) return;
        }
      }
      throw lastError;
    })().catch((error) => {
      schemaReady[target] = null;
      throw error;
    });
  }
  return schemaReady[target]!;
}

export async function ensureSchema(): Promise<void> {
  const target = resolveInitialTarget();
  try {
    await ensureSchemaFor(target);
  } catch (error) {
    if (target === "primary" && hasAltDatabase() && isDbCapacityOrFailoverError(error)) {
      activateFailover(extractErrorMessages(error) || "Primary database quota/storage penuh saat migrasi.");
      await ensureSchemaFor("alt");
      return;
    }
    throw error;
  }
}
