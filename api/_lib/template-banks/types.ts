import type { BuiltinTemplateSeed } from "../template-seeds.js";
import type { Question } from "../exams.js";

export type MultipleChoiceSeed = {
  format: "multiple_choice";
  text: string;
  options: [string, string, string, string];
  correctIndex: number;
  explanation: string;
  story?: string;
};

export type TrueFalseSeed = {
  format: "true_false";
  text: string;
  correctIndex: 0 | 1;
  explanation: string;
  story?: string;
};

export type ShortAnswerSeed = {
  format: "short_answer";
  text: string;
  acceptedAnswers: [string, ...string[]];
  explanation: string;
  story?: string;
};

export type QuestionSeed = MultipleChoiceSeed | TrueFalseSeed | ShortAnswerSeed;

export type BuiltinTemplateMeta = {
  name: string;
  slug: string;
  curriculum: string;
  educationLevel: string;
  gradeLevel: string;
  subject: string;
  category: string;
  durationMin: number;
  difficulty: string;
  description: string;
  instructions?: string;
  language?: "id" | "en";
  questions: QuestionSeed[];
};

export const mc = (
  text: string,
  options: [string, string, string, string],
  correctIndex: number,
  explanation: string,
  story?: string,
): MultipleChoiceSeed => ({
  format: "multiple_choice",
  text,
  options,
  correctIndex,
  explanation,
  story,
});

export const tf = (
  text: string,
  isTrue: boolean,
  explanation: string,
  story?: string,
): TrueFalseSeed => ({
  format: "true_false",
  text,
  correctIndex: isTrue ? 0 : 1,
  explanation,
  story,
});

export const short = (
  text: string,
  acceptedAnswers: [string, ...string[]],
  explanation: string,
  story?: string,
): ShortAnswerSeed => ({
  format: "short_answer",
  text,
  acceptedAnswers,
  explanation,
  story,
});

export function seedToQuestions(slug: string, questions: QuestionSeed[], language: "id" | "en" = "id"): Question[] {
  const tfOptions = language === "en" ? ["True", "False"] : ["Benar", "Salah"];
  return questions.map((seed, index) => ({
    id: `builtin-${slug.slice(0, 17)}-${index + 1}`,
    kind: seed.story?.trim() ? "story" : seed.format,
    format: seed.format,
    text: seed.text,
    story: seed.story ?? "",
    image: null,
    options: seed.format === "multiple_choice" ? [...seed.options] : seed.format === "true_false" ? [...tfOptions] : [],
    correctIndex: seed.format === "multiple_choice" || seed.format === "true_false" ? seed.correctIndex : 0,
    correctIndices: [],
    acceptedAnswers: seed.format === "short_answer" ? [...seed.acceptedAnswers] : [],
    explanation: seed.explanation,
    matchPairs: [],
    orderItems: [],
    correctOrder: [],
    rubric: "",
    points: 1,
  }));
}

export function toBuiltinSeed(meta: BuiltinTemplateMeta): BuiltinTemplateSeed {
  const language = meta.language ?? "id";
  const reusableQuestions = seedToQuestions(meta.slug, meta.questions, language);
  const distribution: Record<string, number> = {};
  for (const question of reusableQuestions) {
    distribution[question.format] = (distribution[question.format] ?? 0) + 1;
  }
  const defaultInstructions =
    language === "en"
      ? "Read each question carefully and review your answers before submitting."
      : "Baca setiap soal dengan teliti. Periksa kembali jawaban sebelum dikumpulkan.";

  return {
    name: meta.name,
    slug: meta.slug,
    curriculum: meta.curriculum,
    educationLevel: meta.educationLevel,
    gradeLevel: meta.gradeLevel,
    subject: meta.subject,
    category: meta.category,
    questionConfig: {
      distribution,
      questionTypes: Object.keys(distribution),
    },
    questionCount: reusableQuestions.length,
    durationMin: meta.durationMin,
    difficulty: meta.difficulty,
    description: meta.description,
    instructions: meta.instructions ?? defaultInstructions,
    reusableQuestions,
  };
}
