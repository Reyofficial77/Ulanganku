import { Badwords } from "indonesian-badwords";
import { boundedEvasion, latinLookalikes } from "indonesian-badwords/evasion";
import { describePreset } from "indonesian-badwords/presets";
import { tr } from "./preferences";

export const COMMENT_MIN = 1;
export const COMMENT_MAX = 500;

const CONTROL_CHARS_RE = /[\u0000-\u0009\u000B\u000C\u000E-\u001F\u007F-\u009F]/;
const BIDI_CHARS_RE = /[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/;
const INVISIBLE_FORMAT_RE = /[\u00AD\u034F\u180E\u200B-\u200D\u2060-\u2064\uFEFF\uFFF0-\uFFFF]/;
const STACKED_MARKS_RE = /\p{Mn}{3,}/u;
const URL_SPAM_RE =
  /(?:https?:\/\/|www\.|\bt\.me\/|\bwa\.me\/|\bbit\.ly\/|\btinyurl\.com\/|(?:^|\s)[a-z0-9-]+\.(?:com|net|org|co\.id|my\.id|web\.id|ac\.id|sch\.id|xyz|io|gg|ly|tk|site|online|link|click|app|dev)(?:\/|\b))/i;
const EXCESSIVE_REPEAT_RE = /(.)\1{9,}/u;

const EXTRA_BADWORDS = [
  // Umpatan & bahasa kasar Jawa / daerah / gaul yang sering lolos kamus standar
  "cocot", "nyocot", "cocote", "cocotmu", "bacot", "bacod", "mbacot", "bacotan",
  "cangkem", "cangkeme", "cangkemu", "ndasmu", "matamu", "dengkulmu", "picek",
  "gathel", "gathul", "jancok", "jancuk", "dancok", "dancuk", "diancok", "diancuk",
  "tempek", "turuk", "taek", "taik", "modar", "mampus", "pekok", "gemblung",
  "anjir", "anjg", "ajg", "njir", "njing", "bgst", "bgsd", "kntl", "mmk", "ppk",
  "ngntd", "ngentod", "ngtd", "tlol", "begok", "goblog", "geblek", "bloon",
  "colmek", "coli", "sange", "sangek", "bokep", "lonte", "jablay", "pelacur",
  "kampret", "keparat", "brengsek", "bangke", "bajingan", "bangsat", "biadab", "bedebah",
  // Inggris umum
  "fuck", "fck", "fuk", "shit", "bitch", "asshole", "bastard", "dick", "pussy", "stfu", "wtf", "kys",
];

const preset = describePreset("child-safe");
const badwordsChecker = new Badwords({
  ...preset.options,
  evasion: boundedEvasion({
    separators: preset.evasion?.separators ?? { characters: [" ", ".", "_", "-", "*", "/"], maxGap: 1, maxTotal: 8 },
    repetitions: { maxExtraPerLetter: 4, maxTotal: 12 },
    confusables: preset.evasion?.confusables ?? { mappings: latinLookalikes, maxTotal: 2 },
    leetspeak: { maxTotal: 4 },
  }),
});
badwordsChecker.addWords(EXTRA_BADWORDS);

export type CommentValidationResult = { ok: true; value: string } | { ok: false; error: string };

/** Validasi dan filter kata kasar/spam untuk kolom komentar di browser. */
export function validateCommentContent(raw: string): CommentValidationResult {
  if (typeof raw !== "string") {
    return { ok: false, error: tr("Komentar tidak valid.", "Comment is invalid.") };
  }
  if (raw.length > COMMENT_MAX * 2) {
    return {
      ok: false,
      error: tr(`Komentar maksimal ${COMMENT_MAX} karakter.`, `Comment may be at most ${COMMENT_MAX} characters.`),
    };
  }
  if (CONTROL_CHARS_RE.test(raw) || BIDI_CHARS_RE.test(raw) || STACKED_MARKS_RE.test(raw)) {
    return {
      ok: false,
      error: tr("Komentar mengandung karakter yang tidak diizinkan.", "Comment contains disallowed characters."),
    };
  }
  if (INVISIBLE_FORMAT_RE.test(raw)) {
    return {
      ok: false,
      error: tr("Komentar mengandung karakter tersembunyi yang tidak diizinkan.", "Comment contains disallowed hidden characters."),
    };
  }

  const normalized = raw
    .replace(/\u00A0/g, " ")
    .replace(/\r\n?/g, "\n")
    .normalize("NFC")
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trimEnd())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  if (normalized.length < COMMENT_MIN) {
    return { ok: false, error: tr("Komentar tidak boleh kosong.", "Comment cannot be empty.") };
  }
  if (normalized.length > COMMENT_MAX) {
    return {
      ok: false,
      error: tr(`Komentar maksimal ${COMMENT_MAX} karakter.`, `Comment may be at most ${COMMENT_MAX} characters.`),
    };
  }
  if (EXCESSIVE_REPEAT_RE.test(normalized)) {
    return {
      ok: false,
      error: tr("Komentar terlalu banyak mengulang karakter yang sama.", "Comment repeats the same character too many times."),
    };
  }
  if (URL_SPAM_RE.test(normalized)) {
    return {
      ok: false,
      error: tr("Komentar tidak boleh mengandung tautan atau alamat situs.", "Comment cannot contain links or website URLs."),
    };
  }

  const flattened = normalized.replace(/\n+/g, " ");
  const punctStripped = flattened.replace(/['\u2019"`~]/g, "");
  if (badwordsChecker.flag(flattened) || badwordsChecker.flag(punctStripped)) {
    return {
      ok: false,
      error: tr(
        "Komentar mengandung kata kasar atau tidak pantas. Gunakan bahasa yang sopan.",
        "Comment contains profanity or inappropriate language. Please keep it polite.",
      ),
    };
  }

  return { ok: true, value: normalized };
}
