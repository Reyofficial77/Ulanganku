import { createHash, randomBytes } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { qAuth } from "./db.js";
import { HttpError, parseCookies, serializeCookie } from "./http.js";

export const SESSION_COOKIE = "ulanganku_session";
export const STATE_COOKIE = "ulanganku_oauth";
export const PARTICIPANT_COOKIE = "ulanganku_participant";
const SESSION_SECONDS = 60 * 60 * 24 * 30;
const PARTICIPANT_SECONDS = 60 * 60 * 24 * 180;
const PARTICIPANT_ID_RE = /^[A-Za-z0-9_-]{16,64}$/;

export type SessionUser = {
  id: string;
  email: string;
  name: string;
  picture: string | null;
  authSource?: "cookie" | "mcp";
};

function secretKey() {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("SESSION_SECRET belum diatur (minimal 32 karakter).");
  }
  return new TextEncoder().encode(secret);
}

export async function createSessionCookie(user: SessionUser, secure: boolean) {
  const token = await new SignJWT({
    email: user.email,
    name: user.name,
    picture: user.picture,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setJti(randomBytes(16).toString("hex"))
    .setSubject(user.id)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_SECONDS}s`)
    .sign(secretKey());
  return serializeCookie(SESSION_COOKIE, token, { maxAge: SESSION_SECONDS, secure });
}

export function clearSessionCookie(secure: boolean) {
  return serializeCookie(SESSION_COOKIE, "", { maxAge: 0, secure });
}

export async function createParticipantCookie(participantId: string, secure: boolean) {
  const token = await new SignJWT({ typ: "participant" })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(participantId)
    .setIssuedAt()
    .setExpirationTime(`${PARTICIPANT_SECONDS}s`)
    .sign(secretKey());
  return serializeCookie(PARTICIPANT_COOKIE, token, { maxAge: PARTICIPANT_SECONDS, secure });
}

export async function getParticipantId(req: VercelRequest): Promise<string | null> {
  const token = parseCookies(req)[PARTICIPANT_COOKIE];
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secretKey(), { algorithms: ["HS256"] });
    if (payload.typ !== "participant" || typeof payload.sub !== "string") return null;
    return PARTICIPANT_ID_RE.test(payload.sub) ? payload.sub : null;
  } catch {
    return null;
  }
}

function appendCookie(res: VercelResponse, cookie: string) {
  const prev = res.getHeader("Set-Cookie");
  if (!prev) {
    res.setHeader("Set-Cookie", cookie);
  } else if (Array.isArray(prev)) {
    res.setHeader("Set-Cookie", [...prev.map(String), cookie]);
  } else {
    res.setHeader("Set-Cookie", [String(prev), cookie]);
  }
}

export async function ensureParticipantId(req: VercelRequest, res: VercelResponse, secure: boolean): Promise<string> {
  const existing = await getParticipantId(req);
  if (existing) return existing;
  const id = randomBytes(16).toString("hex");
  const cookie = await createParticipantCookie(id, secure);
  appendCookie(res, cookie);
  return id;
}

export async function revokeSessionFromRequest(req: VercelRequest): Promise<void> {
  const token = parseCookies(req)[SESSION_COOKIE];
  if (!token) return;
  try {
    const { payload } = await jwtVerify(token, secretKey(), { algorithms: ["HS256"] });
    if (payload.typ === "participant") return;
    if (typeof payload.jti === "string" && payload.jti && typeof payload.exp === "number") {
      await qAuth(
        `INSERT INTO revoked_sessions (jti, user_id, expires_at)
         VALUES ($1, $2, to_timestamp($3))
         ON CONFLICT (jti) DO NOTHING`,
        [payload.jti, typeof payload.sub === "string" ? payload.sub : null, payload.exp],
      );
      if (Math.random() < 0.1) {
        qAuth("DELETE FROM revoked_sessions WHERE expires_at < now()").catch(() => {});
      }
    }
  } catch {
    // Abaikan error revokasi saat token tidak valid atau DB sedang tidak tersedia.
  }
}

export function serializeSessionStateCookie(state: string, next: string, nonce: string, secure: boolean) {
  return serializeCookie(STATE_COOKIE, `${state}|${next}|${nonce}`, { maxAge: 600, secure });
}

export function extractMcpBearerToken(req: VercelRequest): string | null {
  const auth = String(req.headers.authorization ?? "").trim();
  const match = /^Bearer\s+(ul_mcp_[0-9a-f]{64})$/i.exec(auth);
  return match ? match[1].toLowerCase() : null;
}

export async function getSession(req: VercelRequest): Promise<SessionUser | null> {
  const authHeader = String(req.headers.authorization ?? "").trim();
  if (/^Bearer\s+/i.test(authHeader)) {
    const mcpToken = extractMcpBearerToken(req);
    if (!mcpToken) return null;
    try {
      const tokenHash = createHash("sha256").update(mcpToken).digest("hex");
      const rows = await qAuth(
        `SELECT u.id, u.email, u.name, u.picture, t.id AS token_id
         FROM mcp_tokens t
         JOIN users u ON u.id = t.user_id
         WHERE t.token_hash = $1 AND t.revoked_at IS NULL AND t.expires_at > now()
         LIMIT 1`,
        [tokenHash],
      );
      if (!rows[0]) return null;
      qAuth("UPDATE mcp_tokens SET last_used_at = now() WHERE id = $1", [rows[0].token_id]).catch(() => {});
      return {
        id: String(rows[0].id),
        email: String(rows[0].email ?? ""),
        name: String(rows[0].name ?? ""),
        picture: rows[0].picture ? String(rows[0].picture) : null,
        authSource: "mcp",
      };
    } catch {
      return null;
    }
  }

  const token = parseCookies(req)[SESSION_COOKIE];
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secretKey(), { algorithms: ["HS256"] });
    if (!payload.sub || payload.typ === "participant") return null;
    if (typeof payload.jti === "string" && payload.jti) {
      const revoked = await qAuth(
        "SELECT 1 FROM revoked_sessions WHERE jti = $1 AND expires_at > now() LIMIT 1",
        [payload.jti],
      );
      if (revoked[0]) return null;
    }
    return {
      id: payload.sub,
      email: String(payload.email ?? ""),
      name: String(payload.name ?? ""),
      picture: payload.picture ? String(payload.picture) : null,
      authSource: "cookie",
    };
  } catch {
    return null;
  }
}

export async function requireUser(req: VercelRequest): Promise<SessionUser> {
  const user = await getSession(req);
  if (!user) throw new HttpError(401, "Silakan masuk terlebih dahulu.");
  return user;
}

export function requireCookieAuth(user: SessionUser): void {
  if (user.authSource === "mcp") {
    throw new HttpError(403, "Endpoint ini hanya tersedia melalui sesi browser (bukan token MCP).");
  }
}

/** Tolak request mutasi dari origin lain (perlindungan CSRF tambahan). */
export function assertSameOrigin(req: VercelRequest) {
  const method = (req.method ?? "GET").toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return;
  const fetchSite = String(req.headers["sec-fetch-site"] ?? "").trim().toLowerCase();
  if (fetchSite === "cross-site") {
    throw new HttpError(403, "Origin tidak diizinkan.");
  }
  const sourceHeader = req.headers.origin || req.headers.referer;
  if (!sourceHeader) {
    const contentType = String(req.headers["content-type"] ?? "").split(";")[0].trim().toLowerCase();
    if (
      contentType === "application/x-www-form-urlencoded" ||
      contentType === "multipart/form-data" ||
      contentType === "text/plain"
    ) {
      throw new HttpError(403, "Content-Type tidak diizinkan tanpa origin.");
    }
    return;
  }
  const allowedHosts = [req.headers["x-forwarded-host"], req.headers.host]
    .flatMap((value) => String(value ?? "").split(","))
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
  const forwardedProto = String(req.headers["x-forwarded-proto"] ?? "").split(",")[0].trim().toLowerCase();
  const expectedProto = forwardedProto === "http" || forwardedProto === "https" ? `${forwardedProto}:` : null;
  try {
    const parsedSource = new URL(String(sourceHeader));
    const sourceHost = parsedSource.host.toLowerCase();
    if (!allowedHosts.includes(sourceHost)) throw new Error();
    if (req.headers.origin && expectedProto && parsedSource.protocol !== expectedProto) {
      throw new Error();
    }
  } catch {
    throw new HttpError(403, "Origin tidak diizinkan.");
  }
}

export function setCookie(res: VercelResponse, ...cookies: string[]) {
  res.setHeader("Set-Cookie", cookies);
}
