import type { Question } from "./exams.js";
import { BUILTIN_TEMPLATES } from "./template-seeds.js";

const QUESTIONS_BY_SLUG = new Map<string, Question[]>(
  BUILTIN_TEMPLATES.map((template) => [template.slug, template.reusableQuestions]),
);

export function getBuiltinTemplateQuestions(slug: string): Question[] {
  const questions = QUESTIONS_BY_SLUG.get(slug);
  return questions ? questions.map((question) => ({ ...question })) : [];
}

export const BUILTIN_QUESTION_DISTRIBUTION = {
  multiple_choice: 6,
  true_false: 2,
  short_answer: 2,
};
