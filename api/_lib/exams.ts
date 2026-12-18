import { createHash, randomInt } from "node:crypto";
import { HttpError } from "./http.js";

export type Format = "multiple_choice" | "multiple_select" | "true_false" | "short_answer" | "fill_blank" | "essay" | "matching" | "ordering" | "numeric";
export type Kind = Format | "story" | "story_image" | "image";
export type MatchPair = { left: string; right: string };

export type Question = {
  id: string;
  kind: Kind;
  format: Format;
  text: string;
  story: string;
  image: string | null;
  options: string[];
  correctIndex: number;
  correctIndices?: number[];
  acceptedAnswers: string[];
  explanation: string;
  matchPairs?: MatchPair[];
  orderItems?: string[];
  /** List of indexes in the intended correct order. */
  correctOrder?: number[];
  rubric: string;
  points: number;
  required?: boolean;
};

export type AnswerValue = number | string | number[];
export type Answers = Record<string, AnswerValue>;

export const FORMATS: Format[] = ["multiple_choice", "multiple_select", "true_false", "short_answer", "fill_blank", "essay", "matching", "ordering", "numeric"];
export const KINDS: Kind[] = [...FORMATS, "story", "story_image", "image"];
export const TF_OPTIONS = ["Benar", "Salah"];
const IMAGE_URL_RE = /^\/api\/img\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const RESERVED_SLUGS = new Set([
  "api", "login", "logout", "auth", "dashboard", "admin", "app", "assets", "static",
  "public", "register", "signup", "signin", "about", "help", "bantuan", "harga",
  "fitur", "privacy", "terms", "robots.txt", "sitemap.xml", "favicon.ico", "index",
  "ulanganku", "ulangan", "hasil", "settings", "pengaturan", "unlockpro", "template", "preview", "404", "undefined", "null",
]);

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function validateSlug(slug: unknown): string {
  if (typeof slug !== "string") throw new HttpError(400, "URL ulangan wajib diisi.");
  const value = slug.trim().toLowerCase();
  if (value.length < 3) throw new HttpError(400, "URL ulangan minimal 3 karakter.");
  if (value.length > 60) throw new HttpError(400, "URL ulangan maksimal 60 karakter.");
  if (!SLUG_RE.test(value)) throw new HttpError(400, "Gunakan huruf kecil, angka, dan tanda hubung (tanpa spasi di awal/akhir).");
  if (RESERVED_SLUGS.has(value)) throw new HttpError(400, "URL ini dicadangkan oleh sistem.");
  return value;
}

/* ------------------------------ Soal ------------------------------ */

const str = (value: unknown, max: number) => (typeof value === "string" ? value.slice(0, max) : "");
const ints = (value: unknown, max: number) => Array.isArray(value) ? value.map(Number).filter((n) => Number.isInteger(n)).slice(0, max) : [];

/** Lengkapi field soal (mendukung data lama yang belum punya field baru). */
export function hydrateQuestion(raw: any): Question {
  const rawKind: Kind = KINDS.includes(raw?.kind) ? raw.kind : "multiple_choice";
  const format: Format = FORMATS.includes(raw?.format)
    ? raw.format
    : FORMATS.includes(rawKind as Format)
      ? (rawKind as Format)
      : rawKind === "image"
        ? "multiple_choice"
        : "short_answer";
  const story = str(raw?.story, 6000);
  // Data lama dari generator kadang menyimpan story bersama kind pilihan ganda.
  // Jangan biarkan bacaan hilang hanya karena kind belum ditandai sebagai story.
  const kind: Kind = story.trim() && rawKind === "image" ? "story_image" : story.trim() && FORMATS.includes(rawKind as Format) ? "story" : rawKind;
  const matchPairs = Array.isArray(raw?.matchPairs)
    ? raw.matchPairs.slice(0, 10).map((pair: any) => ({ left: str(pair?.left, 300), right: str(pair?.right, 300) }))
    : [];
  return {
    id: String(raw?.id ?? ""), kind, format,
    text: str(raw?.text, 3000), story,
    image: typeof raw?.image === "string" ? raw.image : null,
    options: Array.isArray(raw?.options) ? raw.options.map((o: unknown) => str(o, 500)) : [],
    correctIndex: Number.isInteger(raw?.correctIndex) ? raw.correctIndex : 0,
    correctIndices: ints(raw?.correctIndices, 10),
    acceptedAnswers: Array.isArray(raw?.acceptedAnswers) ? raw.acceptedAnswers.map((a: unknown) => str(a, 200)) : [],
    explanation: str(raw?.explanation, 2000),
    matchPairs,
    orderItems: Array.isArray(raw?.orderItems) ? raw.orderItems.slice(0, 10).map((item: unknown) => str(item, 300)) : [],
    correctOrder: ints(raw?.correctOrder, 10),
    rubric: str(raw?.rubric, 2000),
    points: Number.isInteger(raw?.points) && raw.points >= 1 ? raw.points : 1,
    required: raw?.required === false ? false : true,
  };
}

export const hydrateQuestions = (input: unknown): Question[] => (Array.isArray(input) ? input.map(hydrateQuestion) : []);

export function sanitizeQuestions(input: unknown): Question[] {
  if (!Array.isArray(input)) throw new HttpError(400, "Format soal tidak valid.");
  if (input.length > 200) throw new HttpError(400, "Maksimal 200 soal per ulangan.");
  const seen = new Set<string>();
  return input.map((raw, index) => {
    const n = index + 1;
    const item = (raw ?? {}) as Record<string, any>;
    const id = typeof item.id === "string" && item.id.length > 0 && item.id.length <= 40 ? item.id : "";
    if (!id || id === "__proto__" || id === "constructor" || id === "prototype" || seen.has(id)) throw new HttpError(400, `ID soal ${n} tidak valid.`);
    seen.add(id);
    if (!KINDS.includes(item.kind as Kind)) throw new HttpError(400, `Tipe soal ${n} tidak valid.`);
    const submittedKind = item.kind as Kind;
    let format: Format;
    if (FORMATS.includes(item.format as Format)) format = item.format as Format;
    else if (FORMATS.includes(submittedKind as Format)) format = submittedKind as Format;
    else throw new HttpError(400, `Bentuk jawaban soal ${n} tidak valid.`);

    const story = str(item.story, 6000);
    // Format jawaban dan jenis konten adalah dua hal berbeda. Pertahankan
    // teks cerita meskipun AI mengirim kind=multiple_choice.
    const kind: Kind = story.trim() && submittedKind === "image" ? "story_image" : story.trim() && FORMATS.includes(submittedKind as Format) ? "story" : submittedKind;
    const hasStory = kind === "story" || kind === "story_image";
    const hasImage = kind === "story_image" || kind === "image";
    let image: string | null = null;
    if (hasImage && item.image) {
      if (typeof item.image !== "string" || !IMAGE_URL_RE.test(item.image)) throw new HttpError(400, `Gambar soal ${n} tidak valid.`);
      image = item.image;
    }
    const points = Number(item.points ?? 1);
    if (!Number.isInteger(points) || points < 1 || points > 100) throw new HttpError(400, `Bobot soal ${n} harus antara 1 dan 100.`);

    let options: string[] = [];
    let correctIndex = 0;
    let correctIndices: number[] = [];
    let acceptedAnswers: string[] = [];
    let matchPairs: MatchPair[] = [];
    let orderItems: string[] = [];
    let correctOrder: number[] = [];

    if (format === "multiple_choice" || format === "multiple_select") {
      const list = Array.isArray(item.options) ? item.options : [];
      if (list.length < 2 || list.length > 8) throw new HttpError(400, `Soal ${n} harus memiliki 2–8 pilihan.`);
      options = list.map((o: unknown) => str(o, 500));
      if (format === "multiple_choice") {
        correctIndex = Number(item.correctIndex);
        if (!Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex >= options.length) throw new HttpError(400, `Kunci jawaban soal ${n} tidak valid.`);
      } else {
        correctIndices = [...new Set(ints(item.correctIndices, 8))].filter((value) => value >= 0 && value < options.length);
        if (!correctIndices.length) throw new HttpError(400, `Soal ${n} harus memiliki setidaknya satu pilihan benar.`);
      }
    } else if (format === "true_false") {
      options =
        Array.isArray(item.options) && item.options.length === 2 && item.options[0] === "True" && item.options[1] === "False"
          ? ["True", "False"]
          : [...TF_OPTIONS];
      correctIndex = Number(item.correctIndex);
      if (correctIndex !== 0 && correctIndex !== 1) throw new HttpError(400, `Kunci jawaban soal ${n} tidak valid.`);
    } else if (["short_answer", "fill_blank", "numeric"].includes(format)) {
      const list = Array.isArray(item.acceptedAnswers) ? item.acceptedAnswers : [];
      if (list.length < 1 || list.length > 10) throw new HttpError(400, `Soal ${n} harus memiliki 1–10 jawaban benar.`);
      acceptedAnswers = list.map((a: unknown) => str(a, 200)).filter(Boolean);
      if (!acceptedAnswers.length) acceptedAnswers = [""];
    } else if (format === "matching") {
      if (!Array.isArray(item.matchPairs) || item.matchPairs.length < 2 || item.matchPairs.length > 10) throw new HttpError(400, `Soal ${n} harus memiliki 2–10 pasangan.`);
      matchPairs = item.matchPairs.map((pair: any) => ({ left: str(pair?.left, 300), right: str(pair?.right, 300) }));
      if (matchPairs.some((pair) => !pair.left.trim() || !pair.right.trim())) throw new HttpError(400, `Pasangan soal ${n} tidak boleh kosong.`);
    } else if (format === "ordering") {
      if (!Array.isArray(item.orderItems) || item.orderItems.length < 2 || item.orderItems.length > 10) throw new HttpError(400, `Soal ${n} harus memiliki 2–10 item urutan.`);
      orderItems = item.orderItems.map((value: unknown) => str(value, 300));
      if (orderItems.some((value) => !value.trim())) throw new HttpError(400, `Item urutan soal ${n} tidak boleh kosong.`);
      correctOrder = ints(item.correctOrder, 10);
      if (correctOrder.length !== orderItems.length || new Set(correctOrder).size !== orderItems.length || correctOrder.some((value) => value < 0 || value >= orderItems.length)) {
        throw new HttpError(400, `Kunci urutan soal ${n} tidak valid.`);
      }
    }

    return {
      id, kind, format, text: str(item.text, 3000), story: hasStory ? story : "", image,
      options, correctIndex, correctIndices, acceptedAnswers, explanation: str(item.explanation, 2000), matchPairs, orderItems, correctOrder,
      rubric: format === "essay" ? str(item.rubric, 2000) : "", points,
      required: item.required === false ? false : true,
    };
  });
}

/** Pesan error pertama jika ulangan belum layak dipublish; null jika layak. */
export function publishProblem(questions: Question[]): string | null {
  if (questions.length === 0) return "Tambahkan minimal 1 soal sebelum publish.";
  for (let i = 0; i < questions.length; i += 1) {
    const q = questions[i];
    const n = i + 1;
    if (!q.text.trim()) return `Pertanyaan soal ${n} masih kosong.`;
    if ((q.kind === "story" || q.kind === "story_image") && !q.story.trim()) return `Teks cerita soal ${n} masih kosong.`;
    if ((q.kind === "story_image" || q.kind === "image") && !q.image) return `Soal ${n} belum memiliki gambar.`;
    if (["multiple_choice", "multiple_select", "true_false"].includes(q.format) && q.options.some((o) => !o.trim())) return `Ada pilihan jawaban kosong pada soal ${n}.`;
    if (["short_answer", "fill_blank", "numeric"].includes(q.format) && !q.acceptedAnswers.some((a) => a.trim())) return `Soal ${n} belum memiliki jawaban benar.`;
    if (q.format === "matching" && (q.matchPairs ?? []).some((pair) => !pair.left.trim() || !pair.right.trim())) return `Pasangan soal ${n} belum lengkap.`;
    if (q.format === "ordering" && (q.orderItems ?? []).some((item) => !item.trim())) return `Item urutan soal ${n} belum lengkap.`;
  }
  return null;
}

/* ----------------------------- Jawaban ---------------------------- */

export function sanitizeAnswers(input: unknown, questions: Question[]): Answers {
  const out: Answers = {};
  if (!input || typeof input !== "object") return out;
  const source = input as Record<string, unknown>;
  for (const q of questions) {
    const value = source[q.id];
    if (q.format === "multiple_choice" || q.format === "true_false") {
      if (typeof value === "number" && Number.isInteger(value) && value >= 0 && value < q.options.length) out[q.id] = value;
    } else if (q.format === "multiple_select") {
      if (Array.isArray(value)) {
        const selected = [...new Set(value.map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n < q.options.length))];
        if (selected.length) out[q.id] = selected;
      }
    } else if (q.format === "ordering") {
      const size = q.orderItems?.length ?? 0;
      if (Array.isArray(value) && value.length === size) {
        const ranks = value.map(Number);
        if (ranks.every((n) => Number.isInteger(n) && n >= -1 && n < size) && ranks.some((n) => n >= 0)) out[q.id] = ranks;
      }
    } else if (typeof value === "string") {
      const maxLength = q.format === "essay" ? 5000 : q.format === "matching" ? 3000 : 300;
      const text = value.slice(0, maxLength).trim();
      if (text) out[q.id] = text;
    }
  }
  return out;
}

/** Periksa apakah sebuah soal sudah dijawab lengkap sesuai formatnya. */
export function isQuestionAnswered(question: Question, answer: AnswerValue | undefined): boolean {
  if (answer === undefined || answer === null) return false;
  if (question.format === "multiple_choice" || question.format === "true_false") {
    return typeof answer === "number" && Number.isInteger(answer) && answer >= 0 && answer < question.options.length;
  }
  if (question.format === "multiple_select") {
    return (
      Array.isArray(answer) &&
      answer.length > 0 &&
      answer.every((n) => typeof n === "number" && Number.isInteger(n) && n >= 0 && n < question.options.length)
    );
  }
  if (question.format === "matching") {
    const pairs = question.matchPairs ?? [];
    if (pairs.length === 0 || typeof answer !== "string") return false;
    try {
      const parsed = JSON.parse(answer);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return false;
      const map = parsed as Record<string, unknown>;
      return pairs.every(
        (pair) =>
          Object.hasOwn(map, pair.left) &&
          typeof map[pair.left] === "string" &&
          (map[pair.left] as string).trim().length > 0,
      );
    } catch {
      return false;
    }
  }
  if (question.format === "ordering") {
    const size = question.orderItems?.length ?? 0;
    return (
      size > 0 &&
      Array.isArray(answer) &&
      answer.length === size &&
      answer.every((n) => typeof n === "number" && Number.isInteger(n) && n >= 0 && n < size) &&
      new Set(answer).size === size
    );
  }
  return typeof answer === "string" && answer.trim().length > 0;
}

export function getUnansweredQuestionIds(questions: Question[], answers: Answers): string[] {
  return questions.filter((question) => !isQuestionAnswered(question, answers[question.id])).map((question) => question.id);
}

export function getUnansweredRequiredQuestionIds(questions: Question[], answers: Answers): string[] {
  return questions
    .filter((question) => question.required !== false && !isQuestionAnswered(question, answers[question.id]))
    .map((question) => question.id);
}

export function normalizeText(value: string) {
  return value.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim().replace(/^[\s.,;:!?"'`()]+|[\s.,;:!?"'`()]+$/g, "");
}

function asNumber(value: string): number | null {
  const isPercent = value.trim().endsWith("%");
  let source = value.normalize("NFKC").toLowerCase().replace(/\s/g, "");
  if (isPercent) source = source.slice(0, -1);
  if (!source) return null;
  // Terima notasi desimal Indonesia (0,3), titik desimal (0.3), persen, dan pecahan (3/10).
  const decimal = (part: string) => {
    const normalized = part.includes(",") && part.includes(".")
      ? part.replace(/\./g, "").replace(",", ".")
      : part.replace(",", ".");
    return /^[-+]?\d+(\.\d+)?$/.test(normalized) ? Number(normalized) : null;
  };
  const fraction = source.match(/^([-+]?\d+(?:[.,]\d+)?)\/([-+]?\d+(?:[.,]\d+)?)$/);
  if (fraction) {
    const numerator = decimal(fraction[1]);
    const denominator = decimal(fraction[2]);
    return numerator !== null && denominator !== null && denominator !== 0 ? numerator / denominator : null;
  }
  const number = decimal(source);
  if (number === null) return null;
  return isPercent ? number / 100 : number;
}

function matchesOneAnswer(answer: string, accepted: string): boolean {
  const a = normalizeText(answer);
  const n = normalizeText(accepted);
  if (!a || !n) return false;
  if (n === a) return true;
  const an = asNumber(a);
  const xn = asNumber(n);
  return an !== null && xn !== null && Math.abs(an - xn) < 1e-9;
}

export function shortMatches(answer: string, accepted: string[]) {
  const a = normalizeText(answer);
  if (!a) return false;
  // Beberapa template lama menyimpan beberapa bentuk jawaban dalam satu string,
  // dipisahkan " / ". Pecahan 3/10 tanpa spasi tetap dipertahankan sebagai satu angka.
  const keys = accepted
    .flatMap((item) => item.split(/\s+\/\s+|\s*[|;]\s*|\n/))
    .map((item) => item.trim())
    .filter((item) => normalizeText(item));
  if (keys.some((item) => matchesOneAnswer(a, item))) return true;

  // Sebagian murid mengirim beberapa representasi jawaban sekaligus, misalnya "0,3/0,30".
  // Anggap slash sebagai pemisah alternatif hanya bila SETIAP potongan cocok dengan kunci;
  // pecahan matematika seperti "3/10" tetap diperiksa sebagai satu nilai terlebih dahulu.
  const variants = answer.split(/\s*(?:\||;|\/|\n)\s*/).map((item) => item.trim()).filter(Boolean);
  return variants.length > 1 && variants.every((variant) => keys.some((key) => matchesOneAnswer(variant, key)));
}

export type QuestionResult = { earned: number; max: number; status: "correct" | "partial" | "wrong" | "blank" | "pending" };

function compareArrays(a: number[], b: number[]) {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

function correctObjectiveAnswer(question: Question, answer: AnswerValue): boolean {
  if (question.format === "multiple_choice" || question.format === "true_false") return answer === question.correctIndex;
  if (question.format === "multiple_select") {
    if (!Array.isArray(answer)) return false;
    return compareArrays([...answer].sort((a, b) => a - b), [...(question.correctIndices ?? [])].sort((a, b) => a - b));
  }
  if (["short_answer", "fill_blank", "numeric"].includes(question.format)) return typeof answer === "string" && shortMatches(answer, question.acceptedAnswers);
  if (question.format === "matching") {
    if (typeof answer !== "string") return false;
    try {
      const selected = JSON.parse(answer);
      if (!selected || typeof selected !== "object" || Array.isArray(selected)) return false;
      const map = selected as Record<string, unknown>;
      return (question.matchPairs ?? []).every((pair) => {
        if (!Object.hasOwn(map, pair.left) || typeof map[pair.left] !== "string") return false;
        return normalizeText(map[pair.left] as string) === normalizeText(pair.right);
      });
    } catch { return false; }
  }
  if (question.format === "ordering") {
    if (!Array.isArray(answer)) return false;
    const items = question.orderItems ?? [];
    const expectedRanks = new Array(items.length).fill(-1);
    (question.correctOrder ?? []).forEach((itemIndex, rank) => { expectedRanks[itemIndex] = rank; });
    return answer.length === expectedRanks.length && answer.every((rank, index) => rank === expectedRanks[index]) && answer.every((rank) => rank >= 0);
  }
  return false;
}

export function gradeSubmission(questions: Question[], answers: Answers, grades: Record<string, number> = {}) {
  let earned = 0;
  let max = 0;
  let correct = 0;
  let pending = 0;
  const detail: Record<string, QuestionResult> = {};
  const aiGradedFormats = new Set<Format>(["short_answer", "fill_blank", "numeric", "essay"]);
  const objectiveFormats = new Set<Format>(["multiple_choice", "multiple_select", "true_false", "matching", "ordering"]);
  for (const question of questions) {
    max += question.points;
    const answer = answers[question.id];
    let e = 0;
    let status: QuestionResult["status"] = "wrong";
    if (answer === undefined || (typeof answer === "string" && !answer.trim())) status = "blank";
    else if (aiGradedFormats.has(question.format)) {
      const assigned = grades[question.id];
      if (assigned === undefined) { status = "pending"; pending += 1; }
      else e = Math.min(question.points, Math.max(0, assigned));
    } else if (objectiveFormats.has(question.format)) e = correctObjectiveAnswer(question, answer) ? question.points : 0;
    if (status !== "blank" && status !== "pending") status = e === question.points ? "correct" : e > 0 ? "partial" : "wrong";
    if (e === question.points) correct += 1;
    earned += e;
    detail[question.id] = { earned: e, max: question.points, status };
  }
  const score = max === 0 ? 0 : Math.round((earned / max) * 1000) / 10;
  return { earned, max, score, correct, total: questions.length, pending, detail };
}

export type WrongQuestionReview = {
  id: string;
  number: number;
  kind: Kind;
  format: Format;
  status: "wrong" | "blank" | "partial";
  story: string;
  image: string | null;
  text: string;
  options?: string[];
  correctIndex?: number;
  correctIndices?: number[];
  acceptedAnswers?: string[];
  studentAnswer: AnswerValue | null;
  studentMatches?: { left: string; answer: string | null; correctAnswer?: string }[];
  studentOrder?: { rank: number | null; text: string }[];
  correctOrderItems?: string[];
  explanation: string;
};

/**
 * Bangun daftar ulasan soal yang salah/belum tepat untuk murid setelah selesai
 * (`done && showWrongQuestions && pending === 0`). Rubrik internal (`rubric`)
 * tidak pernah disertakan.
 */
export function buildWrongQuestionsReview(
  questions: Question[],
  answers: Answers,
  detail: Record<string, QuestionResult>,
): WrongQuestionReview[] {
  const items: WrongQuestionReview[] = [];

  for (let idx = 0; idx < questions.length; idx += 1) {
    const q = questions[idx];
    const res = detail[q.id];
    if (!res || res.status === "correct" || res.status === "pending") continue;

    const isBlank = res.status === "blank";
    const answer = answers[q.id];
    const base: WrongQuestionReview = {
      id: q.id,
      number: idx + 1,
      kind: q.kind,
      format: q.format,
      status: res.status,
      story: q.story,
      image: q.image,
      text: q.text,
      studentAnswer: null,
      explanation: isBlank ? "" : (q.explanation ?? "").trim(),
    };

    if (q.format === "multiple_choice" || q.format === "true_false") {
      base.options = q.options;
      if (!isBlank) base.correctIndex = q.correctIndex;
      base.studentAnswer = typeof answer === "number" ? answer : null;
    } else if (q.format === "multiple_select") {
      base.options = q.options;
      if (!isBlank) base.correctIndices = q.correctIndices ?? [];
      base.studentAnswer = Array.isArray(answer) ? answer : null;
    } else if (["short_answer", "fill_blank", "numeric"].includes(q.format)) {
      if (!isBlank) base.acceptedAnswers = q.acceptedAnswers.filter((a) => a.trim());
      base.studentAnswer = typeof answer === "string" && answer.trim() ? answer : null;
    } else if (q.format === "essay") {
      base.studentAnswer = typeof answer === "string" && answer.trim() ? answer : null;
    } else if (q.format === "matching") {
      let selected: Record<string, unknown> = {};
      if (typeof answer === "string") {
        try {
          const parsed = JSON.parse(answer);
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
            selected = parsed as Record<string, unknown>;
          }
        } catch {
          selected = {};
        }
      }
      base.studentMatches = (q.matchPairs ?? []).map((pair) => {
        const raw = Object.hasOwn(selected, pair.left) ? selected[pair.left] : null;
        return {
          left: pair.left,
          answer: typeof raw === "string" && raw.trim() ? raw : null,
          ...(isBlank ? {} : { correctAnswer: pair.right }),
        };
      });
    } else if (q.format === "ordering") {
      const ranks = Array.isArray(answer) ? answer : [];
      const orderItems = q.orderItems ?? [];
      const entries = orderItems.map((text, itemIndex) => {
        const rawRank = typeof ranks[itemIndex] === "number" ? ranks[itemIndex] : -1;
        return {
          text,
          rank: rawRank >= 0 ? rawRank + 1 : null,
          hash: createHash("sha256").update(`${q.id}:${itemIndex}`).digest("hex"),
        };
      });
      entries.sort((a, b) => {
        if (a.rank !== null && b.rank !== null) return a.rank - b.rank;
        if (a.rank !== null) return -1;
        if (b.rank !== null) return 1;
        return a.hash.localeCompare(b.hash);
      });
      base.studentOrder = entries.map(({ rank, text }) => ({ rank, text }));
      if (!isBlank) {
        base.correctOrderItems = q.correctOrder?.length
          ? q.correctOrder.map((itemIdx) => orderItems[itemIdx]).filter((v): v is string => typeof v === "string")
          : orderItems;
      }
    }

    items.push(base);
  }

  return items;
}

/* ------------------------------ Mapper ----------------------------- */

export const num = (value: unknown): number | null =>
  value === null || value === undefined ? null : Number(value);

export function toExam(row: Record<string, any>) {
  return {
    id: row.id as string,
    title: row.title as string,
    className: row.class_name as string,
    durationMin: Number(row.duration_min),
    instructions: String(row.instructions ?? ""),
    teacherNote: String(row.teacher_note ?? ""),
    allowComments: row.allow_comments !== false,
    shuffle: Boolean(row.shuffle),
    shuffleAnswers: Boolean(row.shuffle_answers),
    requiredMode: row.required_mode === "custom" ? ("custom" as const) : ("all" as const),
    showScore: Boolean(row.show_score),
    showWrongQuestions: Boolean(row.show_wrong_questions),
    allowRetake: Boolean(row.allow_retake),
    maxAttempts: Number(row.max_attempts ?? 0),
    status: row.status as "draft" | "published" | "closed",
    slug: (row.slug as string | null) ?? null,
    bannerUrl: (row.banner_url as string | null) ?? null,
    questions: hydrateQuestions(row.questions),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    publishedAt: row.published_at ?? null,
  };
}

export function toSummary(row: Record<string, any>) {
  return {
    id: row.id as string,
    title: row.title as string,
    className: row.class_name as string,
    durationMin: Number(row.duration_min),
    status: row.status as "draft" | "published" | "closed",
    slug: (row.slug as string | null) ?? null,
    questionCount: Number(row.question_count ?? 0),
    participants: Number(row.participants ?? 0),
    submitted: Number(row.submitted ?? 0),
    pendingReview: Number(row.pending_review ?? 0),
    avgScore: num(row.avg_score),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    publishedAt: row.published_at ?? null,
  };
}

/** Peserta dihitung per perangkat; nilai rata-rata memakai nilai tertinggi tiap perangkat. */
export const SUMMARY_SQL = `
  SELECT e.id, e.title, e.class_name, e.duration_min, e.status, e.slug,
         e.created_at, e.updated_at, e.published_at,
         jsonb_array_length(e.questions)::int AS question_count,
         (SELECT count(DISTINCT s.device_id) FROM submissions s WHERE s.exam_id = e.id)::int AS participants,
         (SELECT count(DISTINCT s.device_id) FROM submissions s WHERE s.exam_id = e.id AND s.status = 'done')::int AS submitted,
         (SELECT count(*) FROM submissions s WHERE s.exam_id = e.id AND s.status = 'done' AND s.pending > 0)::int AS pending_review,
         (SELECT round(avg(b.best)::numeric, 1) FROM (
            SELECT max(s.score) AS best FROM submissions s
            WHERE s.exam_id = e.id AND s.status = 'done' GROUP BY s.device_id
         ) b) AS avg_score
  FROM exams e
`;

/* --------------------- Penyeimbang Kunci Jawaban --------------------- */

const POSITIONAL_OPTION_RE =
  /\b(?:semua\s+(?:jawaban|pilihan|pernyataan|opsi)?\s*(?:di\s*atas|di\s*bawah|benar|salah|tepat)|tidak\s+ada\s+(?:jawaban\s+)?(?:yang\s+)?benar|bukan\s+salah\s+satu|keduanya\s+(?:benar|salah)|all\s+of\s+the\s+above|none\s+of\s+the\s+above|both\s+[a-h]\s+and\s+[a-h])\b|(?:^|[\s(])[A-H](?:\s*,\s*[A-H])*\s+(?:dan|&|and|atau|or)\s+[A-H](?:$|[\s).,])/i;

const EXPLANATION_LETTER_RE =
  /\b(?:opsi|pilihan|jawaban|huruf|option|choice|answer)\s+(?:yang\s+benar\s+(?:adalah\s+)?)?["'‘“(]?[A-H]["'’”)]?(?:\b|[.,;:])/i;

function shuffleArray<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function hasPositionalConstraint(question: Question): boolean {
  return (
    question.options.some((opt) => POSITIONAL_OPTION_RE.test(opt)) ||
    EXPLANATION_LETTER_RE.test(question.explanation ?? "")
  );
}

/**
 * Menyeimbangkan posisi kunci jawaban pilihan ganda (A/B/C/D/...) dan mengacak opsi
 * multiple_select tanpa mengubah isi jawaban benar, sambil menghindari pengulangan beruntun
 * dan menjaga soal yang opsinya bergantung pada urutan/huruf tetap utuh.
 */
export function balanceAnswerPositions(questions: Question[], existing: Question[] = []): Question[] {
  const counts = new Array<number>(8).fill(0);
  const lastIndices: number[] = [];

  for (const q of existing) {
    if (q.format === "multiple_choice" && q.options.length >= 2 && q.correctIndex >= 0 && q.correctIndex < q.options.length) {
      counts[q.correctIndex] += 1;
      lastIndices.push(q.correctIndex);
    }
  }

  return questions.map((q) => {
    if (q.format === "multiple_choice" && q.options.length >= 2) {
      const safeIndex = q.correctIndex >= 0 && q.correctIndex < q.options.length ? q.correctIndex : 0;
      if (hasPositionalConstraint(q)) {
        counts[safeIndex] += 1;
        lastIndices.push(safeIndex);
        return { ...q };
      }

      const indices = Array.from({ length: q.options.length }, (_, i) => i);
      const minCount = Math.min(...indices.map((i) => counts[i]));
      let pool = indices.filter((i) => counts[i] === minCount);

      if (lastIndices.length > 0) {
        const prev = lastIndices[lastIndices.length - 1];
        const withoutPrev = pool.filter((i) => i !== prev);
        if (withoutPrev.length >= 1) {
          pool = withoutPrev;
        } else if (lastIndices.length >= 2 && lastIndices[lastIndices.length - 2] === prev && indices.length > 1) {
          const expanded = indices.filter((i) => i !== prev && counts[i] <= minCount + 1);
          if (expanded.length >= 1) pool = expanded;
        }
      }

      const targetIndex = pool[randomInt(pool.length)];
      const correctOption = q.options[safeIndex];
      const distractors = shuffleArray(q.options.filter((_, idx) => idx !== safeIndex));
      const nextOptions = [...distractors];
      nextOptions.splice(targetIndex, 0, correctOption);

      counts[targetIndex] += 1;
      lastIndices.push(targetIndex);
      return { ...q, options: nextOptions, correctIndex: targetIndex };
    }

    if (q.format === "multiple_select" && q.options.length >= 2 && (q.correctIndices?.length ?? 0) > 0) {
      if (hasPositionalConstraint(q)) {
        return { ...q };
      }
      const perm = shuffleArray(Array.from({ length: q.options.length }, (_, i) => i));
      const nextOptions = perm.map((oldIdx) => q.options[oldIdx]);
      const correctSet = new Set(q.correctIndices);
      const nextCorrectIndices = perm
        .map((oldIdx, newIdx) => (correctSet.has(oldIdx) ? newIdx : -1))
        .filter((idx) => idx >= 0);
      return { ...q, options: nextOptions, correctIndices: nextCorrectIndices };
    }

    return { ...q };
  });
}

export function isSkewedMultipleChoiceBatch(questions: Question[]): boolean {
  const mcqs = questions.filter((q) => q.format === "multiple_choice" && q.options.length >= 2);
  if (mcqs.length < 3) return false;
  const counts = new Map<number, number>();
  for (const q of mcqs) {
    counts.set(q.correctIndex, (counts.get(q.correctIndex) ?? 0) + 1);
  }
  const maxCount = Math.max(...counts.values());
  return maxCount / mcqs.length >= 0.65;
}

export function summarizeAnswerDistribution(questions: Question[]): Record<string, number> {
  const counts = new Map<string, number>();
  for (const q of questions) {
    if (q.format !== "multiple_choice" || q.options.length < 2) continue;
    const letter = String.fromCharCode(65 + Math.max(0, Math.min(7, q.correctIndex)));
    counts.set(letter, (counts.get(letter) ?? 0) + 1);
  }
  const out: Record<string, number> = {};
  for (const key of [...counts.keys()].sort()) {
    out[key] = counts.get(key)!;
  }
  return out;
}
