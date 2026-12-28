export type ExamStatus = "draft" | "published" | "closed";

export type Format = "multiple_choice" | "multiple_select" | "true_false" | "short_answer" | "fill_blank" | "essay" | "matching" | "ordering" | "numeric";
export type Kind = Format | "story" | "story_image" | "image";
export type AnswerValue = number | string | number[];
export type Answers = Record<string, AnswerValue>;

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
  matchPairs?: { left: string; right: string }[];
  orderItems?: string[];
  correctOrder?: number[];
  rubric: string;
  points: number;
  required?: boolean;
};

export type User = { id: string; email: string; name: string; picture: string | null };

export type ExamSummary = {
  id: string;
  title: string;
  className: string;
  durationMin: number;
  status: ExamStatus;
  slug: string | null;
  questionCount: number;
  participants: number;
  submitted: number;
  pendingReview: number;
  avgScore: number | null;
  createdAt: string;
  updatedAt: string;
  publishedAt: string | null;
};

export type Exam = {
  id: string;
  title: string;
  className: string;
  durationMin: number;
  instructions: string;
  teacherNote: string;
  allowComments: boolean;
  shuffle: boolean;
  shuffleAnswers: boolean;
  requiredMode: "all" | "custom";
  showScore: boolean;
  showWrongQuestions: boolean;
  allowRetake: boolean;
  maxAttempts: number;
  status: ExamStatus;
  slug: string | null;
  bannerUrl: string | null;
  questions: Question[];
  participants: number;
  publishedAt: string | null;
  updatedAt: string;
};

export type DashboardData = {
  stats: {
    totalExams: number;
    examsThisMonth: number;
    activeExams: number;
    participants: number;
    participantsThisMonth: number;
    avgScore: number | null;
    pendingReview: number;
  };
  live: ExamSummary[];
  recent: ExamSummary[];
  activity: {
    id: string;
    examId: string;
    examTitle: string;
    studentName: string;
    attempt: number;
    status: "working" | "done" | "terminated";
    score: number | null;
    at: string;
  }[];
  serverNow: string;
};

export type ResultsData = {
  exam: {
    id: string;
    title: string;
    className: string;
    durationMin: number;
    status: ExamStatus;
    slug: string | null;
    questionCount: number;
    allowRetake: boolean;
    maxAttempts: number;
    hasEssay: boolean;
    publishedAt: string | null;
  };
  summary: {
    joined: number;
    submitted: number;
    attempts: number;
    pendingReview: number;
    avgScore: number | null;
    topScore: number | null;
    topStudent: string | null;
    commentCount?: number;
  };
  distribution: { label: string; count: number }[];
  hardest: { number: number; text: string; correctRate: number | null } | null;
  submissions: {
    id: string;
    studentName: string;
    attempt: number;
    state: "done" | "working" | "disconnected" | "terminated";
    score: number | null;
    correct: number;
    total: number;
    pending: number;
    answered: number;
    seconds: number;
    startedAt: string;
    lastActivity: string | null;
    terminatedAt: string | null;
    terminationReason: string | null;
    bannedUntil: string | null;
    banMinutes: number | null;
  }[];
  serverNow: string;
};

export type PublicQuestion = {
  id: string;
  kind: Kind;
  format: Format;
  text: string;
  story: string;
  image: string | null;
  options: string[];
  points: number;
  required?: boolean;
  matchItems?: string[];
  matchOptions?: string[];
  orderItems?: { index: number; text: string }[];
};

export type TemplateSampleQuestion = {
  format: Format;
  text: string;
  story: string;
  optionsCount: number;
};

export type Template = {
  id: string;
  ownerId: string | null;
  creatorName: string | null;
  creatorPicture: string | null;
  name: string;
  slug: string;
  description: string;
  curriculum: string;
  educationLevel: string;
  subject: string;
  gradeLevel: string;
  category: string;
  questionConfig: { distribution?: Record<string, number>; questionTypes?: string[] };
  questionCount: number;
  durationMin: number;
  difficulty: string;
  instructions: string;
  reusableQuestions: Question[];
  sampleQuestions?: TemplateSampleQuestion[];
  visibility: "public" | "private";
  status: "draft" | "published";
  isBuiltin: boolean;
  createdAt: string;
  updatedAt: string;
};

export type PublicExam = {
  title: string;
  className: string;
  durationMin: number;
  instructions: string;
  teacherNote: string;
  allowComments: boolean;
  shuffle: boolean;
  shuffleAnswers: boolean;
  requiredMode: "all" | "custom";
  showScore: boolean;
  showWrongQuestions: boolean;
  allowRetake: boolean;
  maxAttempts: number;
  status: ExamStatus;
  brand: { accent: string | null; name: string | null; logo: string | null } | null;
  banner: string | null;
  questions: PublicQuestion[];
};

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

export type PublicSubmission = {
  id: string;
  studentName?: string;
  status: "working" | "done" | "terminated";
  attempt: number;
  startedAt: string;
  answers: Answers;
  canRetake: boolean;
  attemptsLeft: number | null;
  termination: {
    reason: string;
    terminatedAt: string | null;
    bannedUntil: string | null;
    banMinutes: number;
  } | null;
  result: {
    showScore: boolean;
    showWrongQuestions: boolean;
    score: number | null;
    correct: number | null;
    total: number;
    pending: number;
    wrongQuestions: WrongQuestionReview[] | null;
  } | null;
};

export type QuestionResult = {
  earned: number;
  max: number;
  status: "correct" | "partial" | "wrong" | "blank" | "pending";
};

export type SubmissionDetail = {
  submission: {
    id: string;
    studentName: string;
    attempt: number;
    status: "working" | "done" | "terminated";
    score: number;
    earned: number;
    maxPoints: number;
    pending: number;
    answers: Answers;
    grades: Record<string, number>;
    detail: Record<string, QuestionResult>;
    terminatedAt: string | null;
    terminationReason: string | null;
    bannedUntil: string | null;
    banMinutes: number | null;
  };
  questions: Question[];
};

import { tr } from "./preferences";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public data?: any,
  ) {
    super(message);
  }
}

export async function api<T>(
  path: string,
  options: { method?: string; body?: unknown; signal?: AbortSignal } = {},
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method: options.method ?? (options.body !== undefined ? "POST" : "GET"),
      headers: options.body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      credentials: "same-origin",
      signal: options.signal,
    });
  } catch (error) {
    if ((error as Error).name === "AbortError") throw error;
    throw new ApiError(0, tr("Tidak dapat terhubung ke server. Periksa koneksi internet.", "Cannot connect to server. Please check your internet connection."));
  }

  const text = await response.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    // Respons bukan JSON (misalnya server API belum berjalan).
  }
  if (!response.ok) {
    const base = data?.error ?? tr(`Server tidak merespons dengan benar (HTTP ${response.status}).`, `Server did not respond properly (HTTP ${response.status}).`);
    throw new ApiError(response.status, data?.detail ? `${base} (${data.detail})` : base, data);
  }
  if (data === null) throw new ApiError(502, tr("Server API tidak merespons dengan benar.", "API server did not respond properly."));
  return data as T;
}

export type SchoolPlanSummary = {
  id: string;
  schoolName: string;
  ownerEmail: string;
  planCode: string;
  maxSeats: number;
  usedSeats: number;
  isOwner: boolean;
  inheritBranding: boolean;
  expiresOn: string;
  daysLeft: number;
};

export type ProStatus = {
  active: boolean;
  expiresOn: string | null;
  daysLeft: number | null;
  isLifetime?: boolean;
  source?: "personal" | "school_owner" | "school_member" | null;
  planTier?: "individual" | "school" | null;
  schoolPlan?: SchoolPlanSummary | null;
  trialAvailable: boolean;
  trialDays: number;
};

export type ProPlanCode =
  | "1_month"
  | "3_months"
  | "lifetime"
  | "school_pro_starter_monthly"
  | "school_pro_starter_yearly"
  | "school_pro_medium_monthly"
  | "school_pro_medium_yearly"
  | "school_pro_max_monthly"
  | "school_pro_max_yearly";

export type ProPlanOption = {
  basePriceIdr?: number;
  discountAmountIdr?: number;
  discountLabel?: string | null;
  code: ProPlanCode;
  label: string;
  labelEn: string;
  priceIdr: number;
  durationDays: number | null;
  isLifetime: boolean;
  tier?: "individual" | "school";
  billingCycle?: "monthly" | "yearly";
  maxSeats?: number;
};

export type ProCheckoutInfo = {
  plans: ProPlanOption[];
  methods: { code: "dana" | "gopay"; label: string }[];
  adminWhatsappReady: boolean;
  proActive: boolean;
  expiresOn: string | null;
  isLifetime: boolean;
  planTier?: "individual" | "school" | null;
  schoolPlan?: SchoolPlanSummary | null;
};

export type ProOrder = {
  id: string;
  status: "pending" | "waiting_payment" | "done" | "cancelled" | "expired";
  paymentMethod: string | null;
  planCode?: ProPlanCode | null;
  planLabel?: string | null;
  durationDays?: number | null;
  planTier?: "individual" | "school" | null;
  maxSeats?: number | null;
  schoolName?: string;
  customerName?: string;
  customerPhone?: string;
  email: string;
  createdAt: string;
  expiresAt?: string;
  priceIdr: number | null;
  adminWhatsappReady: boolean;
};

export type ProBranding = {
  accent: string | null;
  schoolName: string;
  logoUrl: string | null;
  inheritedFromSchool?: boolean;
};
export type ProAiConfig = { active: boolean; config: { enabled: boolean; customPrompt: string } };

export type SchoolPlanMember = {
  id: string;
  email: string;
  role: "admin" | "member";
  registered: boolean;
  name: string | null;
  picture: string | null;
  e2eeReady: boolean;
  createdAt: string;
};

export type SchoolPlanDashboard = {
  active: boolean;
  isOwner: boolean;
  plan: SchoolPlanSummary | null;
  members: SchoolPlanMember[];
};

export type ChatKeyBundle = {
  publicKeyJwk: JsonWebKey;
  signingPublicKeyJwk: JsonWebKey;
  encryptedPrivateBundle: string;
  kdfSalt: string;
  kdfIv: string;
  kdfIterations: number;
  keyVersion: number;
  updatedAt: string;
};

export type ChatKeyLookupItem = {
  email: string;
  registered: boolean;
  name: string | null;
  picture: string | null;
  hasKey: boolean;
  publicKeyJwk: JsonWebKey | null;
  signingPublicKeyJwk: JsonWebKey | null;
};

export type ChatParticipant = {
  email: string;
  name: string | null;
  alias?: string | null;
  picture: string | null;
  role: "admin" | "member";
  hasKey: boolean;
  publicKeyJwk: JsonWebKey | null;
  signingPublicKeyJwk: JsonWebKey | null;
  hasCurrentRoomKey: boolean;
  lastReadSeq?: number;
  lastDeliveredSeq?: number;
  isTyping?: boolean;
  isOnline?: boolean;
  lastSeenAt?: string | null;
};

export type ChatWrappedKey = {
  keyVersion: number;
  wrappedRoomKey: string;
  iv: string;
  ephemeralPublicKeyJwk: JsonWebKey;
  wrappedByEmail: string;
};

export type ChatMessageEnvelope = {
  id: string;
  seq: number;
  conversationId: string;
  senderEmail: string;
  keyVersion: number;
  ciphertext: string;
  iv: string;
  aad: string;
  signature: string;
  replyToId: string | null;
  deletedAt: string | null;
  editedAt?: string | null;
  updatedAt?: string;
  createdAt: string;
};

export type ChatConversation = {
  id: string;
  type: "direct" | "group";
  title: string;
  schoolPlanId: string | null;
  currentKeyVersion: number;
  lastMessageAt: string | null;
  createdAt: string;
  updatedAt: string;
  myRole: "admin" | "member";
  lastReadSeq: number;
  unreadCount: number;
  hasAnyCurrentRoomKey?: boolean;
  participants: ChatParticipant[];
  myKeys: ChatWrappedKey[];
  pendingKeyEmails: string[];
  lastMessage: ChatMessageEnvelope | null;
};

export type ChatSyncResponse = {
  latestSeq: number;
  unreadTotal: number;
  serverNow?: string;
  conversations?: ChatConversation[];
  newMessages?: ChatMessageEnvelope[];
  deletedMessageIds?: string[];
};

export type ExamComment = {
  id: string;
  parentId: string | null;
  authorName: string;
  isTeacher: boolean;
  content: string;
  createdAt: string;
  likesCount: number;
  likedByMe: boolean;
  isOwn: boolean;
  canDelete: boolean;
  replies: ExamComment[];
};
