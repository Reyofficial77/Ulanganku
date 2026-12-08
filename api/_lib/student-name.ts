import { Badwords } from "indonesian-badwords";
import { boundedEvasion, latinLookalikes } from "indonesian-badwords/evasion";
import { describePreset } from "indonesian-badwords/presets";
import { HttpError } from "./http.js";

export const STUDENT_NAME_MIN = 2;
export const STUDENT_NAME_MAX = 60;

const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F-\u009F]/;
const BIDI_CHARS_RE = /[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/;
const INVISIBLE_FORMAT_RE = /[\u00AD\u034F\u180E\u200B-\u200D\u2060-\u2064\uFEFF\uFFF0-\uFFFF]|\p{Cf}/u;
const STACKED_MARKS_RE = /\p{Mn}{2,}/u;
const ALLOWED_NAME_RE = /^[A-Za-zÀ-ÖØ-öø-ÿ](?:[A-Za-zÀ-ÖØ-öø-ÿ0-9 .'\u2019-]*[A-Za-zÀ-ÖØ-öø-ÿ0-9.])?$/;
const LATIN_LETTER_RE = /[A-Za-zÀ-ÖØ-öø-ÿ]/g;
const DIGIT_RE = /[0-9]/g;
const CONSECUTIVE_PUNCT_RE = /[.'\u2019-]{2,}/;
const BAD_APOSTROPHE_RE = /(?:^|[^A-Za-zÀ-ÖØ-öø-ÿ])['\u2019]|['\u2019](?:$|[^A-Za-zÀ-ÖØ-öø-ÿ])/;
const BAD_PERIOD_RE = /(?:^|[^A-Za-zÀ-ÖØ-öø-ÿ])\./;
const BAD_HYPHEN_SPACING_RE = /(?: -\S|\S- )/;
const REPEATED_CHAR_RE = /(.)\1{4,}/i;
const URL_SPAM_RE =
  /(?:^| )www\.|\bhttps?\b|(?:^| )[a-z0-9-]+\.(?:com|net|org|co\.id|my\.id|web\.id|ac\.id|sch\.id|xyz|io|gg|ly|tk|site|online|link|click|app|dev)\b/i;
const RESERVED_PROTOTYPE_RE = /^(?:__proto__|constructor|prototype|tostring|valueof)$/i;

const preset = describePreset("child-safe");
const badwordsChecker = new Badwords({
  ...preset.options,
  evasion: boundedEvasion({
    separators: preset.evasion?.separators ?? { characters: [" ", ".", "_", "-"], maxGap: 1, maxTotal: 8 },
    repetitions: { maxExtraPerLetter: 4, maxTotal: 12 },
    confusables: preset.evasion?.confusables ?? { mappings: latinLookalikes, maxTotal: 2 },
    leetspeak: { maxTotal: 4 },
  }),
});

/** Validasi ketat dan penyaringan kata kasar untuk kolom nama peserta ulangan. */
export function validateStudentName(raw: unknown): string {
  if (typeof raw !== "string") {
    throw new HttpError(400, "Nama lengkap tidak valid.");
  }
  if (raw.length > 120) {
    throw new HttpError(400, "Nama harus 2–60 karakter.");
  }
  if (CONTROL_CHARS_RE.test(raw) || BIDI_CHARS_RE.test(raw) || STACKED_MARKS_RE.test(raw)) {
    throw new HttpError(400, "Nama mengandung karakter yang tidak diizinkan.");
  }
  if (INVISIBLE_FORMAT_RE.test(raw)) {
    throw new HttpError(400, "Nama mengandung karakter tersembunyi yang tidak diizinkan.");
  }

  const normalizedSpaces = raw.replace(/\u00A0/g, " ");
  const nfc = normalizedSpaces.normalize("NFC");
  if (nfc.normalize("NFKC") !== nfc) {
    throw new HttpError(400, "Nama mengandung karakter yang tidak diizinkan.");
  }

  const name = nfc.trim().replace(/ +/g, " ");
  if (name.length < STUDENT_NAME_MIN || name.length > STUDENT_NAME_MAX) {
    throw new HttpError(400, "Nama harus 2–60 karakter.");
  }

  if (!ALLOWED_NAME_RE.test(name)) {
    throw new HttpError(
      400,
      "Nama hanya boleh berisi huruf, angka, spasi, titik (.), tanda hubung (-), atau apostrof (').",
    );
  }

  const letters = (name.match(LATIN_LETTER_RE) ?? []).length;
  const digits = (name.match(DIGIT_RE) ?? []).length;
  if (letters < 2 || digits > 6 || letters <= digits) {
    throw new HttpError(400, "Gunakan nama asli peserta yang valid.");
  }

  if (
    CONSECUTIVE_PUNCT_RE.test(name) ||
    BAD_APOSTROPHE_RE.test(name) ||
    BAD_PERIOD_RE.test(name) ||
    BAD_HYPHEN_SPACING_RE.test(name) ||
    REPEATED_CHAR_RE.test(name) ||
    URL_SPAM_RE.test(name) ||
    RESERVED_PROTOTYPE_RE.test(name)
  ) {
    throw new HttpError(400, "Format nama tidak valid. Gunakan nama asli peserta.");
  }

  const apostropheStripped = name.replace(/['\u2019]/g, "");
  if (badwordsChecker.flag(name) || badwordsChecker.flag(apostropheStripped)) {
    throw new HttpError(400, "Nama mengandung kata kasar atau tidak pantas. Gunakan nama asli yang sopan.");
  }

  return name;
}

/**
 * Bersihkan nama tersimpan saat peserta mengulang ujian agar data lama yang tidak
 * sesuai aturan baru tidak menyebabkan error atau menyebarkan payload berbahaya.
 */
export function sanitizeStoredStudentName(raw: unknown): string {
  try {
    return validateStudentName(raw);
  } catch {
    if (typeof raw !== "string") return "Peserta";
    const cleaned = raw
      .normalize("NFC")
      .replace(/[\u0000-\u001F\u007F-\u009F\u061C\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g, "")
      .replace(/[^A-Za-zÀ-ÖØ-öø-ÿ0-9 .'\u2019-]/g, " ")
      .trim()
      .replace(/ +/g, " ")
      .slice(0, STUDENT_NAME_MAX);
    try {
      return validateStudentName(cleaned);
    } catch {
      return "Peserta";
    }
  }
}
