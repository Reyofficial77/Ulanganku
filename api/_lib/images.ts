import { safeUploadName } from "./attachments.js";
import { q } from "./db.js";
import { HttpError } from "./http.js";

export const IMAGE_MAX_BYTES = 1_500_000;
export const IMAGE_QUOTA = 400;

export function detectMime(buffer: Buffer): "image/jpeg" | "image/png" | "image/webp" | null {
  if (buffer.length > 12 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "image/jpeg";
  if (buffer.length > 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (buffer.length > 12 && buffer.subarray(0, 4).toString() === "RIFF" && buffer.subarray(8, 12).toString() === "WEBP") return "image/webp";
  return null;
}

export async function saveUploadedImage(userId: string, rawDataUrl: unknown, rawFilename?: unknown) {
  const dataUrl = String(rawDataUrl ?? "").trim();
  const match = /^data:image\/(?:jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!match) throw new HttpError(400, "Format gambar harus JPG, PNG, atau WebP.");
  const buffer = Buffer.from(match[1], "base64");
  if (buffer.length > IMAGE_MAX_BYTES) throw new HttpError(413, "Ukuran gambar maksimal 1,5 MB.");
  const mime = detectMime(buffer);
  if (!mime) throw new HttpError(400, "File bukan gambar yang valid.");

  const [count] = await q("SELECT count(*)::int AS n FROM images WHERE owner_id = $1", [userId]);
  if (Number(count.n) >= IMAGE_QUOTA) throw new HttpError(400, "Batas jumlah gambar tercapai.");

  const ext = mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg";
  const filename = safeUploadName(rawFilename, Number(count.n) + 1, ext);
  const rows = await q(
    "INSERT INTO images (owner_id, mime, data, size, filename) VALUES ($1, $2, $3, $4, $5) RETURNING id",
    [userId, mime, match[1], buffer.length, filename],
  );
  const id = String(rows[0].id);
  return {
    id,
    url: `/api/img/${id}`,
    mime,
    size: buffer.length,
    filename,
  };
}

export async function listUserImages(userId: string, rawLimit = 30) {
  const limit = Number.isInteger(rawLimit) ? Math.min(100, Math.max(1, rawLimit)) : 30;
  const rows = await q(
    `SELECT id, mime, size, filename, created_at
       FROM images
      WHERE owner_id = $1
      ORDER BY created_at DESC
      LIMIT $2`,
    [userId, limit],
  );
  return {
    images: rows.map((row) => ({
      id: String(row.id),
      url: `/api/img/${String(row.id)}`,
      mime: String(row.mime),
      size: Number(row.size),
      filename: (row.filename as string | null) ?? null,
      createdAt: row.created_at,
    })),
  };
}
