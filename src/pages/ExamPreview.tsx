import { lazy, Suspense, useCallback, useEffect, useMemo, useState, type CSSProperties } from "react";
import { Brand, Icon } from "../components/Icon";
import MarkdownContent from "../components/MarkdownContent";
import { FormPanelSkeleton, PageSkeleton, StudentExamSkeleton } from "../components/Skeleton";
import { Modal } from "../components/ui";
import {
  api,
  ApiError,
  type Answers,
  type AnswerValue,
  type Exam,
  type ProBranding,
  type PublicExam as PublicExamData,
  type Question,
  type WrongQuestionReview,
} from "../lib/api";
import { formatClock } from "../lib/format";
import { useTitle } from "../lib/hooks";
import { usePreferences } from "../lib/preferences";
import { getFormatLabel, isPublicQuestionAnswered } from "../lib/questions";
import { Link, navigate } from "../lib/router";
import { AnswerInput, Intro, seededShuffle, getOptionOrder } from "./PublicExam";

const WrongQuestionsReview = lazy(() => import("../components/WrongQuestionsReview"));
const NotFound = lazy(() => import("./NotFound"));

type PreviewPhase = "loading" | "notfound" | "error" | "intro" | "exam" | "result";

function normalizeText(value: string) {
  return value.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim().replace(/^[\s.,;:!?"'`()]+|[\s.,;:!?"'`()]+$/g, "");
}

function toPublicExam(exam: Exam, branding: { active: boolean; branding: ProBranding } | null): PublicExamData {
  const proActive = Boolean(branding?.active);
  return {
    title: exam.title,
    className: exam.className,
    durationMin: exam.durationMin,
    instructions: exam.instructions,
    teacherNote: exam.teacherNote,
    allowComments: exam.allowComments,
    shuffle: exam.shuffle,
    shuffleAnswers: exam.shuffleAnswers,
    requiredMode: exam.requiredMode,
    showScore: exam.showScore,
    showWrongQuestions: exam.showWrongQuestions,
    allowRetake: exam.allowRetake,
    maxAttempts: exam.maxAttempts,
    status: exam.status,
    brand: proActive
      ? {
          accent: branding?.branding.accent ?? null,
          name: branding?.branding.schoolName || null,
          logo: branding?.branding.logoUrl ?? null,
        }
      : null,
    banner: proActive ? (exam.bannerUrl ?? null) : null,
    questions: exam.questions.map((q) => ({
      id: q.id,
      kind: q.kind,
      format: q.format,
      text: q.text,
      story: q.story,
      image: q.image,
      options: ["multiple_choice", "multiple_select", "true_false"].includes(q.format) ? q.options : [],
      matchItems: q.format === "matching" ? (q.matchPairs ?? []).map((pair) => pair.left) : undefined,
      matchOptions: q.format === "matching"
        ? [...new Set((q.matchPairs ?? []).map((pair) => pair.right))].sort((a, b) => a.localeCompare(b))
        : undefined,
      orderItems: q.format === "ordering"
        ? seededShuffle((q.orderItems ?? []).map((text, index) => ({ index, text })), q.id)
        : undefined,
      points: q.points,
      required: q.required,
    })),
  };
}

function isObjectiveCorrect(question: Question, answer: AnswerValue): boolean {
  if (question.format === "multiple_choice" || question.format === "true_false") {
    return answer === question.correctIndex;
  }
  if (question.format === "multiple_select") {
    if (!Array.isArray(answer)) return false;
    const a = [...answer].sort((x, y) => x - y);
    const b = [...(question.correctIndices ?? [])].sort((x, y) => x - y);
    return a.length === b.length && a.every((val, i) => val === b[i]);
  }
  if (question.format === "matching") {
    if (typeof answer !== "string") return false;
    try {
      const selected = JSON.parse(answer) as Record<string, unknown>;
      return (question.matchPairs ?? []).every(
        (pair) => typeof selected[pair.left] === "string" && normalizeText(selected[pair.left] as string) === normalizeText(pair.right),
      );
    } catch {
      return false;
    }
  }
  if (question.format === "ordering") {
    if (!Array.isArray(answer)) return false;
    const items = question.orderItems ?? [];
    const expectedRanks = new Array(items.length).fill(-1);
    (question.correctOrder ?? []).forEach((itemIndex, rank) => {
      expectedRanks[itemIndex] = rank;
    });
    return answer.length === expectedRanks.length && answer.every((rank, idx) => rank === expectedRanks[idx]) && answer.every((rank) => rank >= 0);
  }
  return false;
}

function buildPreviewWrongQuestion(
  question: Question,
  index: number,
  answer: AnswerValue | undefined,
  status: "wrong" | "blank",
): WrongQuestionReview {
  const isBlank = status === "blank";
  const item: WrongQuestionReview = {
    id: question.id,
    number: index + 1,
    kind: question.kind,
    format: question.format,
    status,
    story: question.story,
    image: question.image,
    text: question.text,
    studentAnswer: null,
    explanation: isBlank ? "" : (question.explanation ?? "").trim(),
  };

  if (question.format === "multiple_choice" || question.format === "true_false") {
    item.options = question.options;
    if (!isBlank) item.correctIndex = question.correctIndex;
    item.studentAnswer = typeof answer === "number" ? answer : null;
  } else if (question.format === "multiple_select") {
    item.options = question.options;
    if (!isBlank) item.correctIndices = question.correctIndices ?? [];
    item.studentAnswer = Array.isArray(answer) ? answer : null;
  } else if (["short_answer", "fill_blank", "numeric"].includes(question.format)) {
    if (!isBlank) item.acceptedAnswers = question.acceptedAnswers.filter((a) => a.trim());
    item.studentAnswer = typeof answer === "string" && answer.trim() ? answer : null;
  } else if (question.format === "matching") {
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
    item.studentMatches = (question.matchPairs ?? []).map((pair) => {
      const raw = Object.prototype.hasOwnProperty.call(selected, pair.left) ? selected[pair.left] : null;
      return {
        left: pair.left,
        answer: typeof raw === "string" && raw.trim() ? raw : null,
        ...(isBlank ? {} : { correctAnswer: pair.right }),
      };
    });
  } else if (question.format === "ordering") {
    const ranks = Array.isArray(answer) ? answer : [];
    const orderItems = question.orderItems ?? [];
    const shuffled = seededShuffle(
      orderItems.map((text, itemIndex) => {
        const rawRank = typeof ranks[itemIndex] === "number" ? ranks[itemIndex] : -1;
        return {
          text,
          rank: rawRank >= 0 ? rawRank + 1 : null,
        };
      }),
      question.id,
    );
    shuffled.sort((a, b) => {
      if (a.rank !== null && b.rank !== null) return a.rank - b.rank;
      if (a.rank !== null) return -1;
      if (b.rank !== null) return 1;
      return 0;
    });
    item.studentOrder = shuffled;
    if (!isBlank) {
      item.correctOrderItems = question.correctOrder?.length
        ? question.correctOrder.map((itemIdx) => orderItems[itemIdx]).filter((v): v is string => typeof v === "string")
        : orderItems;
    }
  }

  return item;
}

function gradePreview(questions: Question[], answers: Answers) {
  let earned = 0;
  let max = 0;
  let correct = 0;
  let pendingAi = 0;
  let answered = 0;
  const wrongQuestions: WrongQuestionReview[] = [];
  const openFormats = new Set(["short_answer", "fill_blank", "numeric", "essay"]);

  for (let index = 0; index < questions.length; index += 1) {
    const question = questions[index];
    max += question.points;
    const answer = answers[question.id];
    const hasAnswer = answer !== undefined && !(typeof answer === "string" && !answer.trim());
    if (!hasAnswer) {
      if (!openFormats.has(question.format)) {
        wrongQuestions.push(buildPreviewWrongQuestion(question, index, answer, "blank"));
      }
      continue;
    }
    answered += 1;
    if (openFormats.has(question.format)) {
      pendingAi += 1;
    } else if (isObjectiveCorrect(question, answer)) {
      earned += question.points;
      correct += 1;
    } else {
      wrongQuestions.push(buildPreviewWrongQuestion(question, index, answer, "wrong"));
    }
  }
  const score = max === 0 ? 0 : Math.round((earned / max) * 1000) / 10;
  return { earned, max, score, correct, pendingAi, answered, total: questions.length, wrongQuestions };
}

export default function ExamPreview({ id }: { id: string }) {
  const { t, prefs } = usePreferences();
  const [phase, setPhase] = useState<PreviewPhase>("loading");
  const [rawExam, setRawExam] = useState<Exam | null>(null);
  const [branding, setBranding] = useState<{ active: boolean; branding: ProBranding } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [studentName, setStudentName] = useState("Murid Simulasi");
  const [answers, setAnswers] = useState<Answers>({});
  const [attemptSeed, setAttemptSeed] = useState(1);
  const [startedAt, setStartedAt] = useState<number>(() => Date.now());
  const [remaining, setRemaining] = useState(0);
  const [confirming, setConfirming] = useState(false);
  const [showMissing, setShowMissing] = useState(false);

  const publicExam = useMemo(() => (rawExam ? toPublicExam(rawExam, branding) : null), [rawExam, branding]);
  const brand = publicExam?.brand ?? null;
  const brandName = brand?.name || "Ulanganku";
  useTitle(publicExam ? `${t("Preview:", "Preview:")} ${publicExam.title} - ${brandName}` : `${t("Preview Ulangan", "Exam Preview")} - Ulanganku`, true);

  const logo = brand?.logo ?? null;
  useEffect(() => {
    if (!logo) return;
    const link = document.querySelector<HTMLLinkElement>('link[rel~="icon"]');
    if (!link) return;
    const previous = link.href;
    link.href = logo;
    return () => {
      link.href = previous;
    };
  }, [logo]);

  const brandStyle: CSSProperties | undefined = brand?.accent && /^#[0-9a-f]{6}$/i.test(brand.accent)
    ? ({
        "--brand": brand.accent,
        "--brand-fill": brand.accent,
        "--brand-hover": `color-mix(in srgb, ${brand.accent} 85%, black)`,
        "--brand-soft": `color-mix(in srgb, ${brand.accent} 16%, var(--surface))`,
      } as CSSProperties)
    : undefined;

  const loadExam = useCallback(async () => {
    setPhase("loading");
    setError(null);
    try {
      const [examRes, brandRes] = await Promise.all([
        api<{ exam: Exam }>(`/exams/${encodeURIComponent(id)}`),
        api<{ active: boolean; branding: ProBranding }>("/pro/branding").catch(() => null),
      ]);
      setRawExam(examRes.exam);
      setBranding(brandRes);
      setPhase("intro");
    } catch (err) {
      if ((err as ApiError).status === 401) {
        navigate(`/login?next=${encodeURIComponent(`/preview/${id}`)}`, { replace: true });
        return;
      }
      if ((err as ApiError).status === 404) {
        setPhase("notfound");
        return;
      }
      setError((err as Error).message);
      setPhase("error");
    }
  }, [id]);

  useEffect(() => {
    void loadExam();
  }, [loadExam]);

  useEffect(() => {
    if (phase !== "exam" || !publicExam) return;
    const update = () => {
      const deadline = startedAt + publicExam.durationMin * 60_000;
      setRemaining((deadline - Date.now()) / 1000);
    };
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [phase, publicExam, startedAt]);

  function startSimulation(name: string) {
    setStudentName(name.trim() || "Murid Simulasi");
    setAnswers({});
    setConfirming(false);
    setShowMissing(false);
    setAttemptSeed((n) => n + 1);
    const now = Date.now();
    setStartedAt(now);
    if (publicExam) setRemaining(publicExam.durationMin * 60);
    setPhase("exam");
    window.scrollTo(0, 0);
  }

  function resetPreview() {
    setAnswers({});
    setConfirming(false);
    setShowMissing(false);
    setPhase("intro");
    window.scrollTo(0, 0);
  }

  function choose(questionId: string, value: AnswerValue | undefined) {
    setAnswers((prev) => {
      const next = { ...prev };
      if (value === undefined || value === "") delete next[questionId];
      else next[questionId] = value;
      return next;
    });
  }

  const questions = useMemo(() => {
    if (!publicExam) return [];
    return publicExam.shuffle ? seededShuffle(publicExam.questions, `${id}-preview-${attemptSeed}`) : publicExam.questions;
  }, [publicExam, id, attemptSeed]);

  const questionOrder = useMemo(
    () => new Map(questions.map((q, idx) => [q.id, idx + 1])),
    [questions],
  );

  if (phase === "notfound") {
    return (
      <Suspense fallback={<PageSkeleton fullScreen />}>
        <NotFound
          title={t("Ulangan tidak ditemukan", "Exam not found")}
          text={t("Ulangan ini tidak tersedia atau bukan milik akunmu.", "This exam is unavailable or does not belong to your account.")}
        />
      </Suspense>
    );
  }

  const requiredMode = publicExam?.requiredMode === "custom" ? "custom" : "all";
  const isRequiredPreview = (q: (typeof questions)[number]) => requiredMode === "all" || q.required !== false;
  const unansweredIndices = useMemo(
    () =>
      questions.reduce<number[]>((acc, question, idx) => {
        if (isRequiredPreview(question) && !isPublicQuestionAnswered(question, answers[question.id])) acc.push(idx);
        return acc;
      }, []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [questions, answers, requiredMode],
  );
  const unanswered = unansweredIndices.length;
  const answered = questions.length - unanswered;
  const timeUp = phase === "exam" && remaining <= 0;
  const urgent = phase === "exam" && remaining <= 60 && !timeUp;
  const previewResult = rawExam && phase === "result" ? gradePreview(rawExam.questions, answers) : null;

  useEffect(() => {
    if (showMissing && unanswered === 0) setShowMissing(false);
  }, [showMissing, unanswered]);

  function requestPreviewConfirm() {
    if (unanswered > 0 && !timeUp) {
      setShowMissing(true);
      const firstId = questions[unansweredIndices[0]]?.id;
      if (firstId) {
        document.getElementById(`sq-${firstId}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
      }
      return;
    }
    setConfirming(true);
  }

  return (
    <div className="student-page" style={brandStyle}>
      <div className="preview-banner" role="region" aria-label={t("Panel mode preview", "Preview mode bar")}>
        <div className="student-container preview-banner-inner">
          <div className="preview-banner-info">
            <span className="preview-banner-pill"><Icon name="eye" size={14} /> {t("MODE PREVIEW", "PREVIEW MODE")}</span>
            <span>{t("Tampilan persis seperti yang dilihat murid. Jawaban tidak disimpan.", "Exact student experience. Answers are not saved.")}</span>
          </div>
          <div className="preview-banner-actions">
            {publicExam && phase !== "intro" && (
              <button type="button" className="btn btn-outline btn-sm" onClick={resetPreview}>
                <Icon name="refresh" size={14} /> {t("Ulangi", "Restart")}
              </button>
            )}
            <Link to={`/dashboard/ulangan/${id}`} className="btn btn-primary btn-sm">
              {t("Kembali ke Editor", "Back to Editor")}
            </Link>
          </div>
        </div>
      </div>

      <header className="student-header">
        <div className="student-container student-header-inner">
          <Brand size={24} name={brandName} logo={logo} />
        </div>
      </header>

      <main className="student-container">
        {publicExam?.banner && phase === "intro" && <img className="exam-banner" src={publicExam.banner} alt="" loading="lazy" decoding="async" />}
        {phase === "loading" && <StudentExamSkeleton />}

        {phase === "error" && (
          <div className="student-card center">
            <div className="empty-icon empty-icon-danger"><Icon name="alert" size={22} /></div>
            <h1>{t("Gagal memuat preview", "Failed to load preview")}</h1>
            <p>{error}</p>
            <button type="button" className="btn btn-primary" onClick={() => void loadExam()}>{t("Muat ulang", "Reload")}</button>
          </div>
        )}

        {phase === "intro" && publicExam && (
          <Intro
            exam={publicExam}
            defaultName={studentName}
            skipRealNameCheck
            onStart={async (name) => {
              startSimulation(name);
            }}
          />
        )}

        {phase === "exam" && publicExam && (
          <>
            <div className="runner-bar">
              <div className="runner-info">
                <strong>{publicExam.title}</strong>
                <span>{answered} {t("dari", "of")} {questions.length} {t("dijawab", "answered")} · {studentName}</span>
              </div>
              <div className={`runner-timer ${urgent ? "runner-timer-urgent" : ""}`} role="timer" aria-label={t("Sisa waktu", "Time remaining")}>
                <Icon name="clock" size={16} /> {formatClock(Math.max(0, remaining))}
              </div>
              <div className="runner-progress" aria-hidden="true"><span style={{ width: `${(answered / Math.max(1, questions.length)) * 100}%` }} /></div>
            </div>

            <div className="student-questions">
              {questions.map((question, index) => {
                const missing = showMissing && !isPublicQuestionAnswered(question, answers[question.id]) && isRequiredPreview(question) && !timeUp;
                return (
                  <fieldset className={`student-question${missing ? " student-question-missing" : ""}`} id={`sq-${question.id}`} key={question.id}>
                    <legend className="sr-only">{t("Soal", "Question")} {index + 1}</legend>
                    <div className="sq-head">
                      <span className="question-number">{index + 1}</span>
                      <span className="sq-meta">
                        {getFormatLabel(question.format)}
                        {question.points > 1 ? ` · ${t("bobot", "points")} ${question.points}` : ""}
                      </span>
                      {missing ? <span className="sq-required">{t("Wajib dijawab", "Required")}</span> : requiredMode === "custom" && <span className={question.required === false ? "sq-optional" : "sq-required-soft"}>{question.required === false ? t("Opsional", "Optional") : t("Wajib", "Required")}</span>}
                    </div>
                    {question.story && <div className="story-box"><MarkdownContent content={question.story} disableLinks /></div>}
                    {question.image && <img className="question-image" src={question.image} alt={`${t("Gambar soal", "Question image")} ${index + 1}`} loading="lazy" />}
                    <div className="question-text">
                      <MarkdownContent content={question.text || t("Teks soal belum ditulis", "Question text not written yet")} disableLinks />
                    </div>
                    <AnswerInput
                      question={question}
                      disabled={false}
                      value={answers[question.id]}
                      onChange={(value) => choose(question.id, value)}
                      optionOrder={getOptionOrder(question, publicExam.shuffleAnswers, `${id}-preview-${attemptSeed}`)}
                    />
                  </fieldset>
                );
              })}
            </div>

            {showMissing && unanswered > 0 && !timeUp && (
              <div className="notice notice-danger" role="alert">
                <Icon name="alert" size={16} />
                <span>
                  {requiredMode === "custom"
                    ? t(
                        `Soal wajib berikut belum dijawab lengkap: nomor ${unansweredIndices.map((i) => i + 1).join(", ")}. Soal opsional boleh dikosongkan.`,
                        `These required questions are still incomplete: #${unansweredIndices.map((i) => i + 1).join(", ")}. Optional questions may be left blank.`,
                      )
                    : t(
                        `Semua soal wajib dijawab sebelum mengumpulkan. Masih ada ${unanswered} soal belum dijawab lengkap: nomor ${unansweredIndices.map((i) => i + 1).join(", ")}.`,
                        `All questions must be answered before submitting. ${unanswered} question(s) still incomplete: #${unansweredIndices.map((i) => i + 1).join(", ")}.`,
                      )}
                </span>
              </div>
            )}

            <div className="runner-footer">
              <span className="muted">{t("Mode preview · tidak disimpan ke database", "Preview mode · not saved to database")}</span>
              <button type="button" className="btn btn-primary btn-lg" onClick={requestPreviewConfirm}>
                {t("Kumpulkan jawaban", "Submit answers")}
              </button>
            </div>

            {confirming && (
              <Modal
                icon="alert"
                title={t("Kumpulkan jawaban (Preview)?", "Submit answers (Preview)?")}
                description={t("Ini hanya simulasi. Hasil tidak akan masuk ke daftar nilai murid.", "This is a simulation only. Results will not be saved to student scores.")}
                onClose={() => setConfirming(false)}
                footer={
                  <>
                    <button type="button" className="btn btn-outline" onClick={() => setConfirming(false)}>{t("Kembali", "Back")}</button>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => {
                        setConfirming(false);
                        setPhase("result");
                        window.scrollTo(0, 0);
                      }}
                    >
                      {t("Lihat hasil simulasi", "View simulated result")}
                    </button>
                  </>
                }
              >
                <p className="modal-text">
                  {unanswered > 0 ? <><b>{unanswered} {t("soal", "question(s)")}</b> {t("belum dijawab.", "remain unanswered.")}</> : t("Semua soal sudah dijawab.", "All questions answered.")} {t("Sisa waktu", "Time remaining")} {formatClock(Math.max(0, remaining))}.
                </p>
              </Modal>
            )}
          </>
        )}

        {phase === "result" && publicExam && previewResult && (
          <>
            <div className="student-card center">
              <div className="success-check"><Icon name="check" size={26} /></div>
              <h1>{t("Simulasi pengumpulan selesai", "Simulated submission complete")}</h1>
              <p>{publicExam.title} · {studentName}</p>
              {publicExam.showScore ? (
                <div className="score-box">
                  <strong>{new Intl.NumberFormat(prefs.language === "en" ? "en-US" : "id-ID", { maximumFractionDigits: 1 }).format(previewResult.score)}</strong>
                  <span>
                    {previewResult.correct} {t("dari", "of")} {previewResult.total} {t("soal objektif benar", "objective questions correct")}
                  </span>
                </div>
              ) : (
                <p className="muted">{t("Nilai disembunyikan sesuai pengaturan guru.", "Score is hidden per teacher settings.")}</p>
              )}
              {previewResult.pendingAi > 0 && (
                <div className="notice" role="status">
                  <Icon name="sparkle" size={16} />
                  <span>
                    {t(
                      `${previewResult.pendingAi} jawaban isian/uraian dijawab. Pada ujian asli, soal tersebut akan dinilai otomatis oleh AI (gemini-3.5-flash-lite).`,
                      `${previewResult.pendingAi} short/essay answer(s) provided. In a real exam, these are auto-graded by AI (gemini-3.5-flash-lite).`,
                    )}
                  </span>
                </div>
              )}
              <div className="preview-banner-actions" style={{ justifyContent: "center" }}>
                <button type="button" className="btn btn-outline btn-lg" onClick={resetPreview}>
                  <Icon name="refresh" size={16} /> {t("Coba lagi", "Try again")}
                </button>
                <Link to={`/dashboard/ulangan/${id}`} className="btn btn-primary btn-lg">
                  {t("Kembali ke Editor", "Back to Editor")}
                </Link>
              </div>
            </div>
            {publicExam.showWrongQuestions && (
              <Suspense fallback={<FormPanelSkeleton rows={3} />}>
                <WrongQuestionsReview
                  items={previewResult.wrongQuestions}
                  questionOrder={questionOrder}
                  note={
                    previewResult.pendingAi > 0
                      ? t(
                          "Soal isian/uraian yang salah juga akan tampil di sini setelah dinilai AI pada ujian asli.",
                          "Wrong short-answer/essay questions will also appear here after AI grading in a real exam.",
                        )
                      : undefined
                  }
                />
              </Suspense>
            )}
          </>
        )}
      </main>
    </div>
  );
}
