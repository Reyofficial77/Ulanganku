-- Run once on the dedicated AI database. No application database tables are altered.
-- The transaction prevents a failed run from leaving a partial AI schema.
BEGIN;
CREATE TABLE IF NOT EXISTS ai_schema_version (
  component text PRIMARY KEY, version integer NOT NULL CHECK (version > 0), applied_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS ai_mcp_daily_usage (
  user_id text NOT NULL, period_start date NOT NULL, calls integer NOT NULL DEFAULT 0 CHECK (calls >= 0),
  PRIMARY KEY (user_id, period_start)
);
CREATE TABLE IF NOT EXISTS ai_wallets (
  user_id text PRIMARY KEY, period_start date NOT NULL, daily_used numeric(20,6) NOT NULL DEFAULT 0, daily_limit numeric(20,6) NOT NULL DEFAULT 1000, wallet_epoch bigint NOT NULL DEFAULT 0,
  paid_balance numeric(20,6) NOT NULL DEFAULT 0 CHECK (paid_balance >= 0)
);
CREATE TABLE IF NOT EXISTS ai_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id text NOT NULL, title text NOT NULL DEFAULT 'Percakapan baru',
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_sessions_owner_idx ON ai_sessions(user_id, updated_at DESC);
CREATE TABLE IF NOT EXISTS ai_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seq bigint GENERATED ALWAYS AS IDENTITY, session_id uuid NOT NULL REFERENCES ai_sessions(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('user','assistant')), content text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_messages_session_idx ON ai_messages(session_id, created_at);
CREATE TABLE IF NOT EXISTS ai_model_prices (
  model text PRIMARY KEY, input_usd_per_million numeric(20,10) NOT NULL CHECK (input_usd_per_million >= 0),
  output_usd_per_million numeric(20,10) NOT NULL CHECK (output_usd_per_million >= 0),
  usd_per_credit numeric(20,10) NOT NULL CHECK (usd_per_credit > 0),
  enabled boolean NOT NULL DEFAULT false, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS ai_usage_logs (
  id uuid PRIMARY KEY, user_id text NOT NULL, session_id uuid NOT NULL, model text NOT NULL,
  reserved numeric(20,6) NOT NULL, daily_reserved numeric(20,6) NOT NULL, paid_reserved numeric(20,6) NOT NULL,
  period_start date NOT NULL, status text NOT NULL CHECK (status IN ('reserved','done','failed')),
  charged numeric(20,6) NOT NULL DEFAULT 0, cost_usd numeric(24,12), input_tokens bigint, output_tokens bigint,
  price_snapshot jsonb NOT NULL, request_hash text, response_text text, wallet_epoch bigint, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS ai_credit_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id text NOT NULL, delta numeric(20,6) NOT NULL,
  reference text NOT NULL UNIQUE, kind text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE OR REPLACE FUNCTION ai_sync_wallet(p_user text,p_limit numeric) RETURNS void LANGUAGE plpgsql AS $$
DECLARE w ai_wallets%ROWTYPE; d date:=((now() AT TIME ZONE 'Asia/Jakarta')-interval '6 hours')::date;
BEGIN
 INSERT INTO ai_wallets(user_id,period_start,daily_limit) VALUES(p_user,d,p_limit) ON CONFLICT DO NOTHING;
 SELECT * INTO w FROM ai_wallets WHERE user_id=p_user FOR UPDATE;
 UPDATE ai_wallets SET period_start=d,daily_limit=p_limit,
   wallet_epoch=CASE WHEN w.period_start<>d OR w.daily_limit>p_limit THEN w.wallet_epoch+1 ELSE w.wallet_epoch END,
   daily_used=CASE WHEN w.period_start<>d OR w.daily_limit>p_limit THEN 0 ELSE w.daily_used END
   WHERE user_id=p_user;
END $$;

-- Reserve against one locked wallet. Periods begin at 06:00 Asia/Jakarta.
CREATE OR REPLACE FUNCTION ai_reserve(p_id uuid, p_user text, p_session uuid, p_model text,
  p_limit numeric, p_amount numeric, p_price jsonb, p_hash text) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE w ai_wallets%ROWTYPE; d date := ((now() AT TIME ZONE 'Asia/Jakarta') - interval '6 hours')::date;
  daily_part numeric; paid_part numeric;
BEGIN
  IF p_amount <= 0 OR p_limit < 0 THEN RETURN false; END IF;
  INSERT INTO ai_wallets(user_id, period_start) VALUES (p_user,d) ON CONFLICT DO NOTHING;
  SELECT * INTO w FROM ai_wallets WHERE user_id=p_user FOR UPDATE;
  IF w.period_start <> d THEN
    UPDATE ai_wallets SET period_start=d, daily_used=0 WHERE user_id=p_user;
    w.daily_used := 0;
  END IF;
  IF greatest(0,p_limit-w.daily_used)+w.paid_balance < p_amount THEN RETURN false; END IF;
  daily_part := least(greatest(0,p_limit-w.daily_used),p_amount);
  paid_part := p_amount-daily_part;
  INSERT INTO ai_usage_logs(id,user_id,session_id,model,reserved,daily_reserved,paid_reserved,period_start,status,price_snapshot,request_hash,wallet_epoch)
    VALUES(p_id,p_user,p_session,p_model,p_amount,daily_part,paid_part,d,'reserved',p_price,p_hash,w.wallet_epoch);
  UPDATE ai_wallets SET daily_used=daily_used+daily_part, paid_balance=paid_balance-paid_part WHERE user_id=p_user;
  RETURN true;
END $$;

CREATE OR REPLACE FUNCTION ai_settle(p_id uuid, p_charge numeric, p_cost numeric, p_input bigint, p_output bigint, p_ok boolean)
RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE u ai_usage_logs%ROWTYPE; refund numeric; paid_refund numeric; daily_refund numeric;
BEGIN
  SELECT * INTO u FROM ai_usage_logs WHERE id=p_id FOR UPDATE;
  IF NOT FOUND OR u.status <> 'reserved' THEN RETURN false; END IF;
  PERFORM 1 FROM ai_wallets WHERE user_id=u.user_id FOR UPDATE;
  p_charge := least(u.reserved,greatest(0,p_charge));
  refund := u.reserved-p_charge;
  paid_refund := least(refund,u.paid_reserved);
  daily_refund := refund-paid_refund;
  UPDATE ai_wallets SET paid_balance=paid_balance+paid_refund,
    daily_used=CASE WHEN period_start=u.period_start AND wallet_epoch=u.wallet_epoch THEN greatest(0,daily_used-daily_refund) ELSE daily_used END
    WHERE user_id=u.user_id;
  UPDATE ai_usage_logs SET charged=p_charge,cost_usd=p_cost,input_tokens=p_input,output_tokens=p_output,
    status=CASE WHEN p_ok THEN 'done' ELSE 'failed' END WHERE id=p_id;
  INSERT INTO ai_credit_transactions(user_id,delta,reference,kind)
    VALUES(u.user_id,-p_charge,'usage:'||p_id::text,'usage') ON CONFLICT(reference) DO NOTHING;
  RETURN true;
END $$;

CREATE TABLE IF NOT EXISTS ai_topup_plans (
  code text PRIMARY KEY, label text NOT NULL, credits numeric(20,6) NOT NULL CHECK (credits>0),
  price_idr bigint CHECK (price_idr>0), enabled boolean NOT NULL DEFAULT false
);
INSERT INTO ai_topup_plans(code,label,credits) VALUES
 ('starter','AI Starter',10000),('plus','AI Plus',30000),('max','AI Max',75000)
 ON CONFLICT(code) DO NOTHING;
CREATE TABLE IF NOT EXISTS ai_topup_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id text NOT NULL, email text NOT NULL,
  school_id text, plan_code text NOT NULL REFERENCES ai_topup_plans(code),
  credits numeric(20,6) NOT NULL CHECK (credits>0), price_idr bigint NOT NULL CHECK (price_idr>0),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','confirmed','cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(), confirmed_at timestamptz, confirmed_by text
);
CREATE TABLE IF NOT EXISTS ai_school_pools (
  school_id text PRIMARY KEY, balance numeric(20,6) NOT NULL DEFAULT 0 CHECK (balance>=0)
);
CREATE TABLE IF NOT EXISTS ai_school_allocations (
  school_id text NOT NULL, user_id text NOT NULL, balance numeric(20,6) NOT NULL DEFAULT 0 CHECK (balance>=0),
  PRIMARY KEY (school_id,user_id)
);
CREATE TABLE IF NOT EXISTS ai_school_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), school_id text NOT NULL, user_id text NOT NULL,
  actor_id text NOT NULL, delta numeric(20,6) NOT NULL, reference text UNIQUE NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE ai_usage_logs ADD COLUMN IF NOT EXISTS school_id text;

-- Called only by the authenticated admin panel after checking payment.
CREATE OR REPLACE FUNCTION ai_confirm_topup(p_id uuid, p_actor text) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE o ai_topup_orders%ROWTYPE;
BEGIN
 SELECT * INTO o FROM ai_topup_orders WHERE id=p_id FOR UPDATE;
 IF NOT FOUND OR o.status<>'pending' THEN RETURN false; END IF;
 IF o.school_id IS NULL THEN
   INSERT INTO ai_wallets(user_id,period_start,paid_balance)
     VALUES(o.user_id,((now() AT TIME ZONE 'Asia/Jakarta')-interval '6 hours')::date,o.credits)
     ON CONFLICT(user_id) DO UPDATE SET paid_balance=ai_wallets.paid_balance+EXCLUDED.paid_balance;
   INSERT INTO ai_credit_transactions(user_id,delta,reference,kind)
     VALUES(o.user_id,o.credits,'topup:'||o.id::text,'topup');
 ELSE
   INSERT INTO ai_school_pools(school_id,balance) VALUES(o.school_id,o.credits)
     ON CONFLICT(school_id) DO UPDATE SET balance=ai_school_pools.balance+EXCLUDED.balance;
   INSERT INTO ai_school_events(school_id,user_id,actor_id,delta,reference)
     VALUES(o.school_id,o.user_id,p_actor,o.credits,'topup:'||o.id::text);
 END IF;
 UPDATE ai_topup_orders SET status='confirmed',confirmed_at=now(),confirmed_by=p_actor WHERE id=p_id;
 RETURN true;
END $$;

-- Positive delta allocates from pool, negative delta returns unused allocation.
CREATE OR REPLACE FUNCTION ai_allocate_school(p_school text,p_user text,p_actor text,p_delta numeric)
RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE pool numeric; member_balance numeric;
BEGIN
 IF p_delta=0 OR abs(p_delta)>100000000 THEN RETURN false; END IF;
 INSERT INTO ai_school_pools(school_id) VALUES(p_school) ON CONFLICT DO NOTHING;
 SELECT balance INTO pool FROM ai_school_pools WHERE school_id=p_school FOR UPDATE;
 INSERT INTO ai_school_allocations(school_id,user_id) VALUES(p_school,p_user) ON CONFLICT DO NOTHING;
 SELECT balance INTO member_balance FROM ai_school_allocations WHERE school_id=p_school AND user_id=p_user FOR UPDATE;
 IF pool-p_delta<0 OR member_balance+p_delta<0 THEN RETURN false; END IF;
 UPDATE ai_school_pools SET balance=balance-p_delta WHERE school_id=p_school;
 UPDATE ai_school_allocations SET balance=balance+p_delta WHERE school_id=p_school AND user_id=p_user;
 INSERT INTO ai_school_events(school_id,user_id,actor_id,delta,reference)
   VALUES(p_school,p_user,p_actor,p_delta,'allocation:'||gen_random_uuid()::text);
 RETURN true;
END $$;

CREATE OR REPLACE FUNCTION ai_reserve_school(p_id uuid,p_user text,p_session uuid,p_model text,
 p_school text,p_amount numeric,p_price jsonb,p_hash text) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE school_balance numeric; personal_balance numeric; school_part numeric; personal_part numeric;
BEGIN
 IF p_amount<=0 THEN RETURN false; END IF;
 PERFORM 1 FROM ai_sessions WHERE id=p_session AND user_id=p_user FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 INSERT INTO ai_school_allocations(school_id,user_id) VALUES(p_school,p_user) ON CONFLICT DO NOTHING;
 SELECT balance INTO school_balance FROM ai_school_allocations WHERE school_id=p_school AND user_id=p_user FOR UPDATE;
 INSERT INTO ai_wallets(user_id,period_start) VALUES(p_user,((now() AT TIME ZONE 'Asia/Jakarta')-interval '6 hours')::date) ON CONFLICT DO NOTHING;
 SELECT paid_balance INTO personal_balance FROM ai_wallets WHERE user_id=p_user FOR UPDATE;
 IF school_balance+personal_balance<p_amount THEN RETURN false; END IF;
 school_part:=least(school_balance,p_amount); personal_part:=p_amount-school_part;
 UPDATE ai_school_allocations SET balance=balance-school_part WHERE school_id=p_school AND user_id=p_user;
 UPDATE ai_wallets SET paid_balance=paid_balance-personal_part WHERE user_id=p_user;
 INSERT INTO ai_usage_logs(id,user_id,session_id,model,reserved,daily_reserved,paid_reserved,period_start,status,price_snapshot,school_id,request_hash)
 VALUES(p_id,p_user,p_session,p_model,p_amount,school_part,personal_part,((now() AT TIME ZONE 'Asia/Jakarta')-interval '6 hours')::date,'reserved',p_price,p_school,p_hash);
 RETURN true;
END $$;

CREATE OR REPLACE FUNCTION ai_settle_school(p_id uuid,p_charge numeric,p_cost numeric,p_input bigint,p_output bigint,p_ok boolean)
RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE u ai_usage_logs%ROWTYPE; charge numeric; refund numeric; personal_refund numeric; school_refund numeric;
BEGIN
 SELECT * INTO u FROM ai_usage_logs WHERE id=p_id FOR UPDATE;
 IF NOT FOUND OR u.status<>'reserved' OR u.school_id IS NULL THEN RETURN false; END IF;
 charge:=least(u.reserved,greatest(0,p_charge)); refund:=u.reserved-charge;
 personal_refund:=least(refund,u.paid_reserved); school_refund:=refund-personal_refund;
 UPDATE ai_school_allocations SET balance=balance+school_refund WHERE school_id=u.school_id AND user_id=u.user_id;
 UPDATE ai_wallets SET paid_balance=paid_balance+personal_refund WHERE user_id=u.user_id;
 UPDATE ai_usage_logs SET charged=charge,cost_usd=p_cost,input_tokens=p_input,output_tokens=p_output,
   status=CASE WHEN p_ok THEN 'done' ELSE 'failed' END WHERE id=p_id;
 INSERT INTO ai_school_events(school_id,user_id,actor_id,delta,reference)
   VALUES(u.school_id,u.user_id,u.user_id,-(u.daily_reserved-school_refund),'usage:'||p_id::text);
 IF u.paid_reserved-personal_refund>0 THEN
   INSERT INTO ai_credit_transactions(user_id,delta,reference,kind)
    VALUES(u.user_id,-(u.paid_reserved-personal_refund),'usage:'||p_id::text,'usage');
 END IF;
 RETURN true;
END $$;

CREATE TABLE IF NOT EXISTS ai_billing_settings (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  idr_per_credit numeric(20,6) CHECK (idr_per_credit>0)
);
INSERT INTO ai_billing_settings(singleton) VALUES(true) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS pro_conversion_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id text NOT NULL, email text NOT NULL,
  original_order_id text NOT NULL UNIQUE, original_plan text NOT NULL,
  original_price_idr bigint NOT NULL CHECK (original_price_idr>0), school_id text NOT NULL,
  transferred_at timestamptz NOT NULL DEFAULT now(), claim_deadline timestamptz NOT NULL DEFAULT (now()+interval '7 days'),
  status text NOT NULL DEFAULT 'awaiting_choice' CHECK (status IN ('awaiting_choice','refund_requested','credit_done','refunded','rejected')),
  refund_idr bigint, credit_amount numeric(20,6), resolved_at timestamptz, resolved_by text
);
CREATE OR REPLACE FUNCTION ai_choose_conversion(p_id uuid,p_user text,p_choice text) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE c pro_conversion_claims%ROWTYPE; rate numeric; amount numeric;
BEGIN
 SELECT * INTO c FROM pro_conversion_claims WHERE id=p_id AND user_id=p_user FOR UPDATE;
 IF NOT FOUND OR c.status<>'awaiting_choice' THEN RETURN false; END IF;
 IF p_choice='refund' THEN
   IF now()>c.claim_deadline THEN RETURN false; END IF;
   UPDATE pro_conversion_claims SET status='refund_requested',refund_idr=floor(c.original_price_idr*0.65),
     resolved_at=now(),resolved_by=p_user WHERE id=p_id;
 ELSIF p_choice='credit' THEN
   SELECT idr_per_credit INTO rate FROM ai_billing_settings WHERE singleton=true;
   IF rate IS NULL OR rate<=0 THEN RETURN false; END IF;
   amount:=round(c.original_price_idr/rate,6);
   IF amount<=0 THEN RETURN false; END IF;
   INSERT INTO ai_wallets(user_id,period_start,paid_balance)
     VALUES(p_user,((now() AT TIME ZONE 'Asia/Jakarta')-interval '6 hours')::date,amount)
     ON CONFLICT(user_id) DO UPDATE SET paid_balance=ai_wallets.paid_balance+EXCLUDED.paid_balance;
   INSERT INTO ai_credit_transactions(user_id,delta,reference,kind)
     VALUES(p_user,amount,'conversion:'||p_id::text,'pro_conversion');
   UPDATE pro_conversion_claims SET status='credit_done',credit_amount=amount,resolved_at=now(),resolved_by=p_user WHERE id=p_id;
 ELSE RETURN false;
 END IF;
 RETURN true;
END $$;

CREATE OR REPLACE FUNCTION ai_complete_message(p_id uuid,p_charge numeric,p_cost numeric,p_input bigint,p_output bigint,
 p_content text,p_answer text) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE u ai_usage_logs%ROWTYPE; ok boolean;
BEGIN
 SELECT * INTO u FROM ai_usage_logs WHERE id=p_id;
 IF NOT FOUND THEN RETURN false; END IF;
 PERFORM 1 FROM ai_sessions WHERE id=u.session_id AND user_id=u.user_id FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 IF u.school_id IS NULL THEN
   ok:=ai_settle(p_id,p_charge,p_cost,p_input,p_output,true);
 ELSE
   ok:=ai_settle_school(p_id,p_charge,p_cost,p_input,p_output,true);
 END IF;
 IF NOT ok THEN RETURN false; END IF;
 INSERT INTO ai_messages(session_id,role,content) VALUES(u.session_id,'user',p_content),(u.session_id,'assistant',p_answer);
 UPDATE ai_sessions SET title=CASE WHEN title='Percakapan baru' THEN left(p_content,60) ELSE title END,
   updated_at=now() WHERE id=u.session_id;
 UPDATE ai_usage_logs SET response_text=p_answer WHERE id=p_id;
 RETURN true;
END $$;

INSERT INTO ai_schema_version(component,version) VALUES('ai',1)
ON CONFLICT(component) DO UPDATE SET version=EXCLUDED.version, applied_at=now();
COMMIT;
