import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../../components/Icon";
import { ResultsSkeleton, SubmissionModalSkeleton } from "../../components/Skeleton";
import { Avatar, EmptyState, ErrorState, Modal, StatusBadge } from "../../components/ui";
import { api, type ResultsData } from "../../lib/api";
import { downloadCsv, formatBanDuration, formatClock, formatNumber, slugify, timeAgo } from "../../lib/format";
import { copyText, useApi, useTitle } from "../../lib/hooks";
import { usePreferences } from "../../lib/preferences";
import { Link } from "../../lib/router";
import { Topbar, useShell } from "./shell";

const SubmissionModal = lazy(() => import("./SubmissionModal"));
const TerminateSessionModal = lazy(() => import("./TerminateSessionModal"));
const ExamComments = lazy(() => import("../../components/ExamComments"));

type ParticipantFilter = "all" | "done" | "working" | "disconnected";
const PARTICIPANTS_PER_PAGE = 10;

function matchesParticipantFilter(state: ResultsData["submissions"][number]["state"], filter: ParticipantFilter) {
  if (filter === "all") return true;
  if (filter === "disconnected") return state === "disconnected" || state === "terminated";
  return state === filter;
}

function buildPageNumbers(current: number, total: number): (number | "ellipsis")[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const pages: (number | "ellipsis")[] = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  if (start > 2) pages.push("ellipsis");
  for (let p = start; p <= end; p += 1) pages.push(p);
  if (end < total - 1) pages.push("ellipsis");
  pages.push(total);
  return pages;
}

export default function Results({ id }: { id: string }) {
  const { t } = usePreferences();
  const stateLabel = {
    done: t("Selesai", "Done"),
    working: t("Mengerjakan", "In progress"),
    disconnected: t("Terputus", "Disconnected"),
    terminated: t("Sesi diputus", "Session terminated"),
  } as const;
  const labelOf = (s: { state: keyof typeof stateLabel; pending: number }) =>
    s.state === "done" && s.pending > 0 ? t("Perlu dinilai", "Needs grading") : stateLabel[s.state];

  const { data, error, loading, reload } = useApi<ResultsData>(`/exams/${id}/results`, 5000);
  const { notify } = useShell();
  const [query, setQuery] = useState("");
  const [activeTab, setActiveTab] = useState<"results" | "comments">("results");
  const [liveCommentCount, setLiveCommentCount] = useState<number | null>(null);
  const [statusFilter, setStatusFilter] = useState<ParticipantFilter>("all");
  const [page, setPage] = useState(1);
  const [viewId, setViewId] = useState<string | null>(null);
  const [terminateTarget, setTerminateTarget] = useState<ResultsData["submissions"][number] | null>(null);
  const [unbanTarget, setUnbanTarget] = useState<ResultsData["submissions"][number] | null>(null);
  const [unbanning, setUnbanning] = useState(false);
  const [aiGrading, setAiGrading] = useState(false);
  const [aiGradeError, setAiGradeError] = useState("");
  const autoGradedExamRef = useRef<string | null>(null);
  const gradingLockRef = useRef(false);
  const scoresPanelRef = useRef<HTMLElement>(null);
  useTitle(`${data?.exam.title ?? t("Hasil", "Results")} - Ulanganku`, true);

  useEffect(() => {
    setPage(1);
  }, [id, query, statusFilter]);

  const submissionsList = data?.submissions ?? [];
  const filterCounts = useMemo(() => {
    let done = 0;
    let working = 0;
    let disconnected = 0;
    for (const s of submissionsList) {
      if (s.state === "done") done += 1;
      else if (s.state === "working") working += 1;
      else disconnected += 1;
    }
    return { all: submissionsList.length, done, working, disconnected };
  }, [submissionsList]);

  const filtered = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    return submissionsList.filter(
      (s) => matchesParticipantFilter(s.state, statusFilter) && (!keyword || s.studentName.toLowerCase().includes(keyword)),
    );
  }, [submissionsList, statusFilter, query]);

  const runExamAiGrading = useCallback(async () => {
    if (gradingLockRef.current) return;
    gradingLockRef.current = true;
    setAiGrading(true);
    setAiGradeError("");
    try {
      let anyProcessed = false;
      for (let step = 0; step < 100; step += 1) {
        const res = await api<{ processed: number; remainingSubmissions: number }>(`/exams/${id}/grade-ai`, {
          method: "POST",
          body: {},
        });
        if (res.processed > 0) anyProcessed = true;
        if (!res.processed || res.remainingSubmissions <= 0) break;
      }
      if (anyProcessed) reload();
    } catch (err) {
      const msg = (err as Error).message;
      setAiGradeError(msg);
      notify(msg);
    } finally {
      gradingLockRef.current = false;
      setAiGrading(false);
    }
  }, [id, notify, reload]);

  useEffect(() => {
    autoGradedExamRef.current = null;
  }, [id]);

  useEffect(() => {
    if (data && data.summary.pendingReview > 0 && autoGradedExamRef.current !== id) {
      autoGradedExamRef.current = id;
      void runExamAiGrading();
    }
  }, [data, id, runExamAiGrading]);

  if (error && !data) {
    return (
      <>
        <Topbar title={t("Hasil & Analitik", "Results & Analytics")} />
        <div className="page-content"><ErrorState message={error.message} onRetry={reload} /></div>
      </>
    );
  }
  if (loading || !data) {
    return (
      <>
        <Topbar title={t("Hasil & Analitik", "Results & Analytics")} />
        <div className="page-content"><ResultsSkeleton /></div>
      </>
    );
  }

  const { exam, summary, distribution, hardest, submissions } = data;
  const now = new Date(data.serverNow).getTime();
  const live = exam.status === "published";
  const shareUrl = exam.slug ? `${window.location.origin}/${exam.slug}` : "";
  const totalPages = Math.max(1, Math.ceil(filtered.length / PARTICIPANTS_PER_PAGE));
  const currentPage = Math.min(page, totalPages);
  const pageStart = (currentPage - 1) * PARTICIPANTS_PER_PAGE;
  const pageItems = filtered.slice(pageStart, pageStart + PARTICIPANTS_PER_PAGE);
  const pageNumbers = buildPageNumbers(currentPage, totalPages);
  const filterTabs: { key: ParticipantFilter; label: string }[] = [
    { key: "all", label: t("Semua", "All") },
    { key: "done", label: t("Selesai", "Done") },
    { key: "working", label: t("Mengerjakan", "In progress") },
    { key: "disconnected", label: t("Terputus", "Disconnected") },
  ];
  const maxCount = Math.max(1, ...distribution.map((bucket) => bucket.count));
  const percentDone = summary.joined ? Math.round((summary.submitted / summary.joined) * 100) : 0;

  function goToPage(next: number) {
    const clamped = Math.max(1, Math.min(totalPages, next));
    setPage(clamped);
    const panel = scoresPanelRef.current;
    if (panel) {
      const rect = panel.getBoundingClientRect();
      if (rect.top < 72) panel.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  function exportCsv() {
    downloadCsv(`${t("nilai", "scores")}-${slugify(exam.title) || "exam"}.csv`, [
      [t("Nama", "Name"), t("Percobaan", "Attempt"), t("Status", "Status"), t("Soal benar", "Correct"), t("Total soal", "Total questions"), t("Nilai", "Score"), t("Waktu pengerjaan", "Duration")],
      ...submissions.map((s) => [
        s.studentName,
        s.attempt,
        labelOf(s),
        s.correct,
        s.total,
        s.score === null ? "" : String(s.score).replace(".", ","),
        formatClock(s.seconds),
      ]),
    ]);
  }

  async function copyLink() {
    const ok = await copyText(shareUrl);
    notify(ok ? t("Tautan disalin.", "Link copied.") : t("Gagal menyalin tautan.", "Failed to copy link."));
  }

  async function confirmUnban() {
    if (!unbanTarget) return;
    setUnbanning(true);
    try {
      await api(`/exams/${exam.id}/submissions/${unbanTarget.id}/unban`, { method: "POST", body: {} });
      notify(t(`Ban untuk ${unbanTarget.studentName} telah dicabut.`, `Ban lifted for ${unbanTarget.studentName}.`));
      setUnbanTarget(null);
      reload();
    } catch (err) {
      notify((err as Error).message);
    } finally {
      setUnbanning(false);
    }
  }

  return (
    <>
      <Topbar title={t("Hasil & Analitik", "Results & Analytics")}>
        {shareUrl && (
          <button className="btn btn-outline hide-sm" onClick={copyLink}><Icon name="copy" size={15} /> {t("Salin tautan", "Copy link")}</button>
        )}
        <button
          type="button"
          className="btn btn-outline topbar-icon-btn"
          aria-label={t("Export nilai", "Export scores")}
          title={t("Export nilai", "Export scores")}
          onClick={exportCsv}
          disabled={submissions.length === 0}
        >
          <Icon name="download" size={16} /> <span className="hide-sm">{t("Export nilai", "Export scores")}</span>
        </button>
      </Topbar>

      <div className="page-content">
        <section className="results-header">
          <div>
            <div className="crumbs">
              <Link to="/dashboard/hasil">{t("Hasil ulangan", "Exam results")}</Link>
              <Icon name="chevron" size={13} />
              <b>{t("Detail", "Detail")}</b>
            </div>
            <div className="heading-row">
              <h1>{exam.title}</h1>
              <StatusBadge status={exam.status} />
            </div>
            <p>{[exam.className && `${t("Kelas", "Class")} ${exam.className}`, `${exam.questionCount} ${t("soal", "questions")}`, `${exam.durationMin} ${t("menit", "min")}`].filter(Boolean).join(" · ")}</p>
          </div>
          <button className="live-state" onClick={reload} title={t("Perbarui sekarang", "Refresh now")}>
            {live && <i className="live-dot" />}
            <span>
              <strong>{live ? t("Live monitoring", "Live monitoring") : t("Ringkasan hasil", "Results summary")}</strong>
              {t("Diperbarui", "Updated")} {timeAgo(data.serverNow, now).toLowerCase()}
            </span>
            <Icon name="refresh" size={15} />
          </button>
        </section>

        <div className="results-section-tabs" role="tablist" aria-label={t("Bagian hasil ulangan", "Exam results sections")}>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "results"}
            className={`results-section-tab ${activeTab === "results" ? "results-section-tab-on" : ""}`}
            onClick={() => setActiveTab("results")}
          >
            <Icon name="chart" size={15} />
            <span>{t("Hasil & Nilai", "Results & Scores")}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "comments"}
            className={`results-section-tab ${activeTab === "comments" ? "results-section-tab-on" : ""}`}
            onClick={() => setActiveTab("comments")}
          >
            <Icon name="message" size={15} />
            <span>{t("Komentar", "Comments")}</span>
            <span className="results-tab-badge">{liveCommentCount ?? summary.commentCount ?? 0}</span>
          </button>
        </div>

        {activeTab === "comments" ? (
          <div className="results-comments-wrap">
            <Suspense fallback={<div className="panel"><p className="muted">{t("Memuat komentar...", "Loading comments...")}</p></div>}>
              <ExamComments
                endpointBase={`/exams/${encodeURIComponent(exam.id)}/comments`}
                profileName={t("Guru", "Teacher")}
                mode="teacher"
                onCountChange={setLiveCommentCount}
              />
            </Suspense>
          </div>
        ) : (
        <>
        {summary.pendingReview > 0 && (
          <div className="notice notice-warn" role="status">
            <Icon name={aiGrading ? "sparkle" : "edit"} size={16} />
            <span style={{ flex: 1 }}>
              {aiGrading
                ? t(`Model gemini-3.5-flash-lite sedang menilai ${summary.pendingReview} pengerjaan dengan jawaban singkat/uraian...`, `Model gemini-3.5-flash-lite is grading ${summary.pendingReview} submission(s) with short/essay answers...`)
                : aiGradeError
                  ? t(`${summary.pendingReview} jawaban singkat/uraian masih menunggu penilaian AI (${aiGradeError}).`, `${summary.pendingReview} short/essay answers are still awaiting AI grading (${aiGradeError}).`)
                  : t(`${summary.pendingReview} jawaban singkat/uraian masih menunggu penilaian AI (gemini-3.5-flash-lite). Buka Periksa untuk melihat status atau mengoreksi nilai secara opsional.`, `${summary.pendingReview} short/essay answers are awaiting AI grading (gemini-3.5-flash-lite). Open Review to inspect or optionally adjust scores.`)}
            </span>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => void runExamAiGrading()} disabled={aiGrading}>
              <Icon name="sparkle" size={14} /> {aiGrading ? t("Menilai...", "Grading...") : t("Nilai otomatis AI", "Auto-grade with AI")}
            </button>
          </div>
        )}

        <section className="results-metrics">
          <article>
            <span>{t("Peserta bergabung", "Joined")}</span>
            <strong>{summary.joined}</strong>
          </article>
          <article>
            <span>{t("Sudah submit", "Submitted")}</span>
            <strong>{summary.submitted}</strong>
            <p className="muted">{percentDone}% {t("selesai", "completed")}</p>
          </article>
          <article>
            <span>{t("Rata-rata nilai", "Average score")}</span>
            <strong>{formatNumber(summary.avgScore)}</strong>
          </article>
          <article>
            <span>{t("Nilai tertinggi", "Highest score")}</span>
            <strong>{formatNumber(summary.topScore)}</strong>
            <p className="muted">{summary.topStudent ?? t("Belum ada", "None yet")}</p>
          </article>
        </section>

        <div className="results-layout">
          <section className="panel" ref={scoresPanelRef}>
            <div className="list-toolbar">
              <div>
                <h2>{t("Nilai peserta", "Student scores")}</h2>
                <span className="muted">{exam.allowRetake ? t("Setiap percobaan tampil terpisah. Statistik memakai nilai tertinggi tiap murid.", "Each attempt is shown separately. Stats use each student's highest score.") : t("Data diperbarui otomatis tiap beberapa detik", "Data refreshes automatically every few seconds")}</span>
              </div>
              <label className="search-field">
                <Icon name="search" size={16} />
                <input placeholder={t("Cari nama murid...", "Search student name...")} value={query} onChange={(e) => setQuery(e.target.value)} aria-label={t("Cari nama murid", "Search student name")} />
              </label>
            </div>

            {submissions.length > 0 && (
              <div className="results-filter-bar">
                <div className="tabs" role="tablist" aria-label={t("Filter status peserta", "Filter participant status")}>
                  {filterTabs.map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      role="tab"
                      aria-selected={statusFilter === tab.key}
                      className={statusFilter === tab.key ? "tab tab-on" : "tab"}
                      onClick={() => setStatusFilter(tab.key)}
                    >
                      {tab.label} <span>{filterCounts[tab.key]}</span>
                    </button>
                  ))}
                </div>
                <span className="results-filter-summary">
                  {filtered.length === 0
                    ? t("0 peserta", "0 participants")
                    : t(
                        `Menampilkan ${pageStart + 1}–${Math.min(pageStart + PARTICIPANTS_PER_PAGE, filtered.length)} dari ${filtered.length} peserta`,
                        `Showing ${pageStart + 1}–${Math.min(pageStart + PARTICIPANTS_PER_PAGE, filtered.length)} of ${filtered.length} participants`,
                      )}
                </span>
              </div>
            )}

            {submissions.length === 0 ? (
              <EmptyState
                icon="users"
                title={t("Belum ada peserta", "No participants yet")}
                text={live ? t("Bagikan tautan ulangan ke murid. Peserta akan muncul di sini begitu mereka mulai.", "Share the exam link with students. Participants will appear here as soon as they start.") : t("Belum ada murid yang mengerjakan ulangan ini.", "No students have taken this exam yet.")}
                action={shareUrl && live ? <button className="btn btn-primary" onClick={copyLink}><Icon name="copy" size={15} /> {t("Salin tautan", "Copy link")}</button> : undefined}
              />
            ) : filtered.length === 0 ? (
              <EmptyState
                icon="search"
                title={query.trim() ? t("Murid tidak ditemukan", "Student not found") : t("Tidak ada peserta pada filter ini", "No participants in this filter")}
                text={query.trim() || statusFilter !== "all" ? t("Coba ubah kata kunci pencarian atau pilih filter status lain.", "Try changing your search keyword or selecting another status filter.") : t("Coba kata kunci lain.", "Try another keyword.")}
                action={
                  statusFilter !== "all" || query.trim() ? (
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => {
                        setStatusFilter("all");
                        setQuery("");
                      }}
                    >
                      {t("Tampilkan semua peserta", "Show all participants")}
                    </button>
                  ) : undefined
                }
              />
            ) : (
              <>
                <div className="participant-list">
                  {pageItems.map((s) => {
                  const bannedUntilMs = s.bannedUntil ? new Date(s.bannedUntil).getTime() : 0;
                  const banSecondsLeft = Math.max(0, Math.ceil((bannedUntilMs - now) / 1000));
                  const isTerminated = s.state === "terminated";
                  const banActive = isTerminated && banSecondsLeft > 0;
                  return (
                    <article className={`participant-card ${isTerminated ? "participant-card-terminated" : ""}`} key={s.id}>
                      <div className="participant-card-top">
                        <div className="participant-card-info">
                          <Avatar name={s.studentName} size={36} />
                          <div>
                            <div className="participant-card-name">
                              <b>{s.studentName}</b>
                              {s.attempt > 1 && <small>{t("Percobaan", "Attempt")} {s.attempt}</small>}
                            </div>
                            <p className="participant-card-meta">
                              {s.correct}/{s.total} {t("benar", "correct")} · {formatClock(s.seconds)} · {s.lastActivity ? timeAgo(s.lastActivity, now) : "–"}
                            </p>
                          </div>
                        </div>
                        <div className="score-value">
                          <b>{formatNumber(s.score)}</b>
                          {s.state !== "done" && <small>{t("Sementara", "Provisional")}</small>}
                        </div>
                      </div>

                      {isTerminated && (
                        <div className="participant-ban-note">
                          <Icon name="ban" size={14} />
                          <div>
                            <strong>
                              {banActive
                                ? t(`Ban ${formatBanDuration(s.banMinutes ?? 0)} · sisa ${formatClock(banSecondsLeft)}`, `Banned ${formatBanDuration(s.banMinutes ?? 0)} · ${formatClock(banSecondsLeft)} left`)
                                : t(`Masa ban ${formatBanDuration(s.banMinutes ?? 0)} berakhir`, `Ban of ${formatBanDuration(s.banMinutes ?? 0)} expired`)}
                            </strong>
                            {s.terminationReason && <p>{t("Alasan:", "Reason:")} {s.terminationReason}</p>}
                          </div>
                        </div>
                      )}

                      <div className="participant-card-foot">
                        <em className={`badge ${s.state === "done" && s.pending > 0 ? "badge-warn" : `badge-${s.state}`}`}>{labelOf(s)}</em>
                        <div className="participant-actions">
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            onClick={() => setViewId(s.id)}
                            aria-label={`${t("Periksa jawaban", "Review answers")} ${s.studentName}`}
                          >
                            <Icon name="eye" size={14} /> <span>{t("Periksa", "Review")}</span>
                          </button>
                          {banActive ? (
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              onClick={() => setUnbanTarget(s)}
                              aria-label={`${t("Cabut ban", "Lift ban")} ${s.studentName}`}
                            >
                              <Icon name="rotate-ccw" size={14} /> <span>{t("Cabut ban", "Lift ban")}</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="btn btn-danger-outline btn-sm"
                              disabled={s.state === "done"}
                              title={s.state === "done" ? t("Sesi murid sudah selesai", "Student session has already finished") : t("Putuskan sesi murid ini", "Terminate this student's session")}
                              onClick={() => setTerminateTarget(s)}
                              aria-label={`${t("Putuskan sesi", "Terminate session")} ${s.studentName}`}
                            >
                              <Icon name="ban" size={14} /> <span>{t("Putuskan sesi", "Terminate session")}</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
                </div>

                {totalPages > 1 && (
                  <nav className="pagination" aria-label={t("Navigasi halaman nilai peserta", "Student scores pagination")}>
                    <span className="pagination-info">
                      {t(`Halaman ${currentPage} dari ${totalPages}`, `Page ${currentPage} of ${totalPages}`)}
                    </span>
                    <div className="pagination-controls">
                      <button
                        type="button"
                        className="pagination-btn"
                        disabled={currentPage <= 1}
                        onClick={() => goToPage(currentPage - 1)}
                        aria-label={t("Halaman sebelumnya", "Previous page")}
                      >
                        <span className="pagination-prev-icon" aria-hidden="true"><Icon name="chevron" size={14} /></span>
                        <span className="hide-xs">{t("Sebelumnya", "Prev")}</span>
                      </button>
                      {pageNumbers.map((item, idx) =>
                        item === "ellipsis" ? (
                          <span className="pagination-ellipsis" key={`e-${idx}`} aria-hidden="true">…</span>
                        ) : (
                          <button
                            key={item}
                            type="button"
                            className={item === currentPage ? "pagination-btn pagination-btn-on" : "pagination-btn"}
                            aria-current={item === currentPage ? "page" : undefined}
                            onClick={() => goToPage(item)}
                          >
                            {item}
                          </button>
                        ),
                      )}
                      <button
                        type="button"
                        className="pagination-btn"
                        disabled={currentPage >= totalPages}
                        onClick={() => goToPage(currentPage + 1)}
                        aria-label={t("Halaman berikutnya", "Next page")}
                      >
                        <span className="hide-xs">{t("Berikutnya", "Next")}</span>
                        <Icon name="chevron" size={14} />
                      </button>
                    </div>
                  </nav>
                )}
              </>
            )}
          </section>

          <aside className="results-side">
            <section className="panel">
              <div className="panel-heading"><h2>{t("Distribusi nilai", "Score distribution")}</h2><span className="muted">{summary.submitted} {t("submit", "submitted")}</span></div>
              {distribution.map((bucket) => (
                <div className="distribution-row" key={bucket.label}>
                  <span>{bucket.label}</span>
                  <div><i style={{ width: `${(bucket.count / maxCount) * 100}%` }} /></div>
                  <b>{bucket.count}</b>
                </div>
              ))}
            </section>

            {hardest && hardest.correctRate !== null && hardest.correctRate < 100 && (
              <section className="panel insight-card">
                <div className="insight-icon"><Icon name="sparkle" size={17} /></div>
                <div>
                  <strong>{t("Insight ulangan", "Exam insight")}</strong>
                  <p>
                    {t(
                      `Soal nomor ${hardest.number} paling banyak dijawab salah. Hanya ${hardest.correctRate}% murid menjawab dengan benar.`,
                      `Question #${hardest.number} was missed most often. Only ${hardest.correctRate}% of students answered it correctly.`,
                    )}
                  </p>
                  <Link to={`/dashboard/ulangan/${exam.id}`} className="text-link">{t("Lihat soal", "View question")} <Icon name="arrow" size={13} /></Link>
                </div>
              </section>
            )}
          </aside>
        </div>
        </>
        )}
      </div>

      {viewId && (
        <Suspense
          fallback={
            <Modal wide icon="file" title={t("Jawaban murid", "Student answers")} onClose={() => setViewId(null)}>
              <SubmissionModalSkeleton />
            </Modal>
          }
        >
          <SubmissionModal examId={exam.id} submissionId={viewId} onClose={() => setViewId(null)} onSaved={reload} />
        </Suspense>
      )}

      {terminateTarget && (
        <Suspense
          fallback={
            <Modal icon="ban" danger title={t("Putuskan sesi murid", "Terminate student session")} onClose={() => setTerminateTarget(null)}>
              <SubmissionModalSkeleton />
            </Modal>
          }
        >
          <TerminateSessionModal
            examId={exam.id}
            student={terminateTarget}
            onClose={() => setTerminateTarget(null)}
            onTerminated={(studentName, banMinutes) => {
              notify(
                t(
                  `Sesi ${studentName} diputus dan diban selama ${formatBanDuration(banMinutes)}.`,
                  `${studentName}'s session was terminated and banned for ${formatBanDuration(banMinutes)}.`,
                ),
              );
              setTerminateTarget(null);
              reload();
            }}
          />
        </Suspense>
      )}

      {unbanTarget && (
        <Modal
          icon="alert"
          title={t("Cabut ban murid?", "Lift student ban?")}
          description={t("Murid akan dapat melanjutkan ulangan kembali.", "The student will be allowed to resume the exam.")}
          onClose={() => !unbanning && setUnbanTarget(null)}
          footer={
            <>
              <button type="button" className="btn btn-outline" onClick={() => setUnbanTarget(null)} disabled={unbanning}>
                {t("Batal", "Cancel")}
              </button>
              <button type="button" className="btn btn-primary" onClick={() => void confirmUnban()} disabled={unbanning}>
                {unbanning ? t("Memproses...", "Processing...") : t("Ya, cabut ban", "Yes, lift ban")}
              </button>
            </>
          }
        >
          <p className="modal-text">
            {t(
              `Apakah kamu yakin ingin mencabut ban untuk ${unbanTarget.studentName} sekarang?`,
              `Are you sure you want to lift the ban for ${unbanTarget.studentName} now?`,
            )}
          </p>
        </Modal>
      )}
    </>
  );
}
