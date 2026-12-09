import { getLanguage, tr } from "./preferences";

const locale = () => (getLanguage() === "en" ? "en-US" : "id-ID");

export const formatNumber = (value: number | null | undefined) =>
  value === null || value === undefined ? "–" : new Intl.NumberFormat(locale(), { maximumFractionDigits: 1 }).format(value);

export function greeting(date = new Date()) {
  const hour = date.getHours();
  if (hour < 11) return tr("Selamat pagi", "Good morning");
  if (hour < 15) return tr("Selamat siang", "Good afternoon");
  if (hour < 19) return tr("Selamat sore", "Good afternoon");
  return tr("Selamat malam", "Good evening");
}

export const formatDateLong = (date = new Date()) =>
  new Intl.DateTimeFormat(locale(), { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(date);

export const formatDateShort = (iso: string) =>
  new Intl.DateTimeFormat(locale(), { day: "numeric", month: "short", year: "numeric" }).format(new Date(iso));

export function timeAgo(iso: string, now = Date.now()) {
  const seconds = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (seconds < 30) return tr("Baru saja", "Just now");
  if (seconds < 60) return tr(`${seconds} dtk lalu`, `${seconds}s ago`);
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return tr(`${minutes} mnt lalu`, `${minutes}m ago`);
  const hours = Math.round(minutes / 60);
  if (hours < 24) return tr(`${hours} jam lalu`, `${hours}h ago`);
  const days = Math.round(hours / 24);
  if (days < 30) return tr(`${days} hari lalu`, `${days}d ago`);
  return formatDateShort(iso);
}

export function formatClock(totalSeconds: number) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(sec).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function formatBanDuration(minutes: number) {
  const total = Math.max(1, Math.round(minutes));
  const days = Math.floor(total / 1440);
  const hours = Math.floor((total % 1440) / 60);
  const mins = total % 60;
  const parts: string[] = [];
  if (days > 0) parts.push(`${days} ${tr("hari", "d")}`);
  if (hours > 0) parts.push(`${hours} ${tr("jam", "h")}`);
  if (mins > 0 || parts.length === 0) parts.push(`${mins} ${tr("menit", "min")}`);
  return parts.join(" ");
}

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("") || "?";

export function slugify(value: string) {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
}

export const statusLabel = { draft: "Draft", published: "Aktif", closed: "Ditutup" } as const;

export function getStatusLabel(status: "draft" | "published" | "closed") {
  if (status === "draft") return tr("Draft", "Draft");
  if (status === "published") return tr("Aktif", "Active");
  return tr("Ditutup", "Closed");
}

/** Netralisir sel CSV agar tidak dieksekusi sebagai rumus saat dibuka di Excel/Sheets. */
export function sanitizeCsvCell(cell: string | number | null | undefined): string {
  if (cell === null || cell === undefined) return "";
  if (typeof cell === "number") return Number.isFinite(cell) ? String(cell) : "";
  const cleaned = String(cell)
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[\u0000-\u001F\u007F-\u009F]/g, "");
  const safe = /^[\s]*[=+\-@\t\r]/.test(cleaned) ? `'${cleaned}` : cleaned;
  return safe.replace(/"/g, '""');
}

export function downloadCsv(filename: string, rows: (string | number | null)[][]) {
  // Titik koma sebagai pemisah agar terbuka benar di Excel lokal Indonesia.
  const body = rows
    .map((row) => row.map((cell) => `"${sanitizeCsvCell(cell)}"`).join(";"))
    .join("\r\n");
  const blob = new Blob(["\ufeff" + body], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
