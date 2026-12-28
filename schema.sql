-- Opsional: semua tabel dibuat/dimigrasi otomatis oleh API saat request pertama.
-- File ini hanya dokumentasi / untuk dijalankan manual di Neon SQL Editor.
CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL,
    name TEXT NOT NULL,
    picture TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
ALTER TABLE users ADD COLUMN IF NOT EXISTS activity_cleared_at TIMESTAMPTZ;
CREATE TABLE IF NOT EXISTS exams (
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
  );
CREATE INDEX IF NOT EXISTS exams_owner_idx ON exams (owner_id, updated_at DESC);
CREATE TABLE IF NOT EXISTS submissions (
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
  );
ALTER TABLE exams ADD COLUMN IF NOT EXISTS allow_retake BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE exams ADD COLUMN IF NOT EXISTS max_attempts INT NOT NULL DEFAULT 0;
ALTER TABLE submissions ADD COLUMN IF NOT EXISTS attempt INT NOT NULL DEFAULT 1;
ALTER TABLE submissions ADD COLUMN IF NOT EXISTS grades JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE submissions ADD COLUMN IF NOT EXISTS pending INT NOT NULL DEFAULT 0;
ALTER TABLE submissions ADD COLUMN IF NOT EXISTS terminated_at TIMESTAMPTZ;
ALTER TABLE submissions ADD COLUMN IF NOT EXISTS termination_reason TEXT;
ALTER TABLE submissions ADD COLUMN IF NOT EXISTS banned_until TIMESTAMPTZ;
ALTER TABLE submissions ADD COLUMN IF NOT EXISTS ban_minutes INT;
ALTER TABLE submissions DROP CONSTRAINT IF EXISTS submissions_exam_id_device_id_key;
DROP INDEX IF EXISTS submissions_exam_device_attempt_idx;
CREATE UNIQUE INDEX IF NOT EXISTS submissions_attempt_idx ON submissions (exam_id, device_id, attempt);
CREATE INDEX IF NOT EXISTS submissions_exam_idx ON submissions (exam_id, last_activity DESC);
CREATE TABLE IF NOT EXISTS images (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    mime TEXT NOT NULL,
    data TEXT NOT NULL,
    size INT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
CREATE INDEX IF NOT EXISTS images_owner_idx ON images (owner_id);
ALTER TABLE images ADD COLUMN IF NOT EXISTS filename TEXT;

-- PRO: whitelist akses fitur PRO, diisi oleh admin (ulanganku-admin.vercel.app).
-- Dibuat juga otomatis oleh API saat request pertama.
CREATE TABLE IF NOT EXISTS pro_access (
    email TEXT PRIMARY KEY,                -- disimpan lowercase
    name TEXT NOT NULL DEFAULT '',
    expires_on DATE NOT NULL,              -- tanggal terakhir akses PRO masih aktif
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- PRO: pesanan upgrade dan riwayat promo uji coba.
CREATE TABLE IF NOT EXISTS pro_orders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',   -- pending | waiting_payment | done | cancelled
    payment_method TEXT,                       -- DANA | GoPay
    plan_code TEXT,                            -- 1_month | 3_months | lifetime
    plan_label TEXT,                           -- Pro 1 Bulan | Pro 3 Bulan | Pro Selamanya
    price_idr INT,                             -- 30000 | 50000 | 100000
    duration_days INT,                         -- 30 | 90 | NULL (selamanya)
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE pro_orders ADD COLUMN IF NOT EXISTS plan_code TEXT;
ALTER TABLE pro_orders ADD COLUMN IF NOT EXISTS plan_label TEXT;
ALTER TABLE pro_orders ADD COLUMN IF NOT EXISTS price_idr INT;
ALTER TABLE pro_orders ADD COLUMN IF NOT EXISTS duration_days INT;
CREATE INDEX IF NOT EXISTS pro_orders_user_idx ON pro_orders (user_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS pro_trials (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    device_hash TEXT NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- PRO: tampilan ulangan (warna aksen, nama & logo sekolah) dan banner per ulangan.
CREATE TABLE IF NOT EXISTS pro_branding (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    accent TEXT,                              -- contoh #1b78c8
    school_name TEXT NOT NULL DEFAULT '',
    logo_url TEXT,                            -- /api/img/<id>
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE exams ADD COLUMN IF NOT EXISTS banner_url TEXT;

-- Upgrade: petunjuk pengerjaan, template guru, dan job generasi AI berbasis batch.
ALTER TABLE exams ADD COLUMN IF NOT EXISTS instructions TEXT NOT NULL DEFAULT '';
ALTER TABLE exams ADD COLUMN IF NOT EXISTS show_wrong_questions BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE exams ADD COLUMN IF NOT EXISTS teacher_note TEXT NOT NULL DEFAULT '';
ALTER TABLE exams ADD COLUMN IF NOT EXISTS allow_comments BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE exams ADD COLUMN IF NOT EXISTS shuffle_answers BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE exams ADD COLUMN IF NOT EXISTS required_mode TEXT NOT NULL DEFAULT 'all';

CREATE TABLE IF NOT EXISTS templates (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id TEXT REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    description TEXT NOT NULL DEFAULT '',
    curriculum TEXT NOT NULL DEFAULT '',
    education_level TEXT NOT NULL DEFAULT '',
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
);
CREATE INDEX IF NOT EXISTS templates_owner_idx ON templates (owner_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS templates_public_idx ON templates (subject, grade_level, status, visibility);

CREATE TABLE IF NOT EXISTS ai_generation_jobs (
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
);

CREATE TABLE IF NOT EXISTS pro_ai_settings (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    enabled BOOLEAN NOT NULL DEFAULT false,
    custom_prompt TEXT NOT NULL DEFAULT '',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_generation_owner_idx ON ai_generation_jobs (owner_id, created_at DESC);

-- MCP OAuth login requests and long-lived Bearer tokens for AI Agents.
CREATE TABLE IF NOT EXISTS mcp_auth_requests (
    id TEXT PRIMARY KEY,
    poll_secret_hash TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'consumed')),
    user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS mcp_tokens (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    token_hash TEXT NOT NULL UNIQUE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    label TEXT NOT NULL DEFAULT 'AI Agent (MCP)',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_used_at TIMESTAMPTZ,
    expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '90 days'),
    revoked_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS mcp_tokens_user_idx ON mcp_tokens (user_id, created_at DESC);

-- Remote MCP OAuth 2.1 clients & PKCE authorization codes (ChatGPT / Claude Web).
CREATE TABLE IF NOT EXISTS mcp_oauth_clients (
    client_id TEXT PRIMARY KEY,
    client_name TEXT NOT NULL DEFAULT 'MCP Client',
    redirect_uris JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS mcp_oauth_codes (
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
);
CREATE INDEX IF NOT EXISTS mcp_oauth_codes_hash_idx ON mcp_oauth_codes (code_hash);

CREATE TABLE IF NOT EXISTS revoked_sessions (
    jti TEXT PRIMARY KEY,
    user_id TEXT,
    revoked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS revoked_sessions_expires_idx ON revoked_sessions (expires_at);

CREATE TABLE IF NOT EXISTS rate_limits (
    bucket_key TEXT PRIMARY KEY,
    count INT NOT NULL,
    reset_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS rate_limits_reset_idx ON rate_limits (reset_at);

CREATE TABLE IF NOT EXISTS exam_comments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    exam_id UUID NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
    parent_id UUID REFERENCES exam_comments(id) ON DELETE CASCADE,
    device_id TEXT NOT NULL,
    author_name TEXT NOT NULL,
    is_teacher BOOLEAN NOT NULL DEFAULT false,
    content TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS exam_comments_exam_idx ON exam_comments (exam_id, created_at DESC);
CREATE INDEX IF NOT EXISTS exam_comments_parent_idx ON exam_comments (parent_id, created_at ASC);

CREATE TABLE IF NOT EXISTS exam_comment_likes (
    comment_id UUID NOT NULL REFERENCES exam_comments(id) ON DELETE CASCADE,
    liker_id TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (comment_id, liker_id)
);
CREATE INDEX IF NOT EXISTS exam_comment_likes_comment_idx ON exam_comment_likes (comment_id);
CREATE INDEX IF NOT EXISTS users_email_lower_idx ON users (lower(email));

ALTER TABLE pro_access ADD COLUMN IF NOT EXISTS plan_tier TEXT NOT NULL DEFAULT 'individual';
ALTER TABLE pro_access ADD COLUMN IF NOT EXISTS max_seats INT NOT NULL DEFAULT 1;
ALTER TABLE pro_access ADD COLUMN IF NOT EXISTS school_name TEXT NOT NULL DEFAULT '';
ALTER TABLE pro_orders ADD COLUMN IF NOT EXISTS plan_tier TEXT NOT NULL DEFAULT 'individual';
ALTER TABLE pro_orders ADD COLUMN IF NOT EXISTS max_seats INT NOT NULL DEFAULT 1;
ALTER TABLE pro_orders ADD COLUMN IF NOT EXISTS school_name TEXT NOT NULL DEFAULT '';
ALTER TABLE pro_orders ADD COLUMN IF NOT EXISTS customer_name TEXT NOT NULL DEFAULT '';
ALTER TABLE pro_orders ADD COLUMN IF NOT EXISTS customer_phone TEXT NOT NULL DEFAULT '';

-- PRO Plan Sekolah & pembagian kuota email
CREATE TABLE IF NOT EXISTS school_plans (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    owner_email TEXT NOT NULL UNIQUE,
    school_name TEXT NOT NULL DEFAULT '',
    plan_code TEXT NOT NULL DEFAULT 'school_pro_starter_monthly',
    max_seats INT NOT NULL DEFAULT 15,
    inherit_branding BOOLEAN NOT NULL DEFAULT true,
    expires_on DATE NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS school_plan_members (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    plan_id UUID NOT NULL REFERENCES school_plans(id) ON DELETE CASCADE,
    member_email TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
    added_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (plan_id, member_email)
);
CREATE INDEX IF NOT EXISTS school_plan_members_email_idx ON school_plan_members (member_email);
CREATE INDEX IF NOT EXISTS school_plan_members_plan_idx ON school_plan_members (plan_id, created_at DESC);

-- Chat & Grup Komunikasi E2EE
CREATE TABLE IF NOT EXISTS user_chat_keys (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    email_lower TEXT NOT NULL UNIQUE,
    public_key_jwk JSONB NOT NULL,
    signing_public_key_jwk JSONB NOT NULL,
    encrypted_private_bundle TEXT NOT NULL,
    kdf_salt TEXT NOT NULL,
    kdf_iv TEXT NOT NULL,
    kdf_iterations INT NOT NULL DEFAULT 310000,
    key_version INT NOT NULL DEFAULT 1,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS chat_conversations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    type TEXT NOT NULL CHECK (type IN ('direct', 'group')),
    direct_key TEXT UNIQUE,
    title TEXT NOT NULL DEFAULT '',
    school_plan_id UUID REFERENCES school_plans(id) ON DELETE SET NULL,
    created_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    current_key_version INT NOT NULL DEFAULT 1,
    last_message_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS chat_participants (
    conversation_id UUID NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
    email_lower TEXT NOT NULL,
    user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
    joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    left_at TIMESTAMPTZ,
    last_read_seq BIGINT NOT NULL DEFAULT 0,
    PRIMARY KEY (conversation_id, email_lower)
);
CREATE INDEX IF NOT EXISTS chat_participants_email_idx ON chat_participants (email_lower, left_at);

CREATE TABLE IF NOT EXISTS chat_member_keys (
    conversation_id UUID NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
    email_lower TEXT NOT NULL,
    key_version INT NOT NULL,
    wrapped_room_key TEXT NOT NULL,
    iv TEXT NOT NULL,
    ephemeral_public_key_jwk JSONB NOT NULL,
    wrapped_by_email TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (conversation_id, email_lower, key_version)
);

CREATE TABLE IF NOT EXISTS chat_messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    seq BIGSERIAL UNIQUE NOT NULL,
    conversation_id UUID NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
    sender_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    sender_email TEXT NOT NULL,
    key_version INT NOT NULL,
    ciphertext TEXT NOT NULL,
    iv TEXT NOT NULL,
    aad TEXT NOT NULL,
    signature TEXT NOT NULL,
    reply_to_id UUID REFERENCES chat_messages(id) ON DELETE SET NULL,
    deleted_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS chat_messages_conv_seq_idx ON chat_messages (conversation_id, seq DESC);
CREATE INDEX IF NOT EXISTS chat_messages_seq_idx ON chat_messages (seq DESC);
CREATE INDEX IF NOT EXISTS chat_conversations_last_msg_idx ON chat_conversations (last_message_at DESC NULLS LAST);

CREATE TABLE IF NOT EXISTS chat_contacts (
    owner_email TEXT NOT NULL,
    contact_email TEXT NOT NULL,
    alias TEXT NOT NULL DEFAULT '',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (owner_email, contact_email)
);
CREATE INDEX IF NOT EXISTS chat_contacts_owner_idx ON chat_contacts (owner_email);

ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ;
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

CREATE TABLE IF NOT EXISTS chat_hidden_messages (
    email_lower TEXT NOT NULL,
    conversation_id UUID NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
    message_id UUID NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
    hidden_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (email_lower, message_id)
);
CREATE INDEX IF NOT EXISTS chat_hidden_messages_conv_idx ON chat_hidden_messages (email_lower, conversation_id);

CREATE TABLE IF NOT EXISTS chat_deleted_events (
    id BIGSERIAL PRIMARY KEY,
    conversation_id UUID NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
    message_id UUID NOT NULL,
    deleted_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS chat_deleted_events_conv_idx ON chat_deleted_events (conversation_id, deleted_at DESC);

ALTER TABLE chat_participants ADD COLUMN IF NOT EXISTS last_delivered_seq BIGINT NOT NULL DEFAULT 0;
ALTER TABLE chat_participants ADD COLUMN IF NOT EXISTS typing_until TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ;

CREATE OR REPLACE FUNCTION enforce_school_plan_seat_limit()
RETURNS TRIGGER AS $$
DECLARE
  v_max_seats INT;
  v_used_seats INT;
BEGIN
  SELECT max_seats INTO v_max_seats FROM school_plans WHERE id = NEW.plan_id FOR UPDATE;
  IF v_max_seats IS NULL THEN
    RAISE EXCEPTION 'Paket sekolah tidak ditemukan.';
  END IF;
  SELECT count(*)::int INTO v_used_seats FROM school_plan_members WHERE plan_id = NEW.plan_id;
  IF v_used_seats >= v_max_seats THEN
    RAISE EXCEPTION 'SCHOOL_SEAT_LIMIT_EXCEEDED';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger WHERE tgname = 'school_plan_members_seat_limit_trg'
  ) THEN
    CREATE TRIGGER school_plan_members_seat_limit_trg
      BEFORE INSERT ON school_plan_members
      FOR EACH ROW EXECUTE FUNCTION enforce_school_plan_seat_limit();
  END IF;
END $$;

ALTER TABLE templates ADD COLUMN IF NOT EXISTS curriculum TEXT NOT NULL DEFAULT '';
ALTER TABLE templates ADD COLUMN IF NOT EXISTS education_level TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS templates_taxonomy_idx ON templates (curriculum, education_level, grade_level, subject, status, visibility);

-- API akan mengisi template bawaan (47 template Kurikulum Merdeka) dan mengelola schema_meta otomatis.

-- Promo code applied at checkout.
ALTER TABLE pro_orders ADD COLUMN IF NOT EXISTS promo_code TEXT;
