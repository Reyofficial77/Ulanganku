import type { Question } from "./exams.js";
import { GLOBAL_CAMBRIDGE_IB_TEMPLATES } from "./template-banks/global-cambridge-ib.js";
import { GLOBAL_US_UK_SG_TEMPLATES } from "./template-banks/global-us-uk-sg.js";
import { ID_SD_TEMPLATES } from "./template-banks/id-sd.js";
import { ID_SMA_SMK_TEMPLATES } from "./template-banks/id-sma-smk.js";
import { ID_SMP_TEMPLATES } from "./template-banks/id-smp.js";
import { toBuiltinSeed } from "./template-banks/types.js";

export type BuiltinTemplateSeed = {
  name: string;
  slug: string;
  description: string;
  curriculum: string;
  educationLevel: string;
  subject: string;
  gradeLevel: string;
  category: string;
  questionConfig: { distribution: Record<string, number>; questionTypes: string[] };
  questionCount: number;
  durationMin: number;
  difficulty: string;
  instructions: string;
  reusableQuestions: Question[];
};

export const ALL_BUILTIN_TEMPLATE_META = [
  ...ID_SD_TEMPLATES,
  ...ID_SMP_TEMPLATES,
  ...ID_SMA_SMK_TEMPLATES,
  ...GLOBAL_CAMBRIDGE_IB_TEMPLATES,
  ...GLOBAL_US_UK_SG_TEMPLATES,
];

export const BUILTIN_TEMPLATES: BuiltinTemplateSeed[] = ALL_BUILTIN_TEMPLATE_META.map(toBuiltinSeed);
