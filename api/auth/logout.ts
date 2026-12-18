import type { VercelRequest, VercelResponse } from "@vercel/node";

/**
 * Dedicated logout endpoint. Keep this handler independent from the shared API,
 * JWT verification, and database modules so logout still works during outages.
 */
export default async function logoutHandler(req: VercelRequest, res: VercelResponse) {
  if ((req.method ?? "GET").toUpperCase() !== "POST") {
    res.setHeader("Allow", "POST");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    return res.status(405).json({ error: "Metode tidak diizinkan." });
  }

  const fetchSite = String(req.headers["sec-fetch-site"] ?? "").trim().toLowerCase();
  if (fetchSite === "cross-site") {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    return res.status(403).json({ error: "Origin tidak diizinkan." });
  }

  const sourceHeader = req.headers.origin || req.headers.referer;
  if (!sourceHeader) {
    const contentType = String(req.headers["content-type"] ?? "").split(";")[0].trim().toLowerCase();
    if (
      contentType === "application/x-www-form-urlencoded" ||
      contentType === "multipart/form-data" ||
      contentType === "text/plain"
    ) {
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("X-Content-Type-Options", "nosniff");
      return res.status(403).json({ error: "Content-Type tidak diizinkan tanpa origin." });
    }
  } else {
    const allowedHosts = [req.headers["x-forwarded-host"], req.headers.host]
      .flatMap((value) => String(value ?? "").split(","))
      .map((value) => value.trim().toLowerCase())
      .filter(Boolean);
    try {
      const sourceHost = new URL(String(sourceHeader)).host.toLowerCase();
      if (!allowedHosts.includes(sourceHost)) {
        res.setHeader("Cache-Control", "no-store");
        res.setHeader("X-Content-Type-Options", "nosniff");
        return res.status(403).json({ error: "Origin tidak diizinkan." });
      }
    } catch {
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("X-Content-Type-Options", "nosniff");
      return res.status(403).json({ error: "Origin tidak diizinkan." });
    }
  }

  try {
    const { getSession, revokeSessionFromRequest } = await import("../_lib/session.js");
    const session = await getSession(req).catch(() => null);
    await revokeSessionFromRequest(req);
    if (session?.id) {
      const { q } = await import("../_lib/db.js");
      await q("UPDATE users SET last_seen_at = NULL WHERE id = $1", [session.id]).catch(() => {});
    }
  } catch {
    // Logout tetap harus menghapus cookie meskipun database/konfigurasi sedang bermasalah.
  }

  const forwardedProto = String(req.headers["x-forwarded-proto"] ?? "")
    .split(",")[0]
    .trim()
    .toLowerCase();
  const host = String(req.headers["x-forwarded-host"] ?? req.headers.host ?? "")
    .split(",")[0]
    .trim()
    .toLowerCase();
  const secure = forwardedProto === "https" || process.env.VERCEL === "1" || host.endsWith(".vercel.app");
  const secureFlag = secure ? "; Secure" : "";
  const expiredCookies = [
    `ulanganku_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT${secureFlag}`,
    `ulanganku_oauth=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT${secureFlag}`,
  ];

  res.setHeader("Set-Cookie", expiredCookies);
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  return res.status(200).json({ ok: true });
}
