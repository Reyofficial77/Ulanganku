import { Badwords } from "indonesian-badwords";
import { boundedEvasion, latinLookalikes } from "indonesian-badwords/evasion";
import { describePreset } from "indonesian-badwords/presets";
import { containsIndonesianName } from "../data/indonesian-names";
import { tr } from "./preferences";

export const STUDENT_NAME_MIN = 2;
export const STUDENT_NAME_MAX = 60;

const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F-\u009F]/;
const BIDI_CHARS_RE = /[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/;
const INVISIBLE_FORMAT_RE = /[\u00AD\u034F\u180E\u200B-\u200D\u2060-\u2064\uFEFF\uFFF0-\uFFFF]|\p{Cf}/u;
const STACKED_MARKS_RE = /\p{Mn}{2,}/u;
const STRIP_UNSAFE_RE = /[\u0000-\u001F\u007F-\u009F\u00AD\u034F\u061C\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF\uFFF0-\uFFFF]/g;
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

export type StudentNameResult = { ok: true; value: string } | { ok: false; error: string };

/** Hapus karakter kontrol, BiDi, dan karakter tak terlihat saat mengetik atau menempel teks. */
export function stripUnsafeNameChars(value: string): string {
  return value.replace(/\u00A0/g, " ").replace(STRIP_UNSAFE_RE, "");
}

/** Validasi ketat dan filter kata kasar untuk kolom isi nama peserta di browser. */
export function validateStudentName(raw: string): StudentNameResult {
  if (typeof raw !== "string") {
    return { ok: false, error: tr("Nama lengkap tidak valid.", "Full name is invalid.") };
  }
  if (raw.length > 120) {
    return { ok: false, error: tr("Nama harus 2–60 karakter.", "Name must be 2–60 characters.") };
  }
  if (CONTROL_CHARS_RE.test(raw) || BIDI_CHARS_RE.test(raw) || STACKED_MARKS_RE.test(raw)) {
    return { ok: false, error: tr("Nama mengandung karakter yang tidak diizinkan.", "Name contains disallowed characters.") };
  }
  if (INVISIBLE_FORMAT_RE.test(raw)) {
    return { ok: false, error: tr("Nama mengandung karakter tersembunyi yang tidak diizinkan.", "Name contains hidden characters that are not allowed.") };
  }

  const normalizedSpaces = raw.replace(/\u00A0/g, " ");
  const nfc = normalizedSpaces.normalize("NFC");
  if (nfc.normalize("NFKC") !== nfc) {
    return { ok: false, error: tr("Nama mengandung karakter yang tidak diizinkan.", "Name contains disallowed characters.") };
  }

  const name = nfc.trim().replace(/ +/g, " ");
  if (name.length < STUDENT_NAME_MIN || name.length > STUDENT_NAME_MAX) {
    return { ok: false, error: tr("Nama harus 2–60 karakter.", "Name must be 2–60 characters.") };
  }

  if (!ALLOWED_NAME_RE.test(name)) {
    return {
      ok: false,
      error: tr(
        "Nama hanya boleh berisi huruf, angka, spasi, titik (.), tanda hubung (-), atau apostrof (').",
        "Name may only contain letters, numbers, spaces, periods (.), hyphens (-), or apostrophes (').",
      ),
    };
  }

  const letters = (name.match(LATIN_LETTER_RE) ?? []).length;
  const digits = (name.match(DIGIT_RE) ?? []).length;
  if (letters < 2 || digits > 6 || letters <= digits) {
    return { ok: false, error: tr("Gunakan nama asli peserta yang valid.", "Please enter a valid real participant name.") };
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
    return { ok: false, error: tr("Format nama tidak valid. Gunakan nama asli peserta.", "Invalid name format. Please use a real participant name.") };
  }

  const apostropheStripped = name.replace(/['\u2019]/g, "");
  if (badwordsChecker.flag(name) || badwordsChecker.flag(apostropheStripped)) {
    return {
      ok: false,
      error: tr(
        "Nama mengandung kata kasar atau tidak pantas. Gunakan nama asli yang sopan.",
        "Name contains profanity or inappropriate words. Please use a polite real name.",
      ),
    };
  }

  return { ok: true, value: name };
}

/** Periksa apakah nama peserta mengandung minimal satu nama asli Indonesia yang terdaftar secara internal. */
export function hasRecognizedIndonesianName(name: string): boolean {
  return containsIndonesianName(name);
}

/** Pesan peringatan (bukan error) ketika input belum dikenali sebagai nama asli. */
export function getUnrecognizedNameWarning(): string {
  return tr(
    "Nama yang kamu ketik belum dikenali sebagai nama asli. Harap gunakan nama lengkap aslimu sesuai daftar hadir (bukan nama samaran atau asal-asalan).",
    "The name you entered was not recognized as a real name. Please use your real full name as listed in attendance (not a nickname or random text).",
  );
}
