import { neon } from "@neondatabase/serverless";
import { HttpError } from "./http.js";

// Financial data must stay on one database. Never use the application failover here.
let client: ReturnType<typeof neon> | undefined;
let clientUrl = "";

export async function aiQuery<T = Record<string, any>>(sql: string, params: unknown[] = []): Promise<T[]> {
  const url = process.env.AI_DATABASE_URL?.trim();
  if (!url) throw new HttpError(503, "Database Ulanganku AI belum dikonfigurasi.");
  if (!client || clientUrl !== url) {
    client = neon(url);
    clientUrl = url;
  }
  try {
    return await client.query(sql, params) as unknown as T[];
  } catch (error) {
    const code = String((error as { code?: string })?.code ?? "");
    console.error("AI database query failed", { code: code || "unknown" });
    if (code === "42P01") {
      const message = String((error as { message?: string })?.message ?? "");
      const missingObject = message.match(/relation ["']([^"']+)["'] does not exist/i)?.[1];
      console.error("AI schema object is missing", { object: missingObject ?? "unknown" });
      throw new HttpError(503, `Skema database AI belum lengkap${missingObject ? `: ${missingObject}` : ""}. Jalankan ulang ai-schema.sql pada AI_DATABASE_URL.`);
    }
    if (code === "28P01" || code === "3D000") throw new HttpError(503, "Koneksi AI_DATABASE_URL salah atau database belum tersedia.");
    throw new HttpError(503, "Database AI tidak dapat dihubungi. Periksa AI_DATABASE_URL dan skema database.");
  }
}

export async function consumeFreeMcpCall(userId: string): Promise<void> {
  await aiQuery(`CREATE TABLE IF NOT EXISTS ai_mcp_daily_usage (
    user_id TEXT NOT NULL,
    period_start DATE NOT NULL,
    calls INTEGER NOT NULL DEFAULT 0 CHECK (calls >= 0),
    PRIMARY KEY (user_id, period_start)
  )`);
  const rows = await aiQuery(`INSERT INTO ai_mcp_daily_usage (user_id, period_start, calls)
    VALUES ($1, ((now() AT TIME ZONE 'Asia/Jakarta') - interval '6 hours')::date, 1)
    ON CONFLICT (user_id, period_start) DO UPDATE
    SET calls = ai_mcp_daily_usage.calls + 1
    WHERE ai_mcp_daily_usage.calls < 10
    RETURNING calls`, [userId]);
  if (!rows.length) throw new HttpError(429, "Batas 10 panggilan MCP akun Free per hari telah tercapai. Reset pukul 06.00 WIB.");
}
