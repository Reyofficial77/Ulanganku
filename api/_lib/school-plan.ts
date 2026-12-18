import { q } from "./db.js";
import { HttpError } from "./http.js";
import type { SessionUser } from "./session.js";

const TODAY = "(now() AT TIME ZONE 'Asia/Jakarta')::date";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ProSource = "personal" | "school_owner" | "school_member" | null;
export type ProTier = "individual" | "school" | null;

export type SchoolPlanSummary = {
  id: string;
  schoolName: string;
  ownerEmail: string;
  planCode: string;
  maxSeats: number;
  usedSeats: number;
  isOwner: boolean;
  inheritBranding: boolean;
  expiresOn: string;
  daysLeft: number;
};

export type EffectiveProStatus = {
  active: boolean;
  expiresOn: string | null;
  daysLeft: number | null;
  isLifetime: boolean;
  source: ProSource;
  planTier: ProTier;
  schoolPlan: SchoolPlanSummary | null;
  hasPersonalRecord: boolean;
};

export function normalizeEmail(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.trim().toLowerCase();
}

export function assertValidEmail(value: unknown): string {
  const email = normalizeEmail(value);
  if (!email || email.length > 254 || !EMAIL_RE.test(email)) {
    throw new HttpError(400, "Format email tidak valid.");
  }
  return email;
}

function isLifetimeExpiry(expiresOn: string | null): boolean {
  return Boolean(expiresOn && expiresOn >= "2099-01-01");
}

function defaultSeatsForPlanCode(planCode: string): number {
  const code = planCode.toLowerCase();
  if (code.includes("_max_")) return 70;
  if (code.includes("_medium_")) return 35;
  return 15;
}

/**
 * Sinkronkan record school_plans jika pemilik sudah diaktifkan akses PRO sekolah
 * baik lewat kolom pro_access (plan_tier = 'school') maupun lewat pro_orders sekolah (status = 'done').
 */
export async function syncSchoolPlanForOwner(user: SessionUser): Promise<void> {
  const email = normalizeEmail(user.email);
  if (!email) return;

  const [access] = await q(
    `SELECT to_char(expires_on, 'YYYY-MM-DD') AS expires_on,
            (expires_on - ${TODAY})::int AS days_left,
            plan_tier,
            max_seats,
            school_name
       FROM pro_access
      WHERE lower(trim(email)) = $1
      ORDER BY expires_on DESC
      LIMIT 1`,
    [email],
  );

  const [latestSchoolOrder] = await q(
    `SELECT plan_code, plan_tier, max_seats, school_name, duration_days,
            to_char(
              (COALESCE(updated_at, created_at) AT TIME ZONE 'Asia/Jakarta')::date
              + COALESCE(NULLIF(duration_days, 0), CASE WHEN plan_code LIKE '%_yearly' THEN 365 ELSE 30 END),
              'YYYY-MM-DD'
            ) AS order_expires_on,
            (
              ((COALESCE(updated_at, created_at) AT TIME ZONE 'Asia/Jakarta')::date
               + COALESCE(NULLIF(duration_days, 0), CASE WHEN plan_code LIKE '%_yearly' THEN 365 ELSE 30 END))
              - ${TODAY}
            )::int AS order_days_left
       FROM pro_orders
      WHERE (user_id = $1 OR lower(trim(email)) = $2)
        AND status = 'done'
        AND (plan_tier = 'school' OR plan_code LIKE 'school_%')
      ORDER BY updated_at DESC, created_at DESC
      LIMIT 1`,
    [user.id, email],
  );

  const isSchoolAccess = Boolean(access) && Number(access.days_left) >= 0 && access.plan_tier === "school";
  const isActiveSchoolOrder = Boolean(latestSchoolOrder) && Number(latestSchoolOrder.order_days_left) >= 0;
  if (!isSchoolAccess && !isActiveSchoolOrder) return;

  const [existingPlan] = await q(
    "SELECT id, max_seats, school_name, plan_code FROM school_plans WHERE owner_email = $1",
    [email],
  );

  const orderExpiresOn = isActiveSchoolOrder ? String(latestSchoolOrder.order_expires_on) : "";
  const accessExpiresOn = isSchoolAccess ? String(access.expires_on) : "";
  const targetExpiresOn =
    isSchoolAccess && isActiveSchoolOrder
      ? accessExpiresOn > orderExpiresOn
        ? accessExpiresOn
        : orderExpiresOn
      : isSchoolAccess
        ? accessExpiresOn
        : orderExpiresOn;

  const planCode =
    (isActiveSchoolOrder ? String(latestSchoolOrder.plan_code ?? "").trim() : "") ||
    String(existingPlan?.plan_code ?? "").trim() ||
    "school_pro_starter_monthly";

  const maxSeats =
    isSchoolAccess && Number(access.max_seats) > 1
      ? Number(access.max_seats)
      : isActiveSchoolOrder && Number(latestSchoolOrder.max_seats) > 1
        ? Number(latestSchoolOrder.max_seats)
        : existingPlan && Number(existingPlan.max_seats) > 1
          ? Number(existingPlan.max_seats)
          : defaultSeatsForPlanCode(planCode);

  const schoolName =
    (isSchoolAccess ? String(access.school_name ?? "").trim() : "") ||
    (isActiveSchoolOrder ? String(latestSchoolOrder.school_name ?? "").trim() : "") ||
    String(existingPlan?.school_name ?? "").trim();

  await q(
    `INSERT INTO school_plans (owner_user_id, owner_email, school_name, plan_code, max_seats, expires_on)
     VALUES ($1, $2, $3, $4, $5, $6::date)
     ON CONFLICT (owner_email) DO UPDATE
       SET owner_user_id = COALESCE(school_plans.owner_user_id, EXCLUDED.owner_user_id),
           max_seats = GREATEST(1, EXCLUDED.max_seats),
           plan_code = EXCLUDED.plan_code,
           school_name = CASE WHEN school_plans.school_name <> '' THEN school_plans.school_name ELSE EXCLUDED.school_name END,
           expires_on = CASE WHEN $7 THEN EXCLUDED.expires_on ELSE GREATEST(school_plans.expires_on, EXCLUDED.expires_on) END,
           updated_at = now()`,
    [user.id, email, schoolName, planCode, maxSeats, targetExpiresOn, isSchoolAccess],
  );
}

export async function resolveEffectivePro(userId: string, emailHint?: string): Promise<EffectiveProStatus> {
  let email = normalizeEmail(emailHint);
  if (!email) {
    const [u] = await q("SELECT email FROM users WHERE id = $1", [userId]);
    email = normalizeEmail(u?.email);
  }
  if (!email) {
    return {
      active: false,
      expiresOn: null,
      daysLeft: null,
      isLifetime: false,
      source: null,
      planTier: null,
      schoolPlan: null,
      hasPersonalRecord: false,
    };
  }

  const [access] = await q(
    `SELECT to_char(expires_on, 'YYYY-MM-DD') AS expires_on,
            (expires_on - ${TODAY})::int AS days_left,
            plan_tier
       FROM pro_access
      WHERE lower(trim(email)) = $1
      ORDER BY expires_on DESC
      LIMIT 1`,
    [email],
  );

  const personalActive = Boolean(access) && Number(access.days_left) >= 0;
  const personalExpiresOn = access ? (access.expires_on as string) : null;
  const personalDaysLeft = access ? Number(access.days_left) : null;

  const [ownerPlan] = await q(
    `SELECT sp.id, sp.school_name, sp.owner_email, sp.plan_code, sp.max_seats, sp.inherit_branding,
            to_char(sp.expires_on, 'YYYY-MM-DD') AS expires_on,
            (sp.expires_on - ${TODAY})::int AS days_left,
            (SELECT count(*)::int FROM school_plan_members m WHERE m.plan_id = sp.id) AS used_seats
       FROM school_plans sp
      WHERE sp.owner_email = $1
      LIMIT 1`,
    [email],
  );

  const ownerPlanActive = Boolean(ownerPlan) && Number(ownerPlan.days_left) >= 0;

  const [memberPlan] = await q(
    `SELECT sp.id, sp.school_name, sp.owner_email, sp.plan_code, sp.max_seats, sp.inherit_branding,
            to_char(sp.expires_on, 'YYYY-MM-DD') AS expires_on,
            (sp.expires_on - ${TODAY})::int AS days_left,
            (SELECT count(*)::int FROM school_plan_members m2 WHERE m2.plan_id = sp.id) AS used_seats
       FROM school_plan_members m
       JOIN school_plans sp ON sp.id = m.plan_id
      WHERE m.member_email = $1 AND sp.expires_on >= ${TODAY}
      ORDER BY sp.expires_on DESC
      LIMIT 1`,
    [email],
  );

  const schoolRow = ownerPlanActive ? ownerPlan : memberPlan ?? null;
  const isOwner = Boolean(ownerPlanActive);

  if (ownerPlanActive || (personalActive && access?.plan_tier === "school")) {
    const exp = ownerPlanActive ? (ownerPlan.expires_on as string) : personalExpiresOn;
    const days = ownerPlanActive ? Number(ownerPlan.days_left) : personalDaysLeft;
    return {
      active: true,
      expiresOn: exp,
      daysLeft: days,
      isLifetime: isLifetimeExpiry(exp),
      source: "school_owner",
      planTier: "school",
      hasPersonalRecord: Boolean(access),
      schoolPlan: ownerPlan
        ? {
            id: String(ownerPlan.id),
            schoolName: String(ownerPlan.school_name ?? ""),
            ownerEmail: String(ownerPlan.owner_email),
            planCode: String(ownerPlan.plan_code ?? ""),
            maxSeats: Number(ownerPlan.max_seats),
            usedSeats: Number(ownerPlan.used_seats ?? 0),
            isOwner: true,
            inheritBranding: Boolean(ownerPlan.inherit_branding),
            expiresOn: String(ownerPlan.expires_on),
            daysLeft: Number(ownerPlan.days_left),
          }
        : null,
    };
  }

  if (schoolRow) {
    const schoolExp = String(schoolRow.expires_on);
    const schoolDays = Number(schoolRow.days_left);
    const usePersonalExpiry = Boolean(personalActive && personalExpiresOn && personalExpiresOn > schoolExp);
    const effectiveExp = usePersonalExpiry ? personalExpiresOn : schoolExp;
    const effectiveDays = usePersonalExpiry ? personalDaysLeft : schoolDays;
    return {
      active: true,
      expiresOn: effectiveExp,
      daysLeft: effectiveDays,
      isLifetime: isLifetimeExpiry(effectiveExp),
      source: isOwner ? "school_owner" : "school_member",
      planTier: "school",
      hasPersonalRecord: Boolean(access),
      schoolPlan: {
        id: String(schoolRow.id),
        schoolName: String(schoolRow.school_name ?? ""),
        ownerEmail: String(schoolRow.owner_email),
        planCode: String(schoolRow.plan_code ?? ""),
        maxSeats: Number(schoolRow.max_seats),
        usedSeats: Number(schoolRow.used_seats ?? 0),
        isOwner,
        inheritBranding: Boolean(schoolRow.inherit_branding),
        expiresOn: schoolExp,
        daysLeft: schoolDays,
      },
    };
  }

  return {
    active: personalActive,
    expiresOn: personalExpiresOn,
    daysLeft: personalDaysLeft,
    isLifetime: personalActive && isLifetimeExpiry(personalExpiresOn),
    source: personalActive ? "personal" : null,
    planTier: personalActive ? "individual" : null,
    schoolPlan: null,
    hasPersonalRecord: Boolean(access),
  };
}

export async function hasActiveSchoolPlanAccess(
  user: SessionUser,
): Promise<{ allowed: boolean; planId: string | null; isOwner: boolean }> {
  await syncSchoolPlanForOwner(user);
  const status = await resolveEffectivePro(user.id, user.email);
  return {
    allowed: status.active && status.planTier === "school",
    planId: status.schoolPlan?.id ?? null,
    isOwner: Boolean(status.schoolPlan?.isOwner),
  };
}

/** Jika anggota sekolah belum mengatur branding pribadi, warisi branding pemilik sekolah bila diizinkan. */
export async function getInheritedSchoolBranding(user: SessionUser): Promise<{
  accent: string | null;
  schoolName: string;
  logoUrl: string | null;
  inheritedFromSchool: boolean;
} | null> {
  const email = normalizeEmail(user.email);
  if (!email) return null;
  const [row] = await q(
    `SELECT b.accent, b.school_name AS brand_school_name, b.logo_url, sp.school_name AS plan_school_name
       FROM school_plan_members m
       JOIN school_plans sp ON sp.id = m.plan_id
       LEFT JOIN users ou ON lower(ou.email) = sp.owner_email
       LEFT JOIN pro_branding b ON b.user_id = COALESCE(sp.owner_user_id, ou.id)
      WHERE m.member_email = $1
        AND sp.expires_on >= ${TODAY}
        AND sp.inherit_branding = true
      ORDER BY sp.expires_on DESC
      LIMIT 1`,
    [email],
  );
  if (!row) return null;
  const schoolName = String(row.brand_school_name ?? "").trim() || String(row.plan_school_name ?? "").trim();
  return {
    accent: (row.accent as string | null) ?? null,
    schoolName,
    logoUrl: (row.logo_url as string | null) ?? null,
    inheritedFromSchool: true,
  };
}

export async function getSchoolPlanDashboard(user: SessionUser) {
  await syncSchoolPlanForOwner(user);
  const status = await resolveEffectivePro(user.id, user.email);
  const plan = status.schoolPlan;
  if (!plan) {
    return {
      active: false,
      isOwner: false,
      plan: null,
      members: [],
    };
  }

  const memberRows = await q(
    `SELECT m.id,
            m.member_email,
            m.role,
            m.created_at,
            u.id AS user_id,
            u.name AS user_name,
            u.picture AS user_picture,
            (k.user_id IS NOT NULL) AS e2ee_ready
       FROM school_plan_members m
       LEFT JOIN users u ON lower(u.email) = m.member_email
       LEFT JOIN user_chat_keys k ON k.email_lower = m.member_email
      WHERE m.plan_id = $1
      ORDER BY m.created_at DESC`,
    [plan.id],
  );

  return {
    active: true,
    isOwner: plan.isOwner,
    plan,
    members: memberRows.map((row) => ({
      id: plan.isOwner ? String(row.id) : "",
      email: String(row.member_email),
      role: row.role === "admin" ? "admin" : "member",
      registered: plan.isOwner ? Boolean(row.user_id) : false,
      name: row.user_name ? String(row.user_name) : null,
      picture: row.user_picture ? String(row.user_picture) : null,
      e2eeReady: Boolean(row.e2ee_ready),
      createdAt: plan.isOwner ? String(row.created_at) : "",
    })),
  };
}

export async function updateSchoolPlanSettings(user: SessionUser, body: Record<string, any>) {
  await syncSchoolPlanForOwner(user);
  const email = normalizeEmail(user.email);
  const [plan] = await q(
    `SELECT id FROM school_plans WHERE owner_email = $1 AND expires_on >= ${TODAY}`,
    [email],
  );
  if (!plan) throw new HttpError(403, "Hanya pemilik Pro Plan Sekolah aktif yang dapat mengubah pengaturan ini.");

  const schoolName =
    typeof body.schoolName === "string" ? body.schoolName.trim().replace(/\s+/g, " ").slice(0, 60) : "";
  const inheritBranding = body.inheritBranding === undefined ? true : Boolean(body.inheritBranding);

  await q(
    `UPDATE school_plans
        SET school_name = $2,
            inherit_branding = $3,
            owner_user_id = COALESCE(owner_user_id, $4),
            updated_at = now()
      WHERE id = $1`,
    [plan.id, schoolName, inheritBranding, user.id],
  );

  return getSchoolPlanDashboard(user);
}

export async function addSchoolMembers(user: SessionUser, body: Record<string, any>) {
  await syncSchoolPlanForOwner(user);
  const ownerEmail = normalizeEmail(user.email);
  const [plan] = await q(
    `SELECT id, max_seats FROM school_plans WHERE owner_email = $1 AND expires_on >= ${TODAY}`,
    [ownerEmail],
  );
  if (!plan) throw new HttpError(403, "Hanya pemilik Pro Plan Sekolah aktif yang dapat membagikan akses email.");

  const rawList: unknown[] = Array.isArray(body.emails)
    ? body.emails
    : typeof body.emails === "string"
      ? body.emails.split(/[\s,;]+/)
      : body.email !== undefined
        ? [body.email]
        : [];

  const cleaned = [...new Set(rawList.map(normalizeEmail).filter(Boolean))];
  if (cleaned.length === 0) throw new HttpError(400, "Masukkan minimal satu alamat email.");
  if (cleaned.length > 70) throw new HttpError(400, "Maksimal menambahkan 70 email sekaligus.");

  const validEmails: string[] = [];
  for (const candidate of cleaned) {
    if (candidate === ownerEmail) {
      throw new HttpError(400, "Email pemilik paket tidak perlu ditambahkan sebagai anggota.");
    }
    validEmails.push(assertValidEmail(candidate));
  }

  const existingRows = await q("SELECT member_email FROM school_plan_members WHERE plan_id = $1", [plan.id]);
  const existingSet = new Set(existingRows.map((r) => String(r.member_email).toLowerCase()));
  const toInsert = validEmails.filter((email) => !existingSet.has(email));

  if (toInsert.length === 0) {
    throw new HttpError(409, "Semua email yang dimasukkan sudah terdaftar di paket sekolah ini.");
  }

  let inserted: Array<{ id: string; member_email: string }> = [];
  try {
    inserted = await q<{ id: string; member_email: string }>(
      `WITH plan_lock AS (
         SELECT id, max_seats
           FROM school_plans
          WHERE id = $1
          FOR UPDATE
       ),
       existing AS (
         SELECT count(*)::int AS cnt
           FROM school_plan_members
          WHERE plan_id = $1
       ),
       incoming AS (
         SELECT DISTINCT m AS member_email
           FROM unnest($2::text[]) AS m
          WHERE NOT EXISTS (
            SELECT 1 FROM school_plan_members cur
             WHERE cur.plan_id = $1 AND cur.member_email = m
          )
       )
       INSERT INTO school_plan_members (plan_id, member_email, role, added_by_user_id)
       SELECT $1, i.member_email, 'member', $3
         FROM incoming i, plan_lock p, existing e
        WHERE (SELECT count(*) FROM incoming) > 0
          AND e.cnt + (SELECT count(*) FROM incoming) <= p.max_seats
       ON CONFLICT (plan_id, member_email) DO NOTHING
       RETURNING id, member_email`,
      [plan.id, toInsert, user.id],
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err ?? "");
    if (!msg.includes("SCHOOL_SEAT_LIMIT_EXCEEDED")) {
      throw err;
    }
  }

  if (inserted.length === 0) {
    const [fresh] = await q(
      `SELECT sp.max_seats, (SELECT count(*)::int FROM school_plan_members m WHERE m.plan_id = sp.id) AS used
         FROM school_plans sp WHERE sp.id = $1`,
      [plan.id],
    );
    const maxSeats = Number(fresh?.max_seats ?? plan.max_seats);
    const usedSeats = Number(fresh?.used ?? existingSet.size);
    const remaining = Math.max(0, maxSeats - usedSeats);
    throw new HttpError(
      400,
      remaining === 0
        ? `Kuota email sekolah (${maxSeats} kursi) sudah penuh. Hapus anggota lama atau upgrade paket.`
        : `Sisa kuota email tinggal ${remaining} kursi (mencoba menambah ${toInsert.length} email).`,
    );
  }

  return getSchoolPlanDashboard(user);
}

export async function removeSchoolMember(user: SessionUser, memberId: string) {
  if (!UUID_RE.test(memberId)) throw new HttpError(404, "Anggota tidak ditemukan.");
  await syncSchoolPlanForOwner(user);
  const ownerEmail = normalizeEmail(user.email);
  const [plan] = await q(
    `SELECT id FROM school_plans WHERE owner_email = $1 AND expires_on >= ${TODAY}`,
    [ownerEmail],
  );
  if (!plan) throw new HttpError(403, "Hanya pemilik Pro Plan Sekolah aktif yang dapat mencabut akses.");

  const removed = await q(
    "DELETE FROM school_plan_members WHERE id = $1 AND plan_id = $2 RETURNING id",
    [memberId, plan.id],
  );
  if (!removed[0]) throw new HttpError(404, "Anggota tidak ditemukan pada paket sekolah ini.");

  return getSchoolPlanDashboard(user);
}
