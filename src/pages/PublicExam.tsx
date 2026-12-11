import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Brand, Icon } from "../components/Icon";
import MarkdownContent, { FractionText } from "../components/MarkdownContent";
import NoCopy from "../components/NoCopy";
import { FormPanelSkeleton, PageSkeleton, Skeleton, StudentExamSkeleton } from "../components/Skeleton";
import { Modal } from "../components/ui";
import { api, ApiError, type Answers, type AnswerValue, type PublicExam as PublicExamData, type PublicQuestion, type PublicSubmission } from "../lib/api";
import { getFormatLabel, hasJavanesePrompt, isPublicQuestionAnswered } from "../lib/questions";
import { formatBanDuration, formatClock } from "../lib/format";
import { notifyResultsSync, useTitle } from "../lib/hooks";
import { computeBrandText, resolveTheme, usePreferences } from "../lib/preferences";
import {
  getUnrecognizedNameWarning,
  hasRecognizedIndonesianName,
  stripUnsafeNameChars,
  validateStudentName,
} from "../lib/student-name";

const JavaneseKeyboard = lazy(() => import("../components/JavaneseKeyboard"));
const WrongQuestionsReview = lazy(() => import("../components/WrongQuestionsReview"));
const ExamComments = lazy(() => import("../components/ExamComments"));
const NotFound = lazy(() => import("./NotFound"));

type Phase = "loading" | "notfound" | "closed" | "intro" | "exam" | "terminated" | "result" | "error";

export function seededShuffle<T>(items: T[], seed: string) {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i += 1) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  const random = () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/** Urutan tampil opsi untuk satu soal. Bila pengacakan jawaban aktif, urutan
 *  ditentukan deterministik dari seed percobaan + id soal, tetapi nilai yang
 *  disimpan selalu indeks asli (grading server tidak berubah). */
export function getOptionOrder(question: PublicQuestion, shuffleAnswers: boolean, seed: string): number[] {
  const count = (question.options ?? []).length;
  const base = Array.from({ length: count }, (_, i) => i);
  if (!shuffleAnswers || count < 2) return base;
  // Pilihan berfrasa posisional ("Semua di atas", dsb.) tidak boleh digeser.
  const positional = /semua\s+(di|jawaban|pilihan|pernyataan|opsi)|tidak\s+ada\s+yang\s+benar|keduanya\s+(benar|salah)|all of the above|none of the above/i;
  if ((question.options ?? []).some((opt) => positional.test(opt))) return base;
  return seededShuffle(base, `${seed}:${question.id}`);
}

export default function PublicExam({ slug }: { slug: string }) {
  const { prefs, t } = usePreferences();
  const activeTheme = resolveTheme(prefs.theme);
  const [phase, setPhase] = useState<Phase>("loading");
  const [exam, setExam] = useState<PublicExamData | null>(null);
  const [submission, setSubmission] = useState<PublicSubmission | null>(null);
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const updateSubmission = useCallback((next: PublicSubmission) => setSubmission(next), []);

  const brand = exam?.brand ?? null;
  const brandName = brand?.name || "Ulanganku";
  useTitle(exam ? `${exam.title} - ${brandName}` : `${t("Ulangan", "Exam")} - Ulanganku`, true);

  // Ikon tab browser mengikuti logo sekolah (PRO), dan dikembalikan saat halaman ditutup.
  const logo = brand?.logo ?? null;
  useEffect(() => {
    if (!logo) return;
    const link = document.querySelector<HTMLLinkElement>('link[rel~="icon"]');
    if (!link) return;
    const previousHref = link.href;
    const previousType = link.getAttribute("type");
    link.removeAttribute("type");
    link.href = logo;
    return () => {
      link.href = previousHref;
      if (previousType !== null) link.setAttribute("type", previousType);
      else link.removeAttribute("type");
    };
  }, [logo]);

  // Warna aksen PRO hanya berlaku di halaman ulangan ini.
  const brandStyle: CSSProperties | undefined = brand?.accent && /^#[0-9a-f]{6}$/i.test(brand.accent)
    ? ({
        "--brand": brand.accent,
        "--brand-text": computeBrandText(brand.accent, activeTheme),
        "--brand-fill": brand.accent,
        "--brand-hover": `color-mix(in srgb, ${brand.accent} 85%, black)`,
        "--brand-soft": `color-mix(in srgb, ${brand.accent} ${activeTheme === "dark" ? "18%" : "16%"}, var(--surface))`,
      } as CSSProperties)
    : undefined;

  const applyStart = useCallback((data: { exam: PublicExamData; submission: PublicSubmission; serverNow: string }) => {
    setExam(data.exam);
    setSubmission(data.submission);
    setOffset(new Date(data.serverNow).getTime() - Date.now());
    setPhase(
      data.submission.status === "done"
        ? "result"
        : data.submission.status === "terminated"
          ? "terminated"
          : "exam",
    );
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const info = await api<{ exam: PublicExamData }>(`/public/${encodeURIComponent(slug)}`);
        if (!active) return;
        setExam(info.exam);
        try {
          const started = await api<{ exam: PublicExamData; submission: PublicSubmission; serverNow: string }>(
            `/public/${encodeURIComponent(slug)}/start`,
            { body: {} },
          );
          if (active) applyStart(started);
        } catch (err) {
          if (!active) return;
          const status = (err as ApiError).status;
          if (status === 403) setPhase("closed");
          else if (status === 400) setPhase("intro");
          else throw err;
        }
      } catch (err) {
        if (!active) return;
        if ((err as ApiError).status === 404) setPhase("notfound");
        else {
          setError((err as Error).message);
          setPhase("error");
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [slug, applyStart]);

  if (phase === "notfound") {
    return (
      <Suspense fallback={<PageSkeleton fullScreen />}>
        <NotFound title={t("Ulangan tidak ditemukan", "Exam not found")} text={t("Tautan ini tidak aktif atau sudah dihapus oleh guru. Periksa kembali tautan yang kamu terima.", "This link is inactive or was deleted by the teacher. Please check the link you received.")} />
      </Suspense>
    );
  }

  return (
    <div className="student-page" style={brandStyle}>
      <header className="student-header">
        <div className="student-container student-header-inner">
          <Brand size={24} name={brandName} logo={logo} />
        </div>
      </header>

      <main className="student-container">
        {exam?.banner && phase === "intro" && <img className="exam-banner" src={exam.banner} alt="" loading="lazy" decoding="async" />}
        {phase === "loading" && <StudentExamSkeleton />}

        {phase === "error" && (
          <div className="student-card center">
            <div className="empty-icon empty-icon-danger"><Icon name="alert" size={22} /></div>
            <h1>{t("Gagal memuat ulangan", "Failed to load exam")}</h1>
            <p>{error}</p>
            <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>{t("Muat ulang", "Reload")}</button>
          </div>
        )}

        {phase === "closed" && exam && (
          <div className="student-card center">
            <div className="empty-icon"><Icon name="lock" size={22} /></div>
            <h1>{exam.title}</h1>
            <p>{t("Ulangan ini sudah ditutup oleh guru, jadi belum bisa dikerjakan.", "This exam has been closed by the teacher.")}</p>
          </div>
        )}

        {phase === "intro" && exam && (
          <Intro
            exam={exam}
            onStart={async (name) => {
              const started = await api<{ exam: PublicExamData; submission: PublicSubmission; serverNow: string }>(
                `/public/${encodeURIComponent(slug)}/start`,
                { body: { name } },
              );
              notifyResultsSync({ slug });
              applyStart(started);
            }}
          />
        )}

        {phase === "exam" && exam && submission && (
          <Runner
            key={submission.id}
            slug={slug}
            exam={exam}
            submission={submission}
            offset={offset}
            onDone={(done) => {
              setSubmission(done);
              setPhase("result");
              window.scrollTo(0, 0);
            }}
            onTerminated={(terminatedSub, serverNow) => {
              setSubmission(terminatedSub);
              if (serverNow) setOffset(new Date(serverNow).getTime() - Date.now());
              setPhase("terminated");
              window.scrollTo(0, 0);
            }}
          />
        )}

        {phase === "terminated" && exam && submission && (
          <TerminatedView
            slug={slug}
            exam={exam}
            submission={submission}
            offset={offset}
            onResumed={applyStart}
          />
        )}

        {phase === "result" && exam && submission && (
          <Result
            slug={slug}
            exam={exam}
            submission={submission}
            onSubmissionUpdate={updateSubmission}
            onRetake={async () => {
              const started = await api<{ exam: PublicExamData; submission: PublicSubmission; serverNow: string }>(
                `/public/${encodeURIComponent(slug)}/start`,
                { body: { retake: true } },
              );
              notifyResultsSync({ slug });
              applyStart(started);
              window.scrollTo(0, 0);
            }}
          />
        )}
      </main>
    </div>
  );
}

export function Intro({
  exam,
  onStart,
  defaultName = "",
  skipRealNameCheck = false,
}: {
  exam: PublicExamData;
  onStart: (name: string) => Promise<void>;
  defaultName?: string;
  skipRealNameCheck?: boolean;
}) {
  const { t } = usePreferences();
  const [name, setName] = useState(defaultName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nameWarning, setNameWarning] = useState<string | null>(null);
  const [warnedName, setWarnedName] = useState<string | null>(null);

  async function submit() {
    const checked = validateStudentName(name);
    if (!checked.ok) {
      setError(checked.error);
      setNameWarning(null);
      setWarnedName(null);
      return;
    }
    if (!skipRealNameCheck && !hasRecognizedIndonesianName(checked.value)) {
      setError(null);
      if (warnedName !== checked.value) {
        setNameWarning(getUnrecognizedNameWarning());
        setWarnedName(checked.value);
        return;
      }
    } else {
      setNameWarning(null);
      setWarnedName(null);
    }
    setBusy(true);
    setError(null);
    try {
      await onStart(checked.value);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="student-card">
      <span className="eyebrow">{t("ULANGAN", "EXAM")}</span>
      <h1>{exam.title}</h1>
      {exam.instructions?.trim() && <div className="student-instructions"><strong>{t("Petunjuk pengerjaan", "Instructions")}</strong><p>{exam.instructions}</p></div>}
      {exam.teacherNote?.trim() && <div className="student-instructions student-teacher-note"><strong>{t("Catatan guru", "Teacher's note")}</strong><p>{exam.teacherNote}</p></div>}
      <div className="exam-meta">
        {exam.className && <span><Icon name="users" size={15} /> {t("Kelas", "Class")} {exam.className}</span>}
        <span><Icon name="file" size={15} /> {exam.questions.length} {t("soal", "questions")}</span>
        <span><Icon name="clock" size={15} /> {exam.durationMin} {t("menit", "min")}</span>
      </div>

      <label className="field">
        <span>{t("Nama lengkap", "Full name")}</span>
        <input
          className="plain-input"
          placeholder={t("Tulis namamu", "Enter your name")}
          value={name}
          maxLength={60}
          autoComplete="name"
          spellCheck={false}
          autoFocus
          onChange={(event) => {
            setName(stripUnsafeNameChars(event.target.value));
            if (error) setError(null);
            if (nameWarning) setNameWarning(null);
            if (warnedName) setWarnedName(null);
          }}
          onBlur={() => {
            if (skipRealNameCheck || name.trim().length < 2) return;
            const checked = validateStudentName(name);
            if (checked.ok && !hasRecognizedIndonesianName(checked.value)) {
              setNameWarning(getUnrecognizedNameWarning());
            } else {
              setNameWarning(null);
            }
          }}
          onKeyDown={(event) => event.key === "Enter" && name.trim().length >= 2 && !busy && submit()}
        />
        <small className="muted">
          {t(
            "Gunakan nama asli yang sopan (huruf, angka, spasi, titik, tanda hubung, atau apostrof).",
            "Use a polite real name (letters, numbers, spaces, periods, hyphens, or apostrophes).",
          )}
        </small>
      </label>

      <ul className="rules">
        <li>{t("Waktu berjalan sejak kamu menekan tombol mulai.", "The timer starts as soon as you press Start.")}</li>
        <li>{exam.requiredMode === "custom" ? t("Soal yang ditandai wajib harus dijawab sebelum mengumpulkan. Soal lainnya boleh dikosongkan.", "Questions marked required must be answered before submitting. Others may be left blank.") : t("Semua soal wajib dijawab sebelum mengumpulkan jawaban.", "All questions must be answered before submitting.")}</li>
        <li>{t("Jawaban tersimpan otomatis. Jika terputus, buka tautan ini lagi dari perangkat yang sama.", "Answers are auto-saved. If disconnected, reopen this link on the same device.")}</li>
        <li>
          {exam.allowRetake
            ? exam.maxAttempts > 0
              ? t(`Kamu boleh mengerjakan ulang di perangkat ini, maksimal ${exam.maxAttempts} kali.`, `You may retake this exam on this device up to ${exam.maxAttempts} times.`)
              : t("Kamu boleh mengerjakan ulang di perangkat ini setelah selesai.", "You may retake this exam on this device after finishing.")
            : t("Satu perangkat hanya mendapat satu kesempatan mengerjakan.", "Each device is allowed one attempt.")}
        </li>
      </ul>

      {error && <div className="notice notice-danger" role="alert"><Icon name="alert" size={16} /><span>{error}</span></div>}
      {nameWarning && !error && (
        <div className="notice notice-warn" role="status">
          <Icon name="alert" size={16} />
          <span>{nameWarning}</span>
        </div>
      )}

      <button type="button" className="btn btn-primary btn-lg btn-block" disabled={busy || name.trim().length < 2} onClick={submit}>
        {busy
          ? t("Memulai...", "Starting...")
          : warnedName
            ? t("Tetap mulai dengan nama ini", "Start anyway with this name")
            : t("Mulai mengerjakan", "Start exam")}
      </button>
    </div>
  );
}

function Runner({
  slug,
  exam,
  submission,
  offset,
  onDone,
  onTerminated,
}: {
  slug: string;
  exam: PublicExamData;
  submission: PublicSubmission;
  offset: number;
  onDone: (submission: PublicSubmission) => void;
  onTerminated: (submission: PublicSubmission, serverNow?: string) => void;
}) {
  const { t } = usePreferences();
  const [answers, setAnswers] = useState<Answers>(submission.answers);
  const [remaining, setRemaining] = useState(() => secondsLeft());
  const [saveState, setSaveState] = useState<"saved" | "saving" | "offline">("saved");
  const [confirming, setConfirming] = useState(false);
  const [showMissing, setShowMissing] = useState(false);
  const [leaveWarning, setLeaveWarning] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const answersRef = useRef(answers);
  answersRef.current = answers;
  const dirty = useRef(false);
  const finished = useRef(false);
  const allowLeaveRef = useRef(false);
  const saveStoppedRef = useRef(false);
  const confirmingRef = useRef(confirming);
  confirmingRef.current = confirming;
  const submittingRef = useRef(false);
  const finishRef = useRef<() => Promise<void>>(() => Promise.resolve());

  const questions = useMemo(
    () => (exam.shuffle ? seededShuffle(exam.questions, submission.id) : exam.questions),
    [exam, submission.id],
  );

  function secondsLeft() {
    const deadline = new Date(submission.startedAt).getTime() + exam.durationMin * 60_000;
    return (deadline - (Date.now() + offset)) / 1000;
  }

  const persist = useCallback(async () => {
    if (finished.current || saveStoppedRef.current) return;
    setSaveState("saving");
    dirty.current = false;
    try {
      await api(`/public/${encodeURIComponent(slug)}/save`, { body: { answers: answersRef.current } });
      notifyResultsSync({ slug });
      setSaveState(dirty.current ? "saving" : "saved");
    } catch (err) {
      if (err instanceof ApiError && err.data?.code === "SESSION_TERMINATED" && err.data?.submission) {
        finished.current = true;
        saveStoppedRef.current = true;
        if (window.history.state?.ulangankuExamGuard === submission.id) {
          window.history.replaceState(null, "", window.location.pathname + window.location.search + window.location.hash);
        }
        onTerminated(err.data.submission as PublicSubmission, err.data.serverNow as string | undefined);
        return;
      }
      if ((err as ApiError).status === 409) {
        saveStoppedRef.current = true;
        void finishRef.current();
        return;
      }
      dirty.current = true;
      setSaveState("offline");
    }
  }, [onTerminated, slug, submission.id]);

  const flushSave = useCallback(() => {
    if (finished.current || saveStoppedRef.current || !dirty.current) return;
    dirty.current = false;
    try {
      void fetch(`/api/public/${encodeURIComponent(slug)}/save`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers: answersRef.current }),
        credentials: "same-origin",
        keepalive: true,
      });
    } catch {
      dirty.current = true;
    }
  }, [slug]);

  const finish = useCallback(async () => {
    if (finished.current || submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const result = await api<{ submission: PublicSubmission }>(`/public/${encodeURIComponent(slug)}/submit`, {
        body: { answers: answersRef.current },
      });
      notifyResultsSync({ slug });
      finished.current = true;
      if (window.history.state?.ulangankuExamGuard === submission.id) {
        window.history.replaceState(null, "", window.location.pathname + window.location.search + window.location.hash);
      }
      onDone(result.submission);
    } catch (err) {
      if (err instanceof ApiError && err.data?.code === "SESSION_TERMINATED" && err.data?.submission) {
        finished.current = true;
        saveStoppedRef.current = true;
        if (window.history.state?.ulangankuExamGuard === submission.id) {
          window.history.replaceState(null, "", window.location.pathname + window.location.search + window.location.hash);
        }
        onTerminated(err.data.submission as PublicSubmission, err.data.serverNow as string | undefined);
        return;
      }
      setSubmitError((err as Error).message);
      submittingRef.current = false;
      setSubmitting(false);
    }
  }, [slug, submission.id, onDone, onTerminated]);
  finishRef.current = finish;

  // Timer.
  useEffect(() => {
    const timer = window.setInterval(() => setRemaining(secondsLeft()), 1000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Simpan otomatis: debounce saat menjawab + detak berkala.
  useEffect(() => {
    if (!dirty.current) return;
    const timer = window.setTimeout(persist, 1200);
    return () => window.clearTimeout(timer);
  }, [answers, persist]);

  useEffect(() => {
    const beat = window.setInterval(persist, 8_000);
    return () => window.clearInterval(beat);
  }, [persist]);

  useEffect(() => {
    const onPageHide = () => flushSave();
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") flushSave();
      else if (document.visibilityState === "visible") void persist();
    };
    window.addEventListener("pagehide", onPageHide);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [flushSave, persist]);

  // Waktu habis: kumpulkan otomatis, ulangi (jeda 4 detik) bila gagal.
  const timeUp = remaining <= 0;
  useEffect(() => {
    if (!timeUp || submitting || finished.current) return;
    const timer = window.setTimeout(finish, submitError ? 4000 : 0);
    return () => window.clearTimeout(timer);
  }, [timeUp, submitting, submitError, finish]);

  useEffect(() => {
    const handler = (event: BeforeUnloadEvent) => {
      if (!finished.current && !allowLeaveRef.current) {
        flushSave();
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [flushSave]);

  useEffect(() => {
    const currentUrl = () => window.location.pathname + window.location.search + window.location.hash;
    const buildGuardState = () => ({
      ...(window.history.state && typeof window.history.state === "object" ? window.history.state : {}),
      ulangankuExamGuard: submission.id,
    });
    if (window.history.state?.ulangankuExamGuard !== submission.id) {
      window.history.pushState(buildGuardState(), "", currentUrl());
    }
    const onPopState = () => {
      if (finished.current || allowLeaveRef.current) return;
      window.history.pushState(buildGuardState(), "", currentUrl());
      if (confirmingRef.current) setConfirming(false);
      else setLeaveWarning(true);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [submission.id]);

  function leaveExam() {
    flushSave();
    allowLeaveRef.current = true;
    setLeaveWarning(false);
    if (window.history.length > 2) window.history.go(-2);
    else window.history.back();
  }

  function choose(questionId: string, value: AnswerValue | undefined) {
    dirty.current = true;
    setAnswers((prev) => {
      const next = { ...prev };
      if (value === undefined || value === "") delete next[questionId];
      else next[questionId] = value;
      return next;
    });
    setSaveState("saving");
  }

  const requiredMode = exam.requiredMode === "custom" ? "custom" : "all";
  const isRequired = (q: PublicQuestion) => requiredMode === "all" || q.required !== false;
  const unansweredIndices = useMemo(
    () =>
      questions.reduce<number[]>((acc, question, idx) => {
        if (isRequired(question) && !isPublicQuestionAnswered(question, answers[question.id])) acc.push(idx);
        return acc;
      }, []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [questions, answers, requiredMode],
  );
  const unanswered = unansweredIndices.length;
  const answered = questions.length - unanswered;
  const urgent = remaining <= 60 && !timeUp;

  useEffect(() => {
    if (showMissing && unanswered === 0) setShowMissing(false);
  }, [showMissing, unanswered]);

  function requestConfirm() {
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
    <>
      <div className="runner-bar">
        <div className="runner-info">
          <strong>{exam.title}</strong>
          <span>{answered} {t("dari", "of")} {questions.length} {t("dijawab", "answered")}{submission.attempt > 1 ? ` · ${t("Percobaan ke-", "Attempt #")}${submission.attempt}` : ""}</span>
        </div>
        <div className={`runner-timer ${urgent ? "runner-timer-urgent" : ""}`} role="timer" aria-label={t("Sisa waktu", "Time remaining")}>
          <Icon name="clock" size={16} /> {formatClock(remaining)}
        </div>
        <div className="runner-progress" aria-hidden="true"><span style={{ width: `${(answered / Math.max(1, questions.length)) * 100}%` }} /></div>
      </div>

      {saveState === "offline" && (
        <div className="notice notice-danger" role="alert">
          <Icon name="alert" size={16} />
          <span>{t("Belum terhubung ke server. Jawabanmu masih ada di layar dan akan dicoba disimpan lagi.", "Not connected to the server. Your answers are still on screen and we will retry saving.")}</span>
        </div>
      )}

      {timeUp && (
        <div className="notice" role="status">
          <Icon name="clock" size={16} />
          <span>{t("Waktu habis. Jawabanmu sedang dikumpulkan...", "Time's up. Submitting your answers...")}</span>
        </div>
      )}

      <div className="student-questions">
        {questions.map((question, index) => {
          const isAnswered = isPublicQuestionAnswered(question, answers[question.id]);
          const missing = showMissing && !isAnswered && isRequired(question) && !timeUp;
          return (
            <fieldset className={`student-question${missing ? " student-question-missing" : ""}`} id={`sq-${question.id}`} key={question.id} disabled={timeUp || submitting}>
              <legend className="sr-only">{t("Soal", "Question")} {index + 1}</legend>
              <NoCopy>
              <div className="sq-head">
                <span className="question-number">{index + 1}</span>
                <span className="sq-meta">
                  {getFormatLabel(question.format)}
                  {question.points > 1 ? ` · ${t("bobot", "points")} ${question.points}` : ""}
                </span>
                {missing ? <span className="sq-required">{t("Wajib dijawab", "Required")}</span> : requiredMode === "custom" && <span className={question.required === false ? "sq-optional" : "sq-required-soft"}>{question.required === false ? t("Opsional", "Optional") : t("Wajib", "Required")}</span>}
              </div>
              {question.story && <div className="story-box"><MarkdownContent content={question.story} disableLinks /></div>}
              {question.image && <img className="question-image" src={question.image} alt={`${t("Gambar soal", "Question image")} ${index + 1}`} loading="lazy" draggable={false} />}
              <div className="question-text"><MarkdownContent content={question.text} disableLinks /></div>
              <AnswerInput
                question={question}
                disabled={timeUp || submitting}
                value={answers[question.id]}
                onChange={(value) => choose(question.id, value)}
                optionOrder={getOptionOrder(question, exam.shuffleAnswers, submission.id)}
              />
              </NoCopy>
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
        <span className="muted">
          {saveState === "saving" ? t("Menyimpan...", "Saving...") : saveState === "offline" ? t("Gagal menyimpan", "Save failed") : t("Jawaban tersimpan", "Answers saved")}
        </span>
        <button type="button" className="btn btn-primary btn-lg" onClick={requestConfirm} disabled={timeUp || submitting}>
          {t("Kumpulkan jawaban", "Submit answers")}
        </button>
      </div>

      {submitError && !confirming && (
        <div className="notice notice-danger" role="alert"><Icon name="alert" size={16} /><span>{submitError}</span></div>
      )}

      {confirming && (
        <Modal
          icon="alert"
          title={t("Kumpulkan jawaban?", "Submit answers?")}
          description={t("Setelah dikumpulkan, jawaban tidak bisa diubah.", "Once submitted, answers cannot be changed.")}
          onClose={() => !submitting && setConfirming(false)}
          footer={
            <>
              <button type="button" className="btn btn-outline" onClick={() => setConfirming(false)} disabled={submitting}>{t("Kembali", "Back")}</button>
              <button type="button" className="btn btn-primary" onClick={finish} disabled={submitting || (!timeUp && unanswered > 0)}>{submitting ? t("Mengumpulkan...", "Submitting...") : t("Ya, kumpulkan", "Yes, submit")}</button>
            </>
          }
        >
          <p className="modal-text">
            {unanswered > 0 ? <><b>{unanswered} {t("soal", "question(s)")}</b> {t("belum kamu jawab.", "remain unanswered.")}</> : t("Semua soal sudah dijawab.", "All questions answered.")} {t("Sisa waktu", "Time remaining")} {formatClock(remaining)}.
          </p>
          {submitError && <div className="notice notice-danger" role="alert"><Icon name="alert" size={16} /><span>{submitError}</span></div>}
        </Modal>
      )}

      {leaveWarning && !confirming && (
        <Modal
          icon="alert"
          title={t("Keluar dari ulangan?", "Leave exam?")}
          description={t("Kamu masih sedang mengerjakan soal. Jawaban yang sudah diisi tersimpan otomatis.", "You are still working on the exam. Your entered answers are auto-saved.")}
          onClose={() => setLeaveWarning(false)}
          footer={
            <>
              <button type="button" className="btn btn-outline" onClick={leaveExam}>{t("Tetap keluar", "Leave anyway")}</button>
              <button type="button" className="btn btn-primary" onClick={() => setLeaveWarning(false)}>{t("Lanjut mengerjakan", "Continue exam")}</button>
            </>
          }
        >
          <p className="modal-text">
            {t("Tekan ‘Lanjut mengerjakan’ agar tetap berada di halaman soal dan tidak berpindah ke tautan lain.", "Press ‘Continue exam’ to stay on the questions and avoid navigating away.")}
          </p>
        </Modal>
      )}
    </>
  );
}

export function AnswerInput({
  question,
  disabled,
  value,
  onChange,
  optionOrder,
}: {
  question: PublicQuestion;
  disabled: boolean;
  value: AnswerValue | undefined;
  onChange: (value: AnswerValue | undefined) => void;
  optionOrder?: number[];
}) {
  const { t } = usePreferences();
  const shortInputRef = useRef<HTMLInputElement | null>(null);
  const essayInputRef = useRef<HTMLTextAreaElement | null>(null);
  const questionNeedsJava = hasJavanesePrompt(`${question.text} ${question.story ?? ""}`);

  if (["short_answer", "fill_blank", "numeric"].includes(question.format)) {
    const text = typeof value === "string" ? value : "";
    const showJavaKeyboard = question.format !== "numeric" && questionNeedsJava;
    return (
      <div>
        <input
          ref={shortInputRef}
          className={`plain-input ${showJavaKeyboard ? "java-script-input" : ""}`}
          placeholder={question.format === "numeric" ? t("Masukkan angka", "Enter a number") : question.format === "fill_blank" ? t("Lengkapi jawaban", "Fill in the blank") : t("Ketik jawabanmu", "Type your answer")}
          aria-label={getFormatLabel(question.format)}
          inputMode={question.format === "numeric" ? "decimal" : "text"}
          maxLength={300}
          autoComplete="off"
          value={text}
          onChange={(event) => onChange(event.target.value)}
        />
        {showJavaKeyboard && (
          <Suspense fallback={<Skeleton width="100%" height={40} radius={8} style={{ marginTop: 10 }} />}>
            <JavaneseKeyboard
              value={text}
              onChange={(next) => onChange(next)}
              inputRef={shortInputRef}
              maxLength={300}
              defaultOpen
              disabled={disabled}
            />
          </Suspense>
        )}
      </div>
    );
  }
  if (question.format === "essay") {
    const text = typeof value === "string" ? value : "";
    return (
      <div>
        <textarea
          ref={essayInputRef}
          className={`question-input essay-input ${questionNeedsJava ? "java-script-input" : ""}`}
          rows={6}
          placeholder={t("Tulis jawabanmu di sini...", "Write your answer here...")}
          aria-label={t("Jawaban uraian", "Essay answer")}
          maxLength={5000}
          value={text}
          onChange={(event) => onChange(event.target.value)}
        />
        <div className="char-count">{text.length} / 5000</div>
        {questionNeedsJava && (
          <Suspense fallback={<Skeleton width="100%" height={40} radius={8} style={{ marginTop: 10 }} />}>
            <JavaneseKeyboard
              value={text}
              onChange={(next) => onChange(next)}
              inputRef={essayInputRef}
              multiline
              maxLength={5000}
              defaultOpen
              disabled={disabled}
            />
          </Suspense>
        )}
      </div>
    );
  }
  if (question.format === "multiple_select") {
    const selected = Array.isArray(value) ? value : [];
    return (
      <div className="student-options">
        <p className="muted student-answer-hint">{t("Pilih semua jawaban yang benar.", "Select all correct answers.")}</p>
        {(optionOrder ?? (question.options ?? []).map((_, i) => i)).map((originalIndex, displayPos) => {
          const option = (question.options ?? [])[originalIndex];
          return (
          <label className={`student-option ${selected.includes(originalIndex) ? "student-option-on" : ""}`} key={originalIndex}>
            <input type="checkbox" disabled={disabled} checked={selected.includes(originalIndex)} onChange={(event) => onChange(event.target.checked ? [...selected, originalIndex] : selected.filter((item) => item !== originalIndex))} />
            <span className="option-letter">{String.fromCharCode(65 + displayPos)}</span><span><FractionText text={option} /></span>
          </label>
          );
        })}
      </div>
    );
  }
  if (question.format === "matching") {
    let selected: Record<string, string> = {};
    if (typeof value === "string") {
      try {
        const parsed = JSON.parse(value);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          selected = parsed as Record<string, string>;
        }
      } catch {
        selected = {};
      }
    }
    const items = question.matchItems ?? [];
    const choices = question.matchOptions ?? [];
    return (
      <div className="matching-student-list">
        {items.map((item) => (
          <label className="matching-student-row" key={item}>
            <span><FractionText text={item} /></span>
            <select className="select" aria-label={`${t("Pasangan untuk", "Match for")} ${item}`} value={selected[item] ?? ""} onChange={(event) => onChange(JSON.stringify({ ...selected, [item]: event.target.value }))}>
              <option value="">{t("Pilih pasangan…", "Select match…")}</option>
              {choices.map((choice) => <option key={choice} value={choice}>{choice}</option>)}
            </select>
          </label>
        ))}
      </div>
    );
  }
  if (question.format === "ordering") {
    const items = question.orderItems ?? [];
    const itemCount = items.length;
    const selected = Array.isArray(value) ? value : new Array(itemCount).fill(-1);
    return (
      <div className="ordering-student-list">
        <p className="muted student-answer-hint">{t(`Pilih posisi setiap item, dari 1 sampai ${itemCount}.`, `Choose each item's position, from 1 to ${itemCount}.`)}</p>
        {items.map((item) => (
          <label className="ordering-student-row" key={item.index}>
            <span><FractionText text={item.text} /></span>
            <select className="select" aria-label={`${t("Posisi untuk", "Position for")} ${item.text}`} value={selected[item.index] ?? -1} onChange={(event) => {
              const next = Array.from({ length: itemCount }, (_, i) => Number(selected[i] ?? -1));
              const nextRank = Number(event.target.value);
              const conflict = next.findIndex((rank, i) => i !== item.index && rank === nextRank);
              if (conflict >= 0) next[conflict] = -1;
              next[item.index] = nextRank;
              onChange(next);
            }}>
              <option value={-1}>{t("Pilih urutan", "Select order")}</option>
              {items.map((_, rank) => <option key={rank} value={rank} disabled={selected.some((value, i) => i !== item.index && value === rank)}>{rank + 1}</option>)}
            </select>
          </label>
        ))}
      </div>
    );
  }
  return (
    <div className={`student-options ${question.format === "true_false" ? "student-options-row" : ""}`}>
      {(optionOrder ?? (question.options ?? []).map((_, i) => i)).map((oi, displayPos) => {
        const option = (question.options ?? [])[oi];
        return (
        <label className={`student-option ${value === oi ? "student-option-on" : ""}`} key={oi}>
          <input type="radio" disabled={disabled} name={`q-${question.id}`} checked={value === oi} onChange={() => onChange(oi)} />
          {question.format === "multiple_choice" && <span className="option-letter">{String.fromCharCode(65 + displayPos)}</span>}
          <span>{question.format === "true_false" ? (option === "Benar" ? t("Benar", "True") : option === "Salah" ? t("Salah", "False") : option) : <FractionText text={option} />}</span>
        </label>
        );
      })}
    </div>
  );
}

function Result({ slug, exam, submission, onSubmissionUpdate, onRetake }: {
  slug: string;
  exam: PublicExamData;
  submission: PublicSubmission;
  onSubmissionUpdate: (submission: PublicSubmission) => void;
  onRetake: () => Promise<void>;
}) {
  const { t, prefs } = usePreferences();
  const [busy, setBusy] = useState(false);
  const [grading, setGrading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const gradingLock = useRef(false);
  const autoAttempted = useRef(false);
  const result = submission.result;
  const questionOrder = useMemo(() => {
    const ordered = exam.shuffle ? seededShuffle(exam.questions, submission.id) : exam.questions;
    return new Map(ordered.map((q, idx) => [q.id, idx + 1]));
  }, [exam, submission.id]);

  const runAiGrading = useCallback(async () => {
    if (gradingLock.current || !submission.result?.pending) return;
    gradingLock.current = true;
    setGrading(true);
    setError(null);
    let current = submission;
    try {
      // Gemma 4 menilai maksimal 3 jawaban terbuka per request agar fungsi serverless
      // tidak timeout. Proses berlanjut otomatis sampai seluruh jawaban selesai dinilai.
      for (let batch = 0; batch < 80 && (current.result?.pending ?? 0) > 0; batch += 1) {
        const response = await api<{ submission: PublicSubmission; processed: number; model: string }>(
          `/public/${encodeURIComponent(slug)}/grade-ai`,
          { body: {} },
        );
        current = response.submission;
        onSubmissionUpdate(current);
        if (!response.processed) break;
      }
      if ((current.result?.pending ?? 0) > 0) {
        throw new Error(t("Sebagian jawaban belum berhasil dinilai AI. Tekan ‘Coba lagi’ untuk melanjutkan penilaian.", "Some answers could not be graded by AI yet. Press ‘Try again’ to continue grading."));
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("Penilaian AI gagal. Coba lagi.", "AI grading failed. Try again."));
    } finally {
      gradingLock.current = false;
      setGrading(false);
    }
  }, [onSubmissionUpdate, slug, submission, t]);

  useEffect(() => {
    autoAttempted.current = false;
  }, [submission.id]);

  useEffect(() => {
    if ((result?.pending ?? 0) > 0 && !autoAttempted.current) {
      autoAttempted.current = true;
      void runAiGrading();
    }
  }, [result?.pending, runAiGrading]);

  return (
    <>
      <div className="student-card center">
        <div className="success-check"><Icon name="check" size={26} /></div>
        <h1>{t("Jawaban sudah dikumpulkan", "Answers submitted")}</h1>
        <p>{exam.title}</p>
        {result && result.pending > 0 ? (
          <p className="muted">{t("Penilaian jawaban sedang berlangsung. Hasil akan diperbarui setelah pemeriksaan selesai.", "Grading is in progress. Results will update automatically when complete.")}</p>
        ) : result?.showScore && result.score !== null ? (
          <div className="score-box">
            <strong>{new Intl.NumberFormat(prefs.language === "en" ? "en-US" : "id-ID", { maximumFractionDigits: 1 }).format(result.score)}</strong>
            <span>{result.correct} {t("dari", "of")} {result.total} {t("soal benar", "questions correct")}</span>
          </div>
        ) : (
          <p className="muted">{t("Nilai disembunyikan sesuai pengaturan guru.", "Score is hidden per teacher settings.")}</p>
        )}
        {result && result.pending > 0 && (
          <div className="notice" role="status" aria-live="polite">
            <Icon name={grading ? "sparkle" : "clock"} size={16} />
            <span>{grading ? t(`Model gemini-3.5-flash-lite sedang memeriksa ${result.pending} jawaban singkat, isian, dan uraian. Nilai akan diperbarui otomatis.`, `Model gemini-3.5-flash-lite is grading ${result.pending} short-answer, fill-in, and essay response(s). Scores will update automatically.`) : error || t(`${result.pending} jawaban masih menunggu penilaian AI.`, `${result.pending} answer(s) awaiting AI grading.`)}</span>
            {!grading && <button className="btn btn-outline btn-sm" type="button" onClick={() => { autoAttempted.current = true; void runAiGrading(); }}>{t("Coba lagi", "Retry")}</button>}
          </div>
        )}
        {submission.canRetake ? (
          <>
            <button
              type="button"
              className="btn btn-primary btn-lg"
              disabled={busy || grading}
              onClick={async () => {
                setBusy(true);
                setError(null);
                try {
                  await onRetake();
                } catch (err) {
                  setError((err as Error).message);
                  setBusy(false);
                }
              }}
            >
              <Icon name="refresh" size={16} /> {busy ? t("Menyiapkan...", "Preparing...") : t("Kerjakan lagi", "Retake exam")}
            </button>
            <p className="muted">
              {submission.attemptsLeft === null ? t("Percobaan tidak dibatasi.", "Unlimited attempts.") : `${t("Sisa percobaan:", "Attempts left:")} ${submission.attemptsLeft}.`} {t(`Percobaan ke-${submission.attempt} sudah selesai.`, `Attempt #${submission.attempt} completed.`)}
            </p>
            {error && (result?.pending ?? 0) === 0 && <div className="notice notice-danger" role="alert"><Icon name="alert" size={16} /><span>{error}</span></div>}
          </>
        ) : (
          <p className="muted">{t("Kamu boleh menutup halaman ini.", "You may close this page.")}</p>
        )}
      </div>
      {result && result.pending === 0 && result.showWrongQuestions && result.wrongQuestions !== null && (
        <Suspense fallback={<FormPanelSkeleton rows={3} />}>
          <WrongQuestionsReview items={result.wrongQuestions} questionOrder={questionOrder} />
        </Suspense>
      )}
      {exam.allowComments !== false && (
        <Suspense fallback={<FormPanelSkeleton rows={2} />}>
          <ExamComments
            endpointBase={`/public/${encodeURIComponent(slug)}/comments`}
            profileName={submission.studentName ?? ""}
            mode="student"
          />
        </Suspense>
      )}
    </>
  );
}

function TerminatedView({
  slug,
  exam,
  submission,
  offset,
  onResumed,
}: {
  slug: string;
  exam: PublicExamData;
  submission: PublicSubmission;
  offset: number;
  onResumed: (data: { exam: PublicExamData; submission: PublicSubmission; serverNow: string }) => void;
}) {
  const { t } = usePreferences();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const termination = submission.termination;
  const bannedUntilMs = termination?.bannedUntil ? new Date(termination.bannedUntil).getTime() : 0;

  const computeRemaining = useCallback(
    () => Math.max(0, Math.ceil((bannedUntilMs - (Date.now() + offset)) / 1000)),
    [bannedUntilMs, offset],
  );
  const [banRemaining, setBanRemaining] = useState<number>(() => computeRemaining());

  useEffect(() => {
    setBanRemaining(computeRemaining());
    const timer = window.setInterval(() => setBanRemaining(computeRemaining()), 1000);
    return () => window.clearInterval(timer);
  }, [computeRemaining]);

  useEffect(() => {
    if (banRemaining <= 0) return;
    let active = true;
    const poll = window.setInterval(async () => {
      try {
        const res = await api<{ exam: PublicExamData; submission: PublicSubmission; serverNow: string }>(
          `/public/${encodeURIComponent(slug)}/status`,
        );
        if (!active) return;
        if (res.submission.status !== "terminated") {
          onResumed(res);
        } else if (
          res.submission.termination?.bannedUntil !== submission.termination?.bannedUntil ||
          res.submission.termination?.reason !== submission.termination?.reason
        ) {
          onResumed(res);
        }
      } catch {
        // Abaikan gangguan sementara saat polling status ban.
      }
    }, 10_000);
    return () => {
      active = false;
      window.clearInterval(poll);
    };
  }, [banRemaining, onResumed, slug, submission.termination?.bannedUntil, submission.termination?.reason]);

  async function resumeExam() {
    setBusy(true);
    setError(null);
    try {
      const started = await api<{ exam: PublicExamData; submission: PublicSubmission; serverNow: string }>(
        `/public/${encodeURIComponent(slug)}/start`,
        { body: { resume: true } },
      );
      onResumed(started);
      window.scrollTo(0, 0);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="student-card center terminated-card">
      <div className="empty-icon empty-icon-danger"><Icon name="ban" size={24} /></div>
      <h1>{t("Sesi ulangan diputus oleh guru", "Exam session terminated by teacher")}</h1>
      <p>{exam.title}</p>

      <div className="terminated-reason-box">
        <span>{t("Alasan pemutusan", "Termination reason")}</span>
        <p>{termination?.reason || t("Pelanggaran tata tertib ulangan.", "Violation of exam rules.")}</p>
      </div>

      <div className="terminated-countdown-box">
        {banRemaining > 0 ? (
          <>
            <span>{t("Sisa waktu ban", "Ban time remaining")}</span>
            <strong className="terminated-timer" role="timer">{formatClock(banRemaining)}</strong>
            <small>
              {t(
                `Kamu diblokir sementara selama ${formatBanDuration(termination?.banMinutes ?? 1)}. Halaman ini akan otomatis diperbarui jika guru mencabut ban lebih awal.`,
                `You are temporarily banned for ${formatBanDuration(termination?.banMinutes ?? 1)}. This page updates automatically if the teacher lifts the ban early.`,
              )}
            </small>
          </>
        ) : (
          <>
            <strong>{t("Masa ban telah berakhir.", "The ban period has ended.")}</strong>
            {exam.status === "published" ? (
              <button type="button" className="btn btn-primary btn-lg" onClick={() => void resumeExam()} disabled={busy}>
                <Icon name="refresh" size={16} /> {busy ? t("Melanjutkan...", "Resuming...") : t("Lanjutkan ulangan", "Resume exam")}
              </button>
            ) : (
              <p className="muted">{t("Ulangan ini sudah ditutup oleh guru.", "This exam has been closed by the teacher.")}</p>
            )}
          </>
        )}
      </div>

      {error && (
        <div className="notice notice-danger" role="alert">
          <Icon name="alert" size={16} />
          <span>{error}</span>
        </div>
      )}
    </div>
  );
}
