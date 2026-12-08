import { createHash } from "node:crypto";
import type { VercelResponse } from "@vercel/node";
import { q } from "./db.js";
import { HttpError } from "./http.js";

const memoryBuckets = new Map<string, { count: number; resetAt: number }>();

function rateLimitKey(bucket: string, identifier: string): string {
  const hash = createHash("sha256")
    .update(`${process.env.SESSION_SECRET ?? ""}|rl|${bucket}|${identifier || "unknown"}`)
    .digest("hex")
    .slice(0, 32);
  return `${bucket}:${hash}`;
}

function checkMemoryRateLimit(key: string, maxRequests: number, windowMs: number): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  if (memoryBuckets.size > 1000) {
    for (const [k, entry] of memoryBuckets) {
      if (entry.resetAt <= now) memoryBuckets.delete(k);
    }
  }
  const entry = memoryBuckets.get(key);
  if (!entry || entry.resetAt <= now) {
    memoryBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSec: Math.max(1, Math.ceil(windowMs / 1000)) };
  }
  if (entry.count >= maxRequests) {
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) };
  }
  entry.count += 1;
  return { allowed: true, retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) };
}

async function checkUpstashRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number,
): Promise<{ allowed: boolean; retryAfterSec: number } | null> {
  const baseUrl = process.env.UPSTASH_REDIS_REST_URL?.trim().replace(/\/+$/, "");
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (!baseUrl || !token) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2000);
  try {
    const redisKey = `ulanganku:rl:${key}`;
    const response = await fetch(`${baseUrl}/pipeline`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify([
        ["INCR", redisKey],
        ["PEXPIRE", redisKey, windowMs, "NX"],
        ["PTTL", redisKey],
      ]),
      signal: controller.signal,
    });
    if (!response.ok) return null;
    const payload = (await response.json()) as Array<{ result?: unknown; error?: string }>;
    if (!Array.isArray(payload) || payload.some((item) => item?.error)) return null;
    const count = Number(payload[0]?.result);
    const pttl = Number(payload[2]?.result);
    if (!Number.isFinite(count)) return null;
    const retryAfterSec = Math.max(1, Math.ceil((Number.isFinite(pttl) && pttl > 0 ? pttl : windowMs) / 1000));
    return { allowed: count <= maxRequests, retryAfterSec };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Pembatas permintaan terdistribusi:
 * 1. Fast-path Upstash Redis REST bila UPSTASH_REDIS_REST_URL & TOKEN diatur.
 * 2. Upsert atomik pada tabel PostgreSQL `rate_limits` (Neon) sebagai store terdistribusi bawaan.
 * 3. Fallback ke memori lokal jika database sementara tidak terjangkau.
 */
export async function checkDistributedRateLimit(
  bucket: string,
  identifier: string,
  maxRequests: number,
  windowMs = 60_000,
): Promise<{ allowed: boolean; retryAfterSec: number }> {
  const key = rateLimitKey(bucket, identifier);

  const upstash = await checkUpstashRateLimit(key, maxRequests, windowMs);
  if (upstash) return upstash;

  try {
    const rows = await q<{ count: number; retry_after: number }>(
      `INSERT INTO rate_limits (bucket_key, count, reset_at)
       VALUES ($1, 1, now() + ($2::int * interval '1 millisecond'))
       ON CONFLICT (bucket_key) DO UPDATE
         SET count = CASE WHEN rate_limits.reset_at <= now() THEN 1 ELSE rate_limits.count + 1 END,
             reset_at = CASE WHEN rate_limits.reset_at <= now() THEN now() + ($2::int * interval '1 millisecond') ELSE rate_limits.reset_at END
       RETURNING count, GREATEST(1, CEIL(EXTRACT(EPOCH FROM (reset_at - now()))))::int AS retry_after`,
      [key, windowMs],
    );
    if (Math.random() < 0.01) {
      q("DELETE FROM rate_limits WHERE reset_at < now() - interval '5 minutes'").catch(() => {});
    }
    const row = rows[0];
    if (row) {
      const count = Number(row.count);
      const retryAfterSec = Math.max(1, Number(row.retry_after) || Math.ceil(windowMs / 1000));
      return { allowed: count <= maxRequests, retryAfterSec };
    }
  } catch {
    // Fallback ke memori lokal agar layanan tetap berjalan bila DB mengalami gangguan sesaat.
  }

  return checkMemoryRateLimit(key, maxRequests, windowMs);
}

export async function assertDistributedRateLimit(
  res: VercelResponse,
  bucket: string,
  identifier: string,
  maxRequests: number,
  opts: { windowMs?: number; message?: string } = {},
): Promise<void> {
  const { allowed, retryAfterSec } = await checkDistributedRateLimit(
    bucket,
    identifier,
    maxRequests,
    opts.windowMs ?? 60_000,
  );
  if (!allowed) {
    res.setHeader("Retry-After", String(retryAfterSec));
    throw new HttpError(429, opts.message ?? "Terlalu banyak permintaan. Tunggu sebentar lalu coba lagi.");
  }
}
