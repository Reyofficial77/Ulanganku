import type { VercelResponse } from "@vercel/node";
import { q } from "./db.js";
import { HttpError } from "./http.js";
import { assertDistributedRateLimit } from "./rate-limit.js";
import { assertValidEmail, hasActiveSchoolPlanAccess, normalizeEmail } from "./school-plan.js";
import type { SessionUser } from "./session.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_CIPHERTEXT_CHARS = 24_000;
const MAX_BUNDLE_CHARS = 16_000;
const MAX_GROUP_MEMBERS = 100;
const MAX_GROUP_TITLE = 80;
const MAX_CONTACT_ALIAS = 60;
const MAX_DELETE_FOR_EVERYONE = 3;
const EDIT_WINDOW_MS = 15 * 60 * 1000;

function cleanAlias(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw.trim().replace(/\s+/g, " ").slice(0, MAX_CONTACT_ALIAS);
}

async function upsertChatContactAlias(ownerEmail: string, contactEmail: string, alias: string) {
  if (!alias) {
    await q("DELETE FROM chat_contacts WHERE owner_email = $1 AND contact_email = $2", [ownerEmail, contactEmail]);
    return;
  }
  await q(
    `INSERT INTO chat_contacts (owner_email, contact_email, alias, updated_at)
     VALUES ($1, $2, $3, now())
     ON CONFLICT (owner_email, contact_email) DO UPDATE
       SET alias = EXCLUDED.alias,
           updated_at = now()`,
    [ownerEmail, contactEmail, alias],
  );
}

export async function saveContactAlias(user: SessionUser, body: Record<string, any>) {
  const myEmail = normalizeEmail(user.email);
  const contactEmail = assertValidEmail(body.email);
  if (contactEmail === myEmail) {
    throw new HttpError(400, "Tidak dapat mengatur alias untuk email sendiri.");
  }
  const alias = cleanAlias(body.alias);
  await upsertChatContactAlias(myEmail, contactEmail, alias);
  return { ok: true, email: contactEmail, alias: alias || null };
}

type WrappedKeyInput = {
  email: string;
  keyVersion: number;
  wrappedRoomKey: string;
  iv: string;
  ephemeralPublicKeyJwk: Record<string, unknown>;
};

function assertUuid(id: string, label = "Data"): string {
  if (!UUID_RE.test(id)) throw new HttpError(404, `${label} tidak ditemukan.`);
  return id.toLowerCase();
}

const BASE64URL_COORD_RE = /^[A-Za-z0-9_-]{43}$/;

function sanitizeEcPublicJwk(value: unknown, expectedUsage?: "ecdh" | "ecdsa"): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const jwk = value as Record<string, unknown>;
  if (jwk.kty !== "EC" || jwk.crv !== "P-256") return null;
  if (typeof jwk.x !== "string" || typeof jwk.y !== "string") return null;
  if (!BASE64URL_COORD_RE.test(jwk.x) || !BASE64URL_COORD_RE.test(jwk.y)) return null;
  // Kunci publik tidak boleh mengandung komponen privat "d".
  if ("d" in jwk && jwk.d !== undefined) return null;
  if (expectedUsage === "ecdsa" && jwk.key_ops && Array.isArray(jwk.key_ops) && !jwk.key_ops.includes("verify")) {
    return null;
  }
  return {
    kty: "EC",
    crv: "P-256",
    x: jwk.x,
    y: jwk.y,
    ext: true,
    ...(expectedUsage === "ecdsa" ? { key_ops: ["verify"] } : {}),
  };
}

function cleanShortString(value: unknown, maxLen: number, fieldName: string): string {
  if (typeof value !== "string") throw new HttpError(400, `${fieldName} tidak valid.`);
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > maxLen) throw new HttpError(400, `${fieldName} tidak valid.`);
  return trimmed;
}

function parseWrappedKeys(raw: unknown, allowedEmails?: Set<string>): WrappedKeyInput[] {
  if (!Array.isArray(raw)) return [];
  const out: WrappedKeyInput[] = [];
  const seen = new Set<string>();
  const capped = raw.slice(0, MAX_GROUP_MEMBERS);
  for (const item of capped) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const email = assertValidEmail(rec.email);
    if (allowedEmails && !allowedEmails.has(email)) continue;
    const keyVersion = Number(rec.keyVersion);
    if (!Number.isInteger(keyVersion) || keyVersion < 1 || keyVersion > 10000) {
      throw new HttpError(400, "Versi kunci percakapan tidak valid.");
    }
    const dedupKey = `${email}|${keyVersion}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);
    const wrappedRoomKey = cleanShortString(rec.wrappedRoomKey, 1024, "Kunci terenkripsi");
    const iv = cleanShortString(rec.iv, 128, "IV kunci");
    const sanitizedEphemeral = sanitizeEcPublicJwk(rec.ephemeralPublicKeyJwk, "ecdh");
    if (!sanitizedEphemeral) {
      throw new HttpError(400, "Kunci publik ephemeral tidak valid.");
    }
    out.push({
      email,
      keyVersion,
      wrappedRoomKey,
      iv,
      ephemeralPublicKeyJwk: sanitizedEphemeral,
    });
  }
  return out;
}

async function bulkInsertMemberKeys(convId: string, wrappedKeys: WrappedKeyInput[], wrappedByEmail: string): Promise<number> {
  if (wrappedKeys.length === 0) return 0;
  const rows = wrappedKeys.map((wk) => ({
    email_lower: wk.email,
    key_version: wk.keyVersion,
    wrapped_room_key: wk.wrappedRoomKey,
    iv: wk.iv,
    ephemeral_public_key_jwk: wk.ephemeralPublicKeyJwk,
  }));
  const inserted = await q(
    `INSERT INTO chat_member_keys
       (conversation_id, email_lower, key_version, wrapped_room_key, iv, ephemeral_public_key_jwk, wrapped_by_email)
     SELECT $1, r.email_lower, r.key_version, r.wrapped_room_key, r.iv, r.ephemeral_public_key_jwk, $3
       FROM jsonb_to_recordset($2::jsonb) AS r(
         email_lower text,
         key_version integer,
         wrapped_room_key text,
         iv text,
         ephemeral_public_key_jwk jsonb
       )
     ON CONFLICT (conversation_id, email_lower, key_version) DO NOTHING
     RETURNING email_lower`,
    [convId, JSON.stringify(rows), wrappedByEmail],
  );
  return inserted.length;
}

async function touchUserPresence(userId: string): Promise<void> {
  if (!userId) return;
  await q("UPDATE users SET last_seen_at = now() WHERE id = $1", [userId]).catch(() => {});
}

export async function markUserOffline(user: SessionUser) {
  const email = normalizeEmail(user.email);
  await Promise.all([
    q("UPDATE users SET last_seen_at = NULL WHERE id = $1", [user.id]).catch(() => {}),
    email
      ? q("UPDATE chat_participants SET typing_until = NULL WHERE email_lower = $1", [email]).catch(() => {})
      : Promise.resolve(),
  ]);
  return { ok: true };
}

async function bindPendingParticipantUser(user: SessionUser) {
  const email = normalizeEmail(user.email);
  if (!email) return;
  await q(
    `UPDATE chat_participants
        SET user_id = $1
      WHERE email_lower = $2 AND user_id IS NULL`,
    [user.id, email],
  ).catch(() => {});
}

async function requireActiveParticipant(convId: string, userEmail: string) {
  const [row] = await q(
    `SELECT c.id, c.type, c.title, c.current_key_version, c.school_plan_id,
            p.role AS my_role, p.last_read_seq
       FROM chat_conversations c
       JOIN chat_participants p ON p.conversation_id = c.id
      WHERE c.id = $1 AND p.email_lower = $2 AND p.left_at IS NULL`,
    [convId, userEmail],
  );
  if (!row) throw new HttpError(404, "Percakapan tidak ditemukan atau Anda bukan anggotanya.");
  return row;
}

async function hydrateConversationsByIds(convIds: string[], myEmail: string) {
  if (convIds.length === 0) return [];

  const convRows = await q(
    `SELECT c.id, c.type, c.title, c.school_plan_id, c.current_key_version,
            c.last_message_at, c.created_at, c.updated_at,
            p.role AS my_role, p.last_read_seq,
            EXISTS(
              SELECT 1 FROM chat_member_keys mk
               WHERE mk.conversation_id = c.id
                 AND mk.key_version = c.current_key_version
            ) AS has_any_current_room_key,
            (SELECT count(*)::int
               FROM chat_messages m
              WHERE m.conversation_id = c.id
                AND m.seq > p.last_read_seq
                AND m.sender_email <> $2
                AND NOT EXISTS (
                  SELECT 1 FROM chat_hidden_messages hm
                   WHERE hm.email_lower = $2 AND hm.message_id = m.id
                )) AS unread_count
       FROM chat_conversations c
       JOIN chat_participants p ON p.conversation_id = c.id AND p.email_lower = $2 AND p.left_at IS NULL
      WHERE c.id = ANY($1::uuid[])
      ORDER BY COALESCE(c.last_message_at, c.created_at) DESC`,
    [convIds, myEmail],
  );
  if (convRows.length === 0) return [];

  const participantRows = await q(
    `SELECT p.conversation_id, p.email_lower, p.role, p.joined_at,
            p.last_read_seq, p.last_delivered_seq,
            (p.typing_until IS NOT NULL AND p.typing_until > now()) AS is_typing,
            u.name AS user_name, u.picture AS user_picture, u.last_seen_at AS user_last_seen_at,
            (u.last_seen_at IS NOT NULL AND u.last_seen_at > now() - interval '35 seconds') AS is_online,
            (
              p.email_lower = $2
              OR p.last_read_seq > 0
              OR EXISTS(
                SELECT 1 FROM chat_messages m
                 WHERE m.conversation_id = p.conversation_id
                   AND lower(m.sender_email) = p.email_lower
              )
              OR EXISTS(
                SELECT 1
                  FROM school_plans sp
                  LEFT JOIN school_plan_members sm ON sm.plan_id = sp.id
                 WHERE sp.expires_on >= (now() AT TIME ZONE 'Asia/Jakarta')::date
                   AND (
                     (sp.owner_email = $2 AND sm.member_email = p.email_lower)
                     OR (sp.owner_email = p.email_lower AND sm.member_email = $2)
                     OR (
                       EXISTS(SELECT 1 FROM school_plan_members sm_me WHERE sm_me.plan_id = sp.id AND sm_me.member_email = $2)
                       AND sm.member_email = p.email_lower
                     )
                   )
              )
            ) AS allow_peer_profile,
            cc.alias AS contact_alias,
            k.public_key_jwk, k.signing_public_key_jwk,
            EXISTS(
              SELECT 1 FROM chat_member_keys mk
               WHERE mk.conversation_id = p.conversation_id
                 AND mk.email_lower = p.email_lower
                 AND mk.key_version = c.current_key_version
            ) AS has_current_room_key
       FROM chat_participants p
       JOIN chat_conversations c ON c.id = p.conversation_id
       LEFT JOIN LATERAL (
         SELECT id, name, picture, last_seen_at
           FROM users
          WHERE id = p.user_id OR lower(trim(email)) = p.email_lower
          ORDER BY (id = p.user_id) DESC NULLS LAST,
                   (last_seen_at IS NOT NULL) DESC,
                   last_seen_at DESC NULLS LAST,
                   (picture IS NOT NULL AND picture <> '') DESC,
                   created_at DESC
          LIMIT 1
       ) u ON true
       LEFT JOIN chat_contacts cc
         ON cc.owner_email = $2 AND cc.contact_email = p.email_lower
       LEFT JOIN user_chat_keys k ON k.email_lower = p.email_lower
      WHERE p.conversation_id = ANY($1::uuid[]) AND p.left_at IS NULL
      ORDER BY p.joined_at ASC`,
    [convIds, myEmail],
  );

  const keyRows = await q(
    `SELECT conversation_id, key_version, wrapped_room_key, iv, ephemeral_public_key_jwk, wrapped_by_email
       FROM chat_member_keys
      WHERE conversation_id = ANY($1::uuid[]) AND email_lower = $2
      ORDER BY key_version ASC`,
    [convIds, myEmail],
  );

  const lastMsgRows = await q(
    `SELECT DISTINCT ON (m.conversation_id)
            m.id, m.seq, m.conversation_id, m.sender_email, m.key_version, m.ciphertext, m.iv, m.aad, m.signature, m.reply_to_id, m.deleted_at, m.edited_at, m.updated_at, m.created_at
       FROM chat_messages m
      WHERE m.conversation_id = ANY($1::uuid[])
        AND NOT EXISTS (
          SELECT 1 FROM chat_hidden_messages hm
           WHERE hm.email_lower = $2 AND hm.message_id = m.id
        )
      ORDER BY m.conversation_id, m.seq DESC`,
    [convIds, myEmail],
  );

  const participantsByConv = new Map<string, any[]>();
  const pendingEmailsByConv = new Map<string, string[]>();
  for (const row of participantRows) {
    const cid = String(row.conversation_id);
    const list = participantsByConv.get(cid) ?? [];
    const hasKey = Boolean(row.public_key_jwk && row.signing_public_key_jwk);
    const hasCurrentRoomKey = Boolean(row.has_current_room_key);
    const allowProfile = Boolean(row.allow_peer_profile);
    list.push({
      email: String(row.email_lower),
      name: allowProfile && row.user_name ? String(row.user_name) : null,
      alias: row.contact_alias ? String(row.contact_alias) : null,
      picture: allowProfile && row.user_picture ? String(row.user_picture) : null,
      role: row.role === "admin" ? "admin" : "member",
      hasKey,
      publicKeyJwk: row.public_key_jwk ?? null,
      signingPublicKeyJwk: row.signing_public_key_jwk ?? null,
      hasCurrentRoomKey,
      lastReadSeq: Number(row.last_read_seq ?? 0),
      lastDeliveredSeq: Number(row.last_delivered_seq ?? 0),
      isTyping: Boolean(row.is_typing),
      isOnline: Boolean(row.is_online),
      lastSeenAt: row.user_last_seen_at ? String(row.user_last_seen_at) : null,
    });
    participantsByConv.set(cid, list);

    if (hasKey && !hasCurrentRoomKey) {
      const pending = pendingEmailsByConv.get(cid) ?? [];
      pending.push(String(row.email_lower));
      pendingEmailsByConv.set(cid, pending);
    }
  }

  const keysByConv = new Map<string, any[]>();
  for (const row of keyRows) {
    const cid = String(row.conversation_id);
    const list = keysByConv.get(cid) ?? [];
    list.push({
      keyVersion: Number(row.key_version),
      wrappedRoomKey: String(row.wrapped_room_key),
      iv: String(row.iv),
      ephemeralPublicKeyJwk: row.ephemeral_public_key_jwk,
      wrappedByEmail: String(row.wrapped_by_email),
    });
    keysByConv.set(cid, list);
  }

  const lastMsgByConv = new Map<string, any>();
  for (const row of lastMsgRows) {
    lastMsgByConv.set(String(row.conversation_id), formatMessageRow(row));
  }

  return convRows.map((row) => {
    const cid = String(row.id);
    return {
      id: cid,
      type: row.type as "direct" | "group",
      title: String(row.title ?? ""),
      schoolPlanId: row.school_plan_id ? String(row.school_plan_id) : null,
      currentKeyVersion: Number(row.current_key_version),
      lastMessageAt: row.last_message_at ? String(row.last_message_at) : null,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
      myRole: row.my_role === "admin" ? "admin" : "member",
      lastReadSeq: Number(row.last_read_seq ?? 0),
      unreadCount: Number(row.unread_count ?? 0),
      hasAnyCurrentRoomKey: Boolean(row.has_any_current_room_key),
      participants: participantsByConv.get(cid) ?? [],
      myKeys: keysByConv.get(cid) ?? [],
      pendingKeyEmails: pendingEmailsByConv.get(cid) ?? [],
      lastMessage: lastMsgByConv.get(cid) ?? null,
    };
  });
}

function formatMessageRow(row: Record<string, any>) {
  return {
    id: String(row.id),
    seq: Number(row.seq),
    conversationId: String(row.conversation_id),
    senderEmail: String(row.sender_email),
    keyVersion: Number(row.key_version),
    ciphertext: String(row.ciphertext ?? ""),
    iv: String(row.iv ?? ""),
    aad: String(row.aad ?? ""),
    signature: String(row.signature ?? ""),
    replyToId: row.reply_to_id ? String(row.reply_to_id) : null,
    deletedAt: row.deleted_at ? String(row.deleted_at) : null,
    editedAt: row.edited_at ? String(row.edited_at) : null,
    updatedAt: row.updated_at ? String(row.updated_at) : String(row.created_at),
    createdAt: String(row.created_at),
  };
}

/* ----------------------------- Kunci E2EE ----------------------------- */

export async function getMyChatKey(user: SessionUser) {
  await bindPendingParticipantUser(user);
  const [row] = await q(
    `SELECT public_key_jwk, signing_public_key_jwk, encrypted_private_bundle,
            kdf_salt, kdf_iv, kdf_iterations, key_version, updated_at
       FROM user_chat_keys
      WHERE user_id = $1`,
    [user.id],
  );
  if (!row) return { key: null };
  return {
    key: {
      publicKeyJwk: row.public_key_jwk,
      signingPublicKeyJwk: row.signing_public_key_jwk,
      encryptedPrivateBundle: String(row.encrypted_private_bundle),
      kdfSalt: String(row.kdf_salt),
      kdfIv: String(row.kdf_iv),
      kdfIterations: Number(row.kdf_iterations),
      keyVersion: Number(row.key_version),
      updatedAt: String(row.updated_at),
    },
  };
}

export async function saveMyChatKey(user: SessionUser, body: Record<string, any>) {
  const email = normalizeEmail(user.email);
  if (!email) throw new HttpError(400, "Email akun tidak ditemukan.");
  const publicKeyJwk = sanitizeEcPublicJwk(body.publicKeyJwk, "ecdh");
  if (!publicKeyJwk) {
    throw new HttpError(400, "Kunci publik ECDH tidak valid.");
  }
  const signingPublicKeyJwk = sanitizeEcPublicJwk(body.signingPublicKeyJwk, "ecdsa");
  if (!signingPublicKeyJwk) {
    throw new HttpError(400, "Kunci publik tanda tangan tidak valid.");
  }
  const encryptedPrivateBundle = cleanShortString(body.encryptedPrivateBundle, MAX_BUNDLE_CHARS, "Backup kunci privat");
  const kdfSalt = cleanShortString(body.kdfSalt, 128, "Salt KDF");
  const kdfIv = cleanShortString(body.kdfIv, 128, "IV KDF");
  const kdfIterations = Number(body.kdfIterations ?? 310_000);
  if (!Number.isInteger(kdfIterations) || kdfIterations < 310_000 || kdfIterations > 2_000_000) {
    throw new HttpError(400, "Parameter KDF tidak memenuhi standar keamanan.");
  }
  const reset = Boolean(body.reset);

  await q(
    `INSERT INTO user_chat_keys
      (user_id, email_lower, public_key_jwk, signing_public_key_jwk, encrypted_private_bundle, kdf_salt, kdf_iv, kdf_iterations, key_version)
     VALUES ($1, $2, $3::jsonb, $4::jsonb, $5, $6, $7, $8, 1)
     ON CONFLICT (user_id) DO UPDATE
       SET email_lower = EXCLUDED.email_lower,
           public_key_jwk = EXCLUDED.public_key_jwk,
           signing_public_key_jwk = EXCLUDED.signing_public_key_jwk,
           encrypted_private_bundle = EXCLUDED.encrypted_private_bundle,
           kdf_salt = EXCLUDED.kdf_salt,
           kdf_iv = EXCLUDED.kdf_iv,
           kdf_iterations = EXCLUDED.kdf_iterations,
           key_version = CASE WHEN $9 THEN user_chat_keys.key_version + 1 ELSE user_chat_keys.key_version END,
           updated_at = now()`,
    [
      user.id,
      email,
      JSON.stringify(publicKeyJwk),
      JSON.stringify(signingPublicKeyJwk),
      encryptedPrivateBundle,
      kdfSalt,
      kdfIv,
      kdfIterations,
      reset,
    ],
  );
  await bindPendingParticipantUser(user);
  if (reset) {
    // Hapus wrapped keys lama milik user agar rekan di grup/DM otomatis mendistribusikan kunci untuk keypair baru.
    await q("DELETE FROM chat_member_keys WHERE email_lower = $1", [email]);
  }
  return getMyChatKey(user);
}

export async function lookupChatKeys(res: VercelResponse, user: SessionUser, rawEmails: unknown) {
  await assertDistributedRateLimit(res, "chat-key-lookup", user.id, 15);
  const myEmail = normalizeEmail(user.email);
  const inputList = Array.isArray(rawEmails) ? rawEmails : typeof rawEmails === "string" ? [rawEmails] : [];
  const emails = [...new Set(inputList.map(normalizeEmail).filter(Boolean))].slice(0, 20);
  if (emails.length === 0) throw new HttpError(400, "Masukkan minimal satu alamat email.");
  for (const em of emails) assertValidEmail(em);

  const rows = await q(
    `SELECT e.email_lower,
            u.id AS user_id,
            u.name AS user_name,
            u.picture AS user_picture,
            k.public_key_jwk,
            k.signing_public_key_jwk,
            (
              EXISTS(
                SELECT 1
                  FROM chat_participants p1
                  JOIN chat_participants p2 ON p2.conversation_id = p1.conversation_id
                 WHERE p1.email_lower = $2 AND p1.left_at IS NULL
                   AND p2.email_lower = e.email_lower AND p2.left_at IS NULL
              )
              OR EXISTS(
                SELECT 1
                  FROM school_plans sp
                  LEFT JOIN school_plan_members sm ON sm.plan_id = sp.id
                 WHERE sp.expires_on >= (now() AT TIME ZONE 'Asia/Jakarta')::date
                   AND (
                     (sp.owner_email = $2 AND sm.member_email = e.email_lower)
                     OR (sp.owner_email = e.email_lower AND sm.member_email = $2)
                   )
              )
            ) AS shares_context
       FROM unnest($1::text[]) AS e(email_lower)
       LEFT JOIN users u ON lower(u.email) = e.email_lower
       LEFT JOIN user_chat_keys k ON k.email_lower = e.email_lower`,
    [emails, myEmail],
  );

  return {
    keys: rows.map((row) => {
      const hasKey = Boolean(row.public_key_jwk && row.signing_public_key_jwk);
      const allowProfile = Boolean(row.shares_context);
      return {
        email: String(row.email_lower),
        registered: allowProfile ? Boolean(row.user_id) : false,
        name: allowProfile && row.user_name ? String(row.user_name) : null,
        picture: allowProfile && row.user_picture ? String(row.user_picture) : null,
        hasKey,
        publicKeyJwk: row.public_key_jwk ?? null,
        signingPublicKeyJwk: row.signing_public_key_jwk ?? null,
      };
    }),
  };
}

/* ----------------------------- Percakapan ----------------------------- */

export async function listConversations(user: SessionUser) {
  await bindPendingParticipantUser(user);
  await touchUserPresence(user.id);
  const myEmail = normalizeEmail(user.email);
  const rows = await q(
    `SELECT c.id
       FROM chat_conversations c
       JOIN chat_participants p ON p.conversation_id = c.id
      WHERE p.email_lower = $1 AND p.left_at IS NULL
      ORDER BY COALESCE(c.last_message_at, c.created_at) DESC
      LIMIT 150`,
    [myEmail],
  );
  const conversations = await hydrateConversationsByIds(
    rows.map((r) => String(r.id)),
    myEmail,
  );
  return { conversations };
}

export async function createOrGetDirectConversation(user: SessionUser, body: Record<string, any>) {
  const myEmail = normalizeEmail(user.email);
  const targetEmail = assertValidEmail(body.email);
  if (targetEmail === myEmail) {
    throw new HttpError(400, "Tidak dapat membuat percakapan dengan email sendiri.");
  }

  const alias = cleanAlias(body.alias);
  if (alias) {
    await upsertChatContactAlias(myEmail, targetEmail, alias);
  }

  const directKey = [myEmail, targetEmail].sort().join("|");
  const [existing] = await q("SELECT id FROM chat_conversations WHERE direct_key = $1", [directKey]);

  if (existing) {
    const convId = String(existing.id);
    await q(
      `UPDATE chat_participants
          SET left_at = NULL,
              user_id = CASE WHEN email_lower = $2 THEN COALESCE(user_id, $3) ELSE user_id END
        WHERE conversation_id = $1 AND email_lower IN ($2, $4)`,
      [convId, myEmail, user.id, targetEmail],
    );
    const [conv] = await hydrateConversationsByIds([convId], myEmail);
    return { conversation: conv, created: false };
  }

  const allowedEmails = new Set([myEmail, targetEmail]);
  const wrappedKeys = parseWrappedKeys(body.wrappedKeys, allowedEmails).filter((k) => k.keyVersion === 1);
  if (!wrappedKeys.some((k) => k.email === myEmail)) {
    throw new HttpError(400, "Kunci terenkripsi untuk pengirim wajib disertakan.");
  }

  const [targetUser] = await q("SELECT id FROM users WHERE lower(trim(email)) = $1 LIMIT 1", [targetEmail]);
  const requestedId = typeof body.id === "string" && UUID_RE.test(body.id.trim()) ? body.id.trim().toLowerCase() : null;
  if (requestedId) {
    const [collision] = await q("SELECT id, direct_key FROM chat_conversations WHERE id = $1", [requestedId]);
    if (collision && collision.direct_key !== directKey) {
      throw new HttpError(409, "ID percakapan sudah digunakan.");
    }
  }

  const [created] = requestedId
    ? await q(
        `INSERT INTO chat_conversations (id, type, direct_key, title, created_by_user_id, current_key_version)
         VALUES ($1, 'direct', $2, '', $3, 1)
         ON CONFLICT (direct_key) DO UPDATE SET updated_at = now()
         RETURNING id`,
        [requestedId, directKey, user.id],
      )
    : await q(
        `INSERT INTO chat_conversations (type, direct_key, title, created_by_user_id, current_key_version)
         VALUES ('direct', $1, '', $2, 1)
         ON CONFLICT (direct_key) DO UPDATE SET updated_at = now()
         RETURNING id`,
        [directKey, user.id],
      );
  const convId = String(created.id);
  const idMatchesRequest = !requestedId || convId === requestedId;

  await q(
    `INSERT INTO chat_participants (conversation_id, email_lower, user_id, role)
     VALUES ($1, $2, $3, 'member'), ($1, $4, $5, 'member')
     ON CONFLICT (conversation_id, email_lower) DO UPDATE SET left_at = NULL`,
    [convId, myEmail, user.id, targetEmail, targetUser?.id ? String(targetUser.id) : null],
  );

  if (idMatchesRequest) {
    await bulkInsertMemberKeys(convId, wrappedKeys, myEmail);
  }

  const [conv] = await hydrateConversationsByIds([convId], myEmail);
  return { conversation: conv, created: idMatchesRequest };
}

export async function createGroupConversation(user: SessionUser, body: Record<string, any>) {
  const schoolAccess = await hasActiveSchoolPlanAccess(user);
  if (!schoolAccess.allowed) {
    throw new HttpError(403, "Membuat grup komunikasi khusus pemilik dan anggota Pro Plan Sekolah.");
  }

  const myEmail = normalizeEmail(user.email);
  const title = typeof body.title === "string" ? body.title.trim().replace(/\s+/g, " ").slice(0, MAX_GROUP_TITLE) : "";
  if (title.length < 2) {
    throw new HttpError(400, "Nama grup minimal 2 karakter.");
  }

  const rawMembers: unknown[] = Array.isArray(body.memberEmails)
    ? body.memberEmails
    : typeof body.memberEmails === "string"
      ? body.memberEmails.split(/[\s,;]+/)
      : [];

  const uniqueEmails = [...new Set([myEmail, ...rawMembers.map(normalizeEmail).filter(Boolean)])];
  if (uniqueEmails.length < 2) {
    throw new HttpError(400, "Tambahkan minimal satu email anggota lain ke dalam grup.");
  }
  if (uniqueEmails.length > MAX_GROUP_MEMBERS) {
    throw new HttpError(400, `Maksimal ${MAX_GROUP_MEMBERS} anggota dalam satu grup.`);
  }
  for (const em of uniqueEmails) assertValidEmail(em);

  const allowedSet = new Set(uniqueEmails);
  const wrappedKeys = parseWrappedKeys(body.wrappedKeys, allowedSet).filter((k) => k.keyVersion === 1);
  if (!wrappedKeys.some((k) => k.email === myEmail)) {
    throw new HttpError(400, "Kunci grup terenkripsi untuk pembuat grup wajib disertakan.");
  }

  const requestedId = typeof body.id === "string" && UUID_RE.test(body.id.trim()) ? body.id.trim().toLowerCase() : null;
  const [created] = requestedId
    ? await q(
        `INSERT INTO chat_conversations (id, type, title, school_plan_id, created_by_user_id, current_key_version)
         VALUES ($1, 'group', $2, $3, $4, 1)
         ON CONFLICT (id) DO NOTHING
         RETURNING id`,
        [requestedId, title, schoolAccess.planId, user.id],
      )
    : await q(
        `INSERT INTO chat_conversations (type, title, school_plan_id, created_by_user_id, current_key_version)
         VALUES ('group', $1, $2, $3, 1)
         RETURNING id`,
        [title, schoolAccess.planId, user.id],
      );
  if (!created) throw new HttpError(409, "ID grup sudah digunakan. Coba lagi.");
  const convId = String(created.id);

  const userRows = await q("SELECT id, lower(email) AS email_lower FROM users WHERE lower(email) = ANY($1::text[])", [
    uniqueEmails,
  ]);
  const userIdByEmail = new Map(userRows.map((r) => [String(r.email_lower), String(r.id)]));

  for (const em of uniqueEmails) {
    await q(
      `INSERT INTO chat_participants (conversation_id, email_lower, user_id, role)
       VALUES ($1, $2, $3, $4)`,
      [convId, em, userIdByEmail.get(em) ?? null, em === myEmail ? "admin" : "member"],
    );
  }

  await bulkInsertMemberKeys(convId, wrappedKeys, myEmail);

  const [conv] = await hydrateConversationsByIds([convId], myEmail);
  return { conversation: conv };
}

export async function updateGroupConversation(user: SessionUser, rawConvId: string, body: Record<string, any>) {
  const convId = assertUuid(rawConvId, "Percakapan");
  const myEmail = normalizeEmail(user.email);
  const conv = await requireActiveParticipant(convId, myEmail);
  if (conv.type !== "group") throw new HttpError(400, "Pengaturan ini hanya berlaku untuk percakapan grup.");

  const action = typeof body.action === "string" ? body.action.trim().toLowerCase() : "";

  if (action === "rename") {
    if (conv.my_role !== "admin") throw new HttpError(403, "Hanya admin grup yang dapat mengganti nama grup.");
    const title = typeof body.title === "string" ? body.title.trim().replace(/\s+/g, " ").slice(0, MAX_GROUP_TITLE) : "";
    if (title.length < 2) throw new HttpError(400, "Nama grup minimal 2 karakter.");
    await q("UPDATE chat_conversations SET title = $2, updated_at = now() WHERE id = $1", [convId, title]);
  } else if (action === "add_members") {
    if (conv.my_role !== "admin") throw new HttpError(403, "Hanya admin grup yang dapat menambah anggota.");
    const rawMembers: unknown[] = Array.isArray(body.emails)
      ? body.emails
      : typeof body.emails === "string"
        ? body.emails.split(/[\s,;]+/)
        : [];
    const candidates = [...new Set(rawMembers.map(normalizeEmail).filter(Boolean))];
    if (candidates.length === 0) throw new HttpError(400, "Masukkan minimal satu email anggota baru.");
    for (const em of candidates) assertValidEmail(em);

    const activeRows = await q(
      "SELECT email_lower FROM chat_participants WHERE conversation_id = $1 AND left_at IS NULL",
      [convId],
    );
    const activeSet = new Set(activeRows.map((r) => String(r.email_lower)));
    const newMembers = candidates.filter((em) => !activeSet.has(em));
    if (newMembers.length === 0) throw new HttpError(409, "Semua email tersebut sudah tergabung di grup.");
    if (activeSet.size + newMembers.length > MAX_GROUP_MEMBERS) {
      throw new HttpError(400, `Total anggota grup maksimal ${MAX_GROUP_MEMBERS} orang.`);
    }

    const userRows = await q("SELECT id, lower(email) AS email_lower FROM users WHERE lower(email) = ANY($1::text[])", [
      newMembers,
    ]);
    const userIdByEmail = new Map(userRows.map((r) => [String(r.email_lower), String(r.id)]));

    for (const em of newMembers) {
      await q(
        `INSERT INTO chat_participants (conversation_id, email_lower, user_id, role, left_at)
         VALUES ($1, $2, $3, 'member', NULL)
         ON CONFLICT (conversation_id, email_lower) DO UPDATE
           SET left_at = NULL,
               role = 'member',
               user_id = COALESCE(chat_participants.user_id, EXCLUDED.user_id)`,
        [convId, em, userIdByEmail.get(em) ?? null],
      );
    }

    const curVer = Number(conv.current_key_version);
    const allowedEmails = new Set([...activeSet, ...newMembers]);
    const wrappedKeys = parseWrappedKeys(body.wrappedKeys, allowedEmails).filter((k) => k.keyVersion === curVer);
    await bulkInsertMemberKeys(convId, wrappedKeys, myEmail);
    await q("UPDATE chat_conversations SET updated_at = now() WHERE id = $1", [convId]);
  } else if (action === "remove_member") {
    if (conv.my_role !== "admin") throw new HttpError(403, "Hanya admin grup yang dapat mengeluarkan anggota.");
    const targetEmail = assertValidEmail(body.email);
    if (targetEmail === myEmail) throw new HttpError(400, "Gunakan tombol Keluar Grup untuk keluar sendiri.");

    const activeRows = await q(
      "SELECT email_lower FROM chat_participants WHERE conversation_id = $1 AND left_at IS NULL",
      [convId],
    );
    const activeSet = new Set(activeRows.map((r) => String(r.email_lower)));
    if (!activeSet.has(targetEmail)) throw new HttpError(404, "Anggota tidak ditemukan dalam grup ini.");

    activeSet.delete(targetEmail);
    const nextVersion = Number(conv.current_key_version) + 1;
    const wrappedKeys = parseWrappedKeys(body.wrappedKeys, activeSet).filter((k) => k.keyVersion === nextVersion);
    if (!wrappedKeys.some((k) => k.email === myEmail)) {
      throw new HttpError(400, "Rotasi kunci E2EE grup wajib disertakan saat mengeluarkan anggota.");
    }

    await q(
      `UPDATE chat_participants SET left_at = now(), role = 'member'
        WHERE conversation_id = $1 AND email_lower = $2 AND left_at IS NULL`,
      [convId, targetEmail],
    );
    await q(
      "UPDATE chat_conversations SET current_key_version = $2, updated_at = now() WHERE id = $1",
      [convId, nextVersion],
    );
    await bulkInsertMemberKeys(convId, wrappedKeys, myEmail);
  } else if (action === "leave") {
    await q(
      "UPDATE chat_participants SET left_at = now(), role = 'member' WHERE conversation_id = $1 AND email_lower = $2",
      [convId, myEmail],
    );
    const remainingAdmins = await q(
      "SELECT email_lower FROM chat_participants WHERE conversation_id = $1 AND left_at IS NULL AND role = 'admin'",
      [convId],
    );
    if (remainingAdmins.length === 0) {
      await q(
        `UPDATE chat_participants SET role = 'admin'
          WHERE conversation_id = $1
            AND email_lower = (
              SELECT email_lower FROM chat_participants
               WHERE conversation_id = $1 AND left_at IS NULL
               ORDER BY joined_at ASC LIMIT 1
            )`,
        [convId],
      );
    }
    await q("UPDATE chat_conversations SET updated_at = now() WHERE id = $1", [convId]);
    return { left: true, conversation: null };
  } else {
    throw new HttpError(400, "Aksi grup tidak dikenali.");
  }

  const [hydrated] = await hydrateConversationsByIds([convId], myEmail);
  return { left: false, conversation: hydrated ?? null };
}

export async function uploadMemberKeys(user: SessionUser, rawConvId: string, body: Record<string, any>) {
  const convId = assertUuid(rawConvId, "Percakapan");
  const myEmail = normalizeEmail(user.email);
  const conv = await requireActiveParticipant(convId, myEmail);
  const currentVersion = Number(conv.current_key_version);

  const [hasKeyRow] = await q(
    `SELECT 1 FROM chat_member_keys
      WHERE conversation_id = $1 AND email_lower = $2 AND key_version = $3
      LIMIT 1`,
    [convId, myEmail, currentVersion],
  );
  if (!hasKeyRow) {
    throw new HttpError(403, "Anda tidak memiliki kunci ruangan saat ini untuk dibagikan.");
  }

  const activeRows = await q(
    "SELECT email_lower FROM chat_participants WHERE conversation_id = $1 AND left_at IS NULL",
    [convId],
  );
  const activeSet = new Set(activeRows.map((r) => String(r.email_lower)));
  const wrappedKeys = parseWrappedKeys(body.wrappedKeys, activeSet).filter((k) => k.keyVersion === currentVersion);
  if (wrappedKeys.length === 0) return { added: 0 };

  const added = await bulkInsertMemberKeys(convId, wrappedKeys, myEmail);
  return { added };
}

export async function recoverConversationRoomKey(user: SessionUser, rawConvId: string, body: Record<string, any>) {
  const convId = assertUuid(rawConvId, "Percakapan");
  const myEmail = normalizeEmail(user.email);
  const conv = await requireActiveParticipant(convId, myEmail);
  const currentVersion = Number(conv.current_key_version);

  const expectedCurrentKeyVersion = Number(body.expectedCurrentKeyVersion);
  if (!Number.isInteger(expectedCurrentKeyVersion) || expectedCurrentKeyVersion !== currentVersion) {
    throw new HttpError(409, "Versi kunci percakapan berubah. Sinkronkan ulang percakapan.");
  }

  const targetKeyVersion = Number(body.targetKeyVersion);
  if (targetKeyVersion !== currentVersion && targetKeyVersion !== currentVersion + 1) {
    throw new HttpError(400, "Versi kunci target tidak valid.");
  }

  const activeRows = await q(
    "SELECT email_lower FROM chat_participants WHERE conversation_id = $1 AND left_at IS NULL",
    [convId],
  );
  const activeSet = new Set(activeRows.map((r) => String(r.email_lower)));
  const wrappedKeys = parseWrappedKeys(body.wrappedKeys, activeSet).filter((k) => k.keyVersion === targetKeyVersion);
  if (!wrappedKeys.some((k) => k.email === myEmail)) {
    throw new HttpError(400, "Kunci ruangan terenkripsi untuk Anda wajib disertakan.");
  }

  if (targetKeyVersion === currentVersion) {
    const [state] = await q(
      `SELECT
         (SELECT count(*)::int FROM chat_member_keys WHERE conversation_id = $1 AND key_version = $2) AS key_count,
         (SELECT count(*)::int FROM chat_messages WHERE conversation_id = $1 AND key_version = $2) AS msg_count`,
      [convId, currentVersion],
    );
    if (Number(state?.key_count ?? 0) > 0 || Number(state?.msg_count ?? 0) > 0) {
      throw new HttpError(409, "Kunci ruangan versi ini sudah ada. Gunakan rotasi versi berikutnya.");
    }
  } else {
    const [keyState] = await q(
      `SELECT
         EXISTS(
           SELECT 1
             FROM chat_member_keys mk
             JOIN chat_participants p
               ON p.conversation_id = mk.conversation_id
              AND p.email_lower = mk.email_lower
              AND p.left_at IS NULL
            WHERE mk.conversation_id = $1 AND mk.key_version = $2
         ) AS any_active_key,
         EXISTS(
           SELECT 1
             FROM chat_member_keys mk
            WHERE mk.conversation_id = $1 AND mk.email_lower = $3 AND mk.key_version = $2
         ) AS caller_has_key`,
      [convId, currentVersion, myEmail],
    );
    if (keyState?.any_active_key) {
      if (conv.type === "group" && conv.my_role !== "admin") {
        throw new HttpError(403, "Hanya admin grup yang dapat merotasi kunci grup yang masih aktif.");
      }
      if (conv.type === "direct" && keyState?.caller_has_key) {
        throw new HttpError(409, "Kunci ruangan masih aktif; rotasi kunci tidak diperlukan.");
      }
    }

    const [updated] = await q(
      `UPDATE chat_conversations
          SET current_key_version = $2, updated_at = now()
        WHERE id = $1 AND current_key_version = $3
        RETURNING id`,
      [convId, targetKeyVersion, currentVersion],
    );
    if (!updated) {
      throw new HttpError(409, "Versi kunci percakapan berubah. Coba lagi.");
    }
  }

  await bulkInsertMemberKeys(convId, wrappedKeys, myEmail);

  const [hydrated] = await hydrateConversationsByIds([convId], myEmail);
  return { conversation: hydrated };
}

/* -------------------------- Pesan & Sync Realtime -------------------------- */

export async function listMessages(user: SessionUser, rawConvId: string, searchParams: URLSearchParams) {
  const convId = assertUuid(rawConvId, "Percakapan");
  const myEmail = normalizeEmail(user.email);
  await requireActiveParticipant(convId, myEmail);
  await touchUserPresence(user.id);

  const beforeSeqRaw = searchParams.get("beforeSeq");
  const afterSeqRaw = searchParams.get("afterSeq");
  const limit = Math.min(80, Math.max(1, Number(searchParams.get("limit")) || 50));

  let rows: any[];
  if (afterSeqRaw !== null && Number.isFinite(Number(afterSeqRaw))) {
    rows = await q(
      `SELECT m.id, m.seq, m.conversation_id, m.sender_email, m.key_version, m.ciphertext, m.iv, m.aad, m.signature, m.reply_to_id, m.deleted_at, m.edited_at, m.updated_at, m.created_at
         FROM chat_messages m
        WHERE m.conversation_id = $1 AND m.seq > $2
          AND NOT EXISTS (
            SELECT 1 FROM chat_hidden_messages hm
             WHERE hm.email_lower = $4 AND hm.message_id = m.id
          )
        ORDER BY m.seq ASC
        LIMIT $3`,
      [convId, Math.max(0, Math.floor(Number(afterSeqRaw))), limit, myEmail],
    );
  } else if (beforeSeqRaw !== null && Number.isFinite(Number(beforeSeqRaw)) && Number(beforeSeqRaw) > 0) {
    rows = await q(
      `SELECT m.id, m.seq, m.conversation_id, m.sender_email, m.key_version, m.ciphertext, m.iv, m.aad, m.signature, m.reply_to_id, m.deleted_at, m.edited_at, m.updated_at, m.created_at
         FROM chat_messages m
        WHERE m.conversation_id = $1 AND m.seq < $2
          AND NOT EXISTS (
            SELECT 1 FROM chat_hidden_messages hm
             WHERE hm.email_lower = $4 AND hm.message_id = m.id
          )
        ORDER BY m.seq DESC
        LIMIT $3`,
      [convId, Math.floor(Number(beforeSeqRaw)), limit, myEmail],
    );
    rows.reverse();
  } else {
    rows = await q(
      `SELECT m.id, m.seq, m.conversation_id, m.sender_email, m.key_version, m.ciphertext, m.iv, m.aad, m.signature, m.reply_to_id, m.deleted_at, m.edited_at, m.updated_at, m.created_at
         FROM chat_messages m
        WHERE m.conversation_id = $1
          AND NOT EXISTS (
            SELECT 1 FROM chat_hidden_messages hm
             WHERE hm.email_lower = $3 AND hm.message_id = m.id
          )
        ORDER BY m.seq DESC
        LIMIT $2`,
      [convId, limit, myEmail],
    );
    rows.reverse();
  }

  return {
    messages: rows.map(formatMessageRow),
    hasMore: rows.length === limit,
  };
}

export async function sendMessage(res: VercelResponse, user: SessionUser, rawConvId: string, body: Record<string, any>) {
  await assertDistributedRateLimit(res, "chat-send", user.id, 60);
  const convId = assertUuid(rawConvId, "Percakapan");
  const myEmail = normalizeEmail(user.email);
  const conv = await requireActiveParticipant(convId, myEmail);

  const keyVersion = Number(body.keyVersion);
  if (keyVersion !== Number(conv.current_key_version)) {
    throw new HttpError(409, "Versi kunci percakapan berubah. Sinkronkan ulang percakapan terlebih dahulu.");
  }

  const ciphertext = cleanShortString(body.ciphertext, MAX_CIPHERTEXT_CHARS, "Ciphertext pesan");
  const iv = cleanShortString(body.iv, 128, "IV pesan");
  const aad = cleanShortString(body.aad, 512, "AAD pesan");
  const signature = cleanShortString(body.signature, 512, "Tanda tangan pesan");
  const expectedAad = `${convId}|${keyVersion}|${myEmail}`;
  if (aad !== expectedAad) {
    throw new HttpError(400, "Header otentikasi pesan (AAD) tidak sesuai.");
  }

  let replyToId: string | null = null;
  if (typeof body.replyToId === "string" && body.replyToId.trim()) {
    const candidate = assertUuid(body.replyToId.trim(), "Pesan balasan");
    const [targetMsg] = await q(
      "SELECT id FROM chat_messages WHERE id = $1 AND conversation_id = $2",
      [candidate, convId],
    );
    if (targetMsg) replyToId = candidate;
  }

  const [inserted] = await q(
    `INSERT INTO chat_messages
       (conversation_id, sender_user_id, sender_email, key_version, ciphertext, iv, aad, signature, reply_to_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     RETURNING id, seq, conversation_id, sender_email, key_version, ciphertext, iv, aad, signature, reply_to_id, deleted_at, edited_at, updated_at, created_at`,
    [convId, user.id, myEmail, keyVersion, ciphertext, iv, aad, signature, replyToId],
  );

  const seq = Number(inserted.seq);
  await q("UPDATE chat_conversations SET last_message_at = now(), updated_at = now() WHERE id = $1", [convId]);
  await touchUserPresence(user.id);
  await q(
    `UPDATE chat_participants
        SET last_read_seq = GREATEST(last_read_seq, $3),
            last_delivered_seq = GREATEST(last_delivered_seq, $3),
            typing_until = NULL
      WHERE conversation_id = $1 AND email_lower = $2`,
    [convId, myEmail, seq],
  );

  return { message: formatMessageRow(inserted) };
}

export async function editMessage(
  res: VercelResponse,
  user: SessionUser,
  rawConvId: string,
  rawMsgId: string,
  body: Record<string, any>,
) {
  await assertDistributedRateLimit(res, "chat-msg-edit", user.id, 30);
  const convId = assertUuid(rawConvId, "Percakapan");
  const msgId = assertUuid(rawMsgId, "Pesan");
  const myEmail = normalizeEmail(user.email);
  await requireActiveParticipant(convId, myEmail);

  const [existing] = await q(
    `SELECT id, sender_email, key_version, deleted_at, created_at
       FROM chat_messages
      WHERE id = $1 AND conversation_id = $2`,
    [msgId, convId],
  );
  if (!existing || existing.deleted_at) {
    throw new HttpError(404, "Pesan tidak ditemukan.");
  }
  if (String(existing.sender_email).toLowerCase() !== myEmail) {
    throw new HttpError(403, "Anda hanya dapat mengedit pesan yang Anda kirim sendiri.");
  }

  const createdMs = new Date(existing.created_at).getTime();
  if (!Number.isFinite(createdMs) || Date.now() - createdMs > EDIT_WINDOW_MS) {
    throw new HttpError(400, "Pesan hanya dapat diedit dalam 15 menit setelah dikirim.");
  }

  const keyVersion = Number(body.keyVersion);
  if (keyVersion !== Number(existing.key_version)) {
    throw new HttpError(409, "Versi kunci pesan tidak sesuai.");
  }

  const ciphertext = cleanShortString(body.ciphertext, MAX_CIPHERTEXT_CHARS, "Ciphertext pesan");
  const iv = cleanShortString(body.iv, 128, "IV pesan");
  const aad = cleanShortString(body.aad, 512, "AAD pesan");
  const signature = cleanShortString(body.signature, 512, "Tanda tangan pesan");
  const expectedAad = `${convId}|${keyVersion}|${myEmail}`;
  if (aad !== expectedAad) {
    throw new HttpError(400, "Header otentikasi pesan (AAD) tidak sesuai.");
  }

  const [updated] = await q(
    `UPDATE chat_messages
        SET ciphertext = $3,
            iv = $4,
            aad = $5,
            signature = $6,
            edited_at = now(),
            updated_at = now()
      WHERE id = $1 AND conversation_id = $2 AND sender_email = $7 AND deleted_at IS NULL
      RETURNING id, seq, conversation_id, sender_email, key_version, ciphertext, iv, aad, signature, reply_to_id, deleted_at, edited_at, updated_at, created_at`,
    [msgId, convId, ciphertext, iv, aad, signature, myEmail],
  );
  if (!updated) throw new HttpError(404, "Pesan tidak ditemukan atau tidak dapat diedit.");
  await q("UPDATE chat_conversations SET updated_at = now() WHERE id = $1", [convId]);
  return { message: formatMessageRow(updated) };
}

export async function deleteMessagesBatch(user: SessionUser, rawConvId: string, body: Record<string, any>) {
  const convId = assertUuid(rawConvId, "Percakapan");
  const myEmail = normalizeEmail(user.email);
  await requireActiveParticipant(convId, myEmail);

  const mode = body.mode === "for_everyone" ? "for_everyone" : body.mode === "for_me" ? "for_me" : "";
  if (!mode) throw new HttpError(400, "Mode penghapusan pesan tidak valid.");

  const rawIds = Array.isArray(body.messageIds) ? body.messageIds : [];
  const messageIds = [
    ...new Set(
      rawIds
        .filter((id): id is string => typeof id === "string" && UUID_RE.test(id.trim()))
        .map((id) => id.trim().toLowerCase()),
    ),
  ].slice(0, 100);
  if (messageIds.length === 0) {
    throw new HttpError(400, "Pilih minimal satu pesan untuk dihapus.");
  }

  const rows = await q(
    `SELECT id, sender_email
       FROM chat_messages
      WHERE conversation_id = $1 AND id = ANY($2::uuid[])`,
    [convId, messageIds],
  );
  if (rows.length === 0) {
    return { ok: true, mode, deletedIds: [] as string[] };
  }

  if (mode === "for_me") {
    const deletedIds = rows.map((r) => String(r.id));
    for (const id of deletedIds) {
      await q(
        `INSERT INTO chat_hidden_messages (email_lower, conversation_id, message_id)
         VALUES ($1, $2, $3)
         ON CONFLICT (email_lower, message_id) DO NOTHING`,
        [myEmail, convId, id],
      );
    }
    return { ok: true, mode, deletedIds };
  }

  if (rows.length > MAX_DELETE_FOR_EVERYONE) {
    throw new HttpError(400, "Hapus untuk semua orang maksimal 3 pesan sekaligus.");
  }
  if (rows.some((r) => String(r.sender_email).toLowerCase() !== myEmail)) {
    throw new HttpError(403, "Hapus untuk semua orang hanya berlaku untuk pesan Anda sendiri.");
  }

  const deletedRows = await q(
    `DELETE FROM chat_messages
      WHERE conversation_id = $1 AND sender_email = $2 AND id = ANY($3::uuid[])
      RETURNING id`,
    [convId, myEmail, rows.map((r) => String(r.id))],
  );
  const deletedIds = deletedRows.map((r) => String(r.id));
  for (const id of deletedIds) {
    await q(
      `INSERT INTO chat_deleted_events (conversation_id, message_id)
       VALUES ($1, $2)`,
      [convId, id],
    );
  }
  await q(
    `UPDATE chat_conversations
        SET last_message_at = (SELECT MAX(created_at) FROM chat_messages WHERE conversation_id = $1),
            updated_at = now()
      WHERE id = $1`,
    [convId],
  );

  return { ok: true, mode, deletedIds };
}

export async function deleteMessage(user: SessionUser, rawConvId: string, rawMsgId: string) {
  const convId = assertUuid(rawConvId, "Percakapan");
  const msgId = assertUuid(rawMsgId, "Pesan");
  const myEmail = normalizeEmail(user.email);
  await requireActiveParticipant(convId, myEmail);

  const [deleted] = await q(
    `DELETE FROM chat_messages
      WHERE id = $1 AND conversation_id = $2 AND sender_email = $3
      RETURNING id`,
    [msgId, convId, myEmail],
  );
  if (!deleted) throw new HttpError(404, "Pesan tidak ditemukan atau tidak dapat dihapus.");
  await q(
    `INSERT INTO chat_deleted_events (conversation_id, message_id)
     VALUES ($1, $2)`,
    [convId, msgId],
  );
  await q(
    `UPDATE chat_conversations
        SET last_message_at = (SELECT MAX(created_at) FROM chat_messages WHERE conversation_id = $1),
            updated_at = now()
      WHERE id = $1`,
    [convId],
  );
  return { ok: true, deletedId: msgId };
}

export async function markConversationRead(user: SessionUser, rawConvId: string, body: Record<string, any>) {
  const convId = assertUuid(rawConvId, "Percakapan");
  const myEmail = normalizeEmail(user.email);
  await requireActiveParticipant(convId, myEmail);
  await touchUserPresence(user.id);

  let targetSeq = Number(body.lastReadSeq ?? 0);
  if (!Number.isFinite(targetSeq) || targetSeq <= 0) {
    const [latest] = await q("SELECT COALESCE(MAX(seq), 0)::bigint AS max_seq FROM chat_messages WHERE conversation_id = $1", [
      convId,
    ]);
    targetSeq = Number(latest?.max_seq ?? 0);
  }
  const [updated] = await q(
    `UPDATE chat_participants
        SET last_read_seq = GREATEST(
              last_read_seq,
              LEAST($3::bigint, COALESCE((SELECT MAX(seq) FROM chat_messages WHERE conversation_id = $1), 0))
            ),
            last_delivered_seq = GREATEST(
              last_delivered_seq,
              LEAST($3::bigint, COALESCE((SELECT MAX(seq) FROM chat_messages WHERE conversation_id = $1), 0))
            )
      WHERE conversation_id = $1 AND email_lower = $2
      RETURNING last_read_seq`,
    [convId, myEmail, Math.max(0, Math.floor(targetSeq))],
  );
  return { ok: true, lastReadSeq: Number(updated?.last_read_seq ?? 0) };
}

export async function setTypingStatus(user: SessionUser, rawConvId: string, body: Record<string, any>) {
  const convId = assertUuid(rawConvId, "Percakapan");
  const myEmail = normalizeEmail(user.email);
  await requireActiveParticipant(convId, myEmail);
  await touchUserPresence(user.id);
  const typing = Boolean(body.typing);
  if (typing) {
    await q(
      `UPDATE chat_participants
          SET typing_until = now() + interval '5 seconds'
        WHERE conversation_id = $1 AND email_lower = $2 AND left_at IS NULL`,
      [convId, myEmail],
    );
  } else {
    await q(
      `UPDATE chat_participants
          SET typing_until = NULL
        WHERE conversation_id = $1 AND email_lower = $2 AND left_at IS NULL`,
      [convId, myEmail],
    );
  }
  return { ok: true };
}

export async function syncMessaging(user: SessionUser, searchParams: URLSearchParams) {
  const myEmail = normalizeEmail(user.email);
  const summaryOnly = searchParams.get("summaryOnly") === "1";
  const sinceSeq = Math.max(0, Math.floor(Number(searchParams.get("sinceSeq")) || 0));
  const sinceUpdatedAtRaw = searchParams.get("sinceUpdatedAt");
  const sinceUpdatedAt =
    sinceUpdatedAtRaw && !Number.isNaN(Date.parse(sinceUpdatedAtRaw))
      ? new Date(sinceUpdatedAtRaw).toISOString()
      : null;

  const [agg] = await q(
    `SELECT COALESCE(MAX(m.seq), 0)::bigint AS latest_seq,
            COALESCE(SUM(CASE WHEN m.seq > p.last_read_seq AND m.sender_email <> $1
                               AND NOT EXISTS (
                                 SELECT 1 FROM chat_hidden_messages hm
                                  WHERE hm.email_lower = $1 AND hm.message_id = m.id
                               )
                              THEN 1 ELSE 0 END), 0)::int AS unread_total,
            now() AS server_now
       FROM chat_participants p
       LEFT JOIN chat_messages m ON m.conversation_id = p.conversation_id
      WHERE p.email_lower = $1 AND p.left_at IS NULL`,
    [myEmail],
  );

  const latestSeq = Number(agg?.latest_seq ?? 0);
  const unreadTotal = Number(agg?.unread_total ?? 0);
  const serverNow = agg?.server_now ? new Date(agg.server_now).toISOString() : new Date().toISOString();

  // Tandai pengguna online serta pesan di seluruh percakapan aktif sebagai terkirim (delivered) ke perangkatnya.
  await touchUserPresence(user.id);
  await q(
    `UPDATE chat_participants p
        SET last_delivered_seq = GREATEST(
              p.last_delivered_seq,
              COALESCE((SELECT MAX(m.seq) FROM chat_messages m WHERE m.conversation_id = p.conversation_id), 0)
            )
      WHERE p.email_lower = $1 AND p.left_at IS NULL`,
    [myEmail],
  );

  if (summaryOnly) {
    return { latestSeq, unreadTotal, serverNow };
  }

  if (sinceSeq === 0) {
    await bindPendingParticipantUser(user);
  }

  const convRows = await q(
    `SELECT c.id
       FROM chat_conversations c
       JOIN chat_participants p ON p.conversation_id = c.id
      WHERE p.email_lower = $1 AND p.left_at IS NULL
      ORDER BY COALESCE(c.last_message_at, c.created_at) DESC
      LIMIT 150`,
    [myEmail],
  );
  const conversations = await hydrateConversationsByIds(
    convRows.map((r) => String(r.id)),
    myEmail,
  );

  let newMessages: any[] = [];
  if (sinceSeq > 0 || sinceUpdatedAt) {
    const msgRows = await q(
      `SELECT m.id, m.seq, m.conversation_id, m.sender_email, m.key_version, m.ciphertext, m.iv, m.aad, m.signature, m.reply_to_id, m.deleted_at, m.edited_at, m.updated_at, m.created_at
         FROM chat_messages m
         JOIN chat_participants p ON p.conversation_id = m.conversation_id
        WHERE p.email_lower = $1 AND p.left_at IS NULL
          AND (
            ($2::bigint > 0 AND m.seq > $2)
            OR ($3::timestamptz IS NOT NULL AND m.edited_at IS NOT NULL AND m.updated_at > $3::timestamptz)
          )
          AND NOT EXISTS (
            SELECT 1 FROM chat_hidden_messages hm
             WHERE hm.email_lower = $1 AND hm.message_id = m.id
          )
        ORDER BY m.seq ASC
        LIMIT 100`,
      [myEmail, sinceSeq, sinceUpdatedAt],
    );
    newMessages = msgRows.map(formatMessageRow);
  }

  let deletedMessageIds: string[] = [];
  if (sinceUpdatedAt) {
    const delRows = await q(
      `SELECT DISTINCT d.message_id
         FROM chat_deleted_events d
         JOIN chat_participants p ON p.conversation_id = d.conversation_id
        WHERE p.email_lower = $1 AND p.left_at IS NULL AND d.deleted_at > $2::timestamptz
        LIMIT 200`,
      [myEmail, sinceUpdatedAt],
    );
    deletedMessageIds = delRows.map((r) => String(r.message_id));
  }

  return {
    latestSeq,
    unreadTotal,
    serverNow,
    conversations,
    newMessages,
    deletedMessageIds,
  };
}
