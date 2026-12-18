import { createHash, timingSafeEqual } from "node:crypto";
import type { VercelRequest, VercelResponse } from "@vercel/node";

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Perbandingan string konstan-waktu (aman dari timing attack). */
export function safeEqual(a: string, b: string): boolean {
  const hashA = createHash("sha256").update(a).digest();
  const hashB = createHash("sha256").update(b).digest();
  return timingSafeEqual(hashA, hashB);
}

export function json(res: VercelResponse, status: number, data: unknown) {
  res.status(status);
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.send(JSON.stringify(data));
}

const VALID_HOST_RE = /^[a-z0-9.-]+(?::\d{1,5})?$/i;

/** Origin saat ini, mengikuti domain tempat aplikasi diakses. */
export function getOrigin(req: VercelRequest): string {
  const forwardedProto = String(req.headers["x-forwarded-proto"] ?? "").split(",")[0].trim().toLowerCase();
  const rawHost = String(req.headers["x-forwarded-host"] ?? req.headers.host ?? "").split(",")[0].trim();
  const fallbackHost = String(req.headers.host ?? "").split(",")[0].trim();
  const host = VALID_HOST_RE.test(rawHost)
    ? rawHost
    : VALID_HOST_RE.test(fallbackHost)
      ? fallbackHost
      : "localhost";
  const isLocal = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host);
  const proto = forwardedProto === "http" || forwardedProto === "https" ? forwardedProto : (isLocal ? "http" : "https");
  return `${proto}://${host}`;
}

export function getIp(req: VercelRequest): string {
  const vercelIp = String(req.headers["x-vercel-forwarded-for"] ?? "").split(",")[0].trim();
  if (vercelIp) return vercelIp;
  const realIp = String(req.headers["x-real-ip"] ?? "").split(",")[0].trim();
  if (realIp) return realIp;
  const forwarded = String(req.headers["x-forwarded-for"] ?? "").split(",")[0].trim();
  return forwarded || req.socket?.remoteAddress || "";
}

/** Samarkan IP: hanya dua blok terakhir yang terlihat. */
export function maskIp(ip: string): string {
  if (!ip) return "•••";
  if (ip.includes(":")) {
    const parts = ip.split(":").filter(Boolean);
    return `•••:${parts.slice(-1)[0] ?? ""}`;
  }
  const parts = ip.split(".");
  if (parts.length !== 4) return "•••";
  return `•••.•••.${parts[2]}.${parts[3]}`;
}

export function parseCookies(req: VercelRequest): Record<string, string> {
  const header = req.headers.cookie;
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    const key = part.slice(0, index).trim();
    const rawVal = part.slice(index + 1).trim();
    try {
      out[key] = decodeURIComponent(rawVal);
    } catch {
      out[key] = rawVal;
    }
  }
  return out;
}

export function serializeCookie(
  name: string,
  value: string,
  options: { maxAge?: number; secure: boolean },
) {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
  ];
  if (options.maxAge !== undefined) parts.push(`Max-Age=${options.maxAge}`);
  if (options.secure) parts.push("Secure");
  return parts.join("; ");
}

/** Hanya izinkan redirect ke path internal. */
export function safeNext(value: unknown, fallback = "/dashboard"): string {
  if (typeof value !== "string") return fallback;
  // "|" adalah pemisah di cookie state OAuth; mengizinkannya membuka injeksi nilai nonce/flow (mis. "mcp:<id>").
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\") || value.includes("|") || /[\u0000-\u001f\u007f]/.test(value)) return fallback;
  return value;
}
