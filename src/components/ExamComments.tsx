import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, type ExamComment } from "../lib/api";
import { COMMENT_MAX, validateCommentContent } from "../lib/comment-filter";
import { usePreferences } from "../lib/preferences";
import { Icon } from "./Icon";

type SortMode = "newest" | "popular";

const AVATAR_TONES = [
  { bg: "#dbeafe", fg: "#1e40af", darkBg: "rgba(59, 130, 246, 0.24)", darkFg: "#93c5fd" },
  { bg: "#dcfce7", fg: "#166534", darkBg: "rgba(34, 197, 94, 0.22)", darkFg: "#86efac" },
  { bg: "#fef3c7", fg: "#92400e", darkBg: "rgba(245, 158, 11, 0.24)", darkFg: "#fcd34d" },
  { bg: "#f3e8ff", fg: "#6b21a8", darkBg: "rgba(168, 85, 247, 0.24)", darkFg: "#d8b4fe" },
  { bg: "#ffe4e6", fg: "#9f1239", darkBg: "rgba(244, 63, 94, 0.24)", darkFg: "#fda4af" },
  { bg: "#ccfbf1", fg: "#115e59", darkBg: "rgba(20, 184, 166, 0.24)", darkFg: "#5eead4" },
  { bg: "#ffedd5", fg: "#9a3412", darkBg: "rgba(249, 115, 22, 0.24)", darkFg: "#fdba74" },
  { bg: "#e0e7ff", fg: "#3730a3", darkBg: "rgba(99, 102, 241, 0.24)", darkFg: "#a5b4fc" },
  { bg: "#fae8ff", fg: "#86198f", darkBg: "rgba(217, 70, 239, 0.24)", darkFg: "#f0abfc" },
  { bg: "#ecfccb", fg: "#3f6212", darkBg: "rgba(132, 204, 22, 0.22)", darkFg: "#bef264" },
  { bg: "#cffafe", fg: "#155e75", darkBg: "rgba(6, 182, 212, 0.24)", darkFg: "#67e8f9" },
  { bg: "#fce7f3", fg: "#9d174d", darkBg: "rgba(236, 72, 153, 0.24)", darkFg: "#f9a8d4" },
  { bg: "#fee2e2", fg: "#991b1b", darkBg: "rgba(239, 68, 68, 0.24)", darkFg: "#fca5a5" },
  { bg: "#e0f2fe", fg: "#075985", darkBg: "rgba(14, 165, 233, 0.24)", darkFg: "#7dd3fc" },
  { bg: "#ede9fe", fg: "#5b21b6", darkBg: "rgba(139, 92, 246, 0.24)", darkFg: "#c4b5fd" },
  { bg: "#d1fae5", fg: "#065f46", darkBg: "rgba(16, 185, 129, 0.24)", darkFg: "#6ee7b7" },
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function getAvatarToneIndex(name: string): number {
  const key = name.trim().toLowerCase();
  let h = 2166136261;
  for (let i = 0; i < key.length; i += 1) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % AVATAR_TONES.length;
}

function formatRelativeTime(iso: string, lang: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(ms)) return "";
  const sec = Math.max(0, Math.floor(ms / 1000));
  if (sec < 60) return lang === "en" ? "Just now" : "Baru saja";
  const min = Math.floor(sec / 60);
  if (min < 60) return lang === "en" ? `${min}m ago` : `${min} mnt lalu`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return lang === "en" ? `${hr}h ago` : `${hr} jam lalu`;
  const day = Math.floor(hr / 24);
  if (day < 7) return lang === "en" ? `${day}d ago` : `${day} hari lalu`;
  return new Date(iso).toLocaleDateString(lang === "en" ? "en-US" : "id-ID", {
    day: "numeric",
    month: "short",
    year: day > 300 ? "numeric" : undefined,
  });
}

function Avatar({ name, isTeacher = false, small = false }: { name: string; isTeacher?: boolean; small?: boolean }) {
  const tone = AVATAR_TONES[getAvatarToneIndex(name)];
  return (
    <span
      className={`comment-avatar ${isTeacher ? "comment-avatar-teacher" : ""} ${small ? "comment-avatar-sm" : ""}`}
      style={
        isTeacher
          ? undefined
          : ({
              "--av-bg": tone.bg,
              "--av-fg": tone.fg,
              "--av-bg-dark": tone.darkBg,
              "--av-fg-dark": tone.darkFg,
            } as React.CSSProperties)
      }
      aria-hidden="true"
    >
      {getInitials(name)}
    </span>
  );
}

function CommentText({ content }: { content: string }) {
  // Sorot mention di awal balasan (mis. "@Budi Santoso ...") seperti komentar media sosial.
  const match = /^(@[A-Za-zÀ-ÖØ-öø-ÿ0-9.'\u2019-]+(?: [A-Za-zÀ-ÖØ-öø-ÿ0-9.'\u2019-]+){0,2})(\s+[\s\S]*)$/.exec(content);
  if (!match) return <p className="comment-body">{content}</p>;
  return (
    <p className="comment-body">
      <span className="comment-mention">{match[1]}</span>
      {match[2]}
    </p>
  );
}

function updateCommentInTree(
  list: ExamComment[],
  commentId: string,
  updater: (item: ExamComment) => ExamComment,
): ExamComment[] {
  return list.map((item) => {
    if (item.id === commentId) return updater(item);
    if (item.replies.length > 0) {
      return {
        ...item,
        replies: item.replies.map((reply) => (reply.id === commentId ? updater(reply) : reply)),
      };
    }
    return item;
  });
}

function removeCommentFromTree(list: ExamComment[], commentId: string): { next: ExamComment[]; removedCount: number } {
  let removedCount = 0;
  const next: ExamComment[] = [];
  for (const item of list) {
    if (item.id === commentId) {
      removedCount += 1 + item.replies.length;
      continue;
    }
    if (item.replies.length > 0) {
      const filtered = item.replies.filter((r) => r.id !== commentId);
      if (filtered.length !== item.replies.length) {
        removedCount += item.replies.length - filtered.length;
        next.push({ ...item, replies: filtered });
        continue;
      }
    }
    next.push(item);
  }
  return { next, removedCount };
}

export default function ExamComments({
  endpointBase,
  profileName,
  mode = "student",
  onCountChange,
}: {
  endpointBase: string;
  profileName: string;
  mode?: "student" | "teacher";
  onCountChange?: (total: number) => void;
}) {
  const { prefs, t } = usePreferences();
  const [comments, setComments] = useState<ExamComment[]>([]);
  const [total, setTotal] = useState(0);
  const [resolvedName, setResolvedName] = useState(profileName);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sort, setSort] = useState<SortMode>("newest");
  const listRef = useRef<HTMLDivElement | null>(null);

  // Komentar baru (tingkat atas).
  const [draft, setDraft] = useState("");
  const [postError, setPostError] = useState<string | null>(null);
  const [posting, setPosting] = useState(false);

  // Balasan (1 thread aktif pada satu waktu).
  const [replyingTo, setReplyingTo] = useState<{ rootId: string; targetName: string } | null>(null);
  const [replyDraft, setReplyDraft] = useState("");
  const [replyError, setReplyError] = useState<string | null>(null);
  const [replyPosting, setReplyPosting] = useState(false);
  const replyInputRef = useRef<HTMLTextAreaElement | null>(null);

  // State UI lain: thread balasan terbuka, like sedang diproses, konfirmasi hapus.
  const [expandedThreads, setExpandedThreads] = useState<Record<string, boolean>>({});
  const [likingIds, setLikingIds] = useState<Record<string, boolean>>({});
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    if (profileName) setResolvedName(profileName);
  }, [profileName]);

  useEffect(() => {
    onCountChange?.(total);
  }, [total, onCountChange]);

  const fetchComments = useCallback(
    async (silent = false) => {
      if (silent) setRefreshing(true);
      else setLoading(true);
      setLoadError(null);
      try {
        const res = await api<{ comments: ExamComment[]; total: number; currentUser?: { name: string } }>(endpointBase);
        setComments(res.comments ?? []);
        setTotal(Number(res.total ?? 0));
        if (res.currentUser?.name) setResolvedName(res.currentUser.name);
      } catch (err) {
        setLoadError((err as Error).message);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [endpointBase],
  );

  useEffect(() => {
    void fetchComments(false);
  }, [fetchComments]);

  const sortedComments = useMemo(() => {
    if (sort === "newest") return comments;
    return [...comments].sort((a, b) => {
      const scoreA = a.likesCount + a.replies.length * 0.5;
      const scoreB = b.likesCount + b.replies.length * 0.5;
      if (scoreB !== scoreA) return scoreB - scoreA;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }, [comments, sort]);

  async function submitTopComment() {
    const check = validateCommentContent(draft);
    if (!check.ok) {
      setPostError(check.error);
      return;
    }
    setPosting(true);
    setPostError(null);
    try {
      const res = await api<{ comment: ExamComment }>(endpointBase, {
        body: { content: check.value },
      });
      setComments((prev) => [res.comment, ...prev]);
      setTotal((n) => n + 1);
      setDraft("");
      window.requestAnimationFrame(() => {
        listRef.current?.scrollTo({ top: 0, behavior: "smooth" });
      });
    } catch (err) {
      setPostError((err as Error).message);
    } finally {
      setPosting(false);
    }
  }

  function openReply(rootId: string, targetName: string, prefillMention: boolean) {
    setReplyingTo({ rootId, targetName });
    setReplyError(null);
    setExpandedThreads((prev) => ({ ...prev, [rootId]: true }));
    setReplyDraft(prefillMention ? `@${targetName} ` : "");
    window.setTimeout(() => {
      const el = replyInputRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      }
    }, 20);
  }

  async function submitReply() {
    if (!replyingTo) return;
    const check = validateCommentContent(replyDraft);
    if (!check.ok) {
      setReplyError(check.error);
      return;
    }
    setReplyPosting(true);
    setReplyError(null);
    try {
      const res = await api<{ comment: ExamComment }>(endpointBase, {
        body: { content: check.value, parentId: replyingTo.rootId },
      });
      setComments((prev) =>
        prev.map((item) =>
          item.id === replyingTo.rootId
            ? { ...item, replies: [...item.replies, res.comment] }
            : item,
        ),
      );
      setTotal((n) => n + 1);
      setExpandedThreads((prev) => ({ ...prev, [replyingTo.rootId]: true }));
      setReplyDraft("");
      setReplyingTo(null);
    } catch (err) {
      setReplyError((err as Error).message);
    } finally {
      setReplyPosting(false);
    }
  }

  async function toggleLike(item: ExamComment) {
    if (likingIds[item.id]) return;
    const prevLiked = item.likedByMe;
    const prevCount = item.likesCount;

    setLikingIds((prev) => ({ ...prev, [item.id]: true }));
    setComments((prev) =>
      updateCommentInTree(prev, item.id, (c) => ({
        ...c,
        likedByMe: !prevLiked,
        likesCount: Math.max(0, prevCount + (prevLiked ? -1 : 1)),
      })),
    );

    try {
      const res = await api<{ liked: boolean; likesCount: number }>(
        `${endpointBase}/${encodeURIComponent(item.id)}/like`,
        { body: {} },
      );
      setComments((prev) =>
        updateCommentInTree(prev, item.id, (c) => ({
          ...c,
          likedByMe: res.liked,
          likesCount: res.likesCount,
        })),
      );
    } catch {
      // Kembalikan state bila gagal.
      setComments((prev) =>
        updateCommentInTree(prev, item.id, (c) => ({
          ...c,
          likedByMe: prevLiked,
          likesCount: prevCount,
        })),
      );
    } finally {
      setLikingIds((prev) => {
        const next = { ...prev };
        delete next[item.id];
        return next;
      });
    }
  }

  async function removeComment(commentId: string) {
    setDeletingId(commentId);
    try {
      await api(`${endpointBase}/${encodeURIComponent(commentId)}`, { method: "DELETE" });
      setComments((prev) => {
        const { next, removedCount } = removeCommentFromTree(prev, commentId);
        setTotal((n) => Math.max(0, n - removedCount));
        return next;
      });
      setConfirmDeleteId(null);
    } catch (err) {
      setLoadError((err as Error).message);
    } finally {
      setDeletingId(null);
    }
  }

  const displayName = resolvedName || (mode === "teacher" ? t("Guru", "Teacher") : t("Peserta", "Student"));

  return (
    <section className="exam-comments-card" aria-label={t("Komentar ulangan", "Exam comments")}>
      <div className="comments-head">
        <div className="comments-title-group">
          <Icon name="message" size={18} />
          <h2>{t("Komentar", "Comments")}</h2>
          <span className="comments-count-pill">{total}</span>
        </div>
        <div className="comments-controls">
          <div className="comments-sort" role="tablist" aria-label={t("Urutkan komentar", "Sort comments")}>
            <button
              type="button"
              role="tab"
              aria-selected={sort === "newest"}
              className={`comments-sort-btn ${sort === "newest" ? "comments-sort-btn-on" : ""}`}
              onClick={() => setSort("newest")}
            >
              {t("Terbaru", "Newest")}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={sort === "popular"}
              className={`comments-sort-btn ${sort === "popular" ? "comments-sort-btn-on" : ""}`}
              onClick={() => setSort("popular")}
            >
              {t("Terpopuler", "Top")}
            </button>
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label={t("Muat ulang komentar", "Refresh comments")}
            title={t("Muat ulang komentar", "Refresh comments")}
            disabled={refreshing || loading}
            onClick={() => void fetchComments(true)}
          >
            <Icon name="refresh" size={16} />
          </button>
        </div>
      </div>

      {loadError && (
        <div className="notice notice-danger" role="alert">
          <Icon name="alert" size={16} />
          <span>{loadError}</span>
        </div>
      )}

      {/* Daftar komentar (dibatasi tinggi ~10 baris, selebihnya bisa di-scroll) */}
      {loading ? (
        <div className="comments-loading">
          <p className="muted">{t("Memuat komentar...", "Loading comments...")}</p>
        </div>
      ) : sortedComments.length === 0 ? (
        <div className="comments-empty">
          <Icon name="message" size={22} />
          <p>{t("Belum ada komentar. Jadilah yang pertama berkomentar!", "No comments yet. Be the first to comment!")}</p>
        </div>
      ) : (
        <div className="comments-list" ref={listRef}>
          {sortedComments.map((comment) => {
            const hasReplies = comment.replies.length > 0;
            const isExpanded = Boolean(expandedThreads[comment.id]) || comment.replies.length <= 2;
            const visibleReplies = isExpanded ? comment.replies : comment.replies.slice(-1);
            const hiddenRepliesCount = comment.replies.length - visibleReplies.length;
            const isReplyingHere = replyingTo?.rootId === comment.id;

            return (
              <article className="comment-thread" key={comment.id}>
                <div className="comment-item">
                  <Avatar name={comment.authorName} isTeacher={comment.isTeacher} />
                  <div className="comment-main">
                    <div className="comment-meta">
                      <strong className="comment-author">{comment.authorName}</strong>
                      {comment.isTeacher && <span className="comment-badge comment-badge-teacher">{t("Guru", "Teacher")}</span>}
                      {comment.isOwn && !comment.isTeacher && <span className="comment-badge">{t("Kamu", "You")}</span>}
                      <span className="comment-time" title={new Date(comment.createdAt).toLocaleString()}>
                        {formatRelativeTime(comment.createdAt, prefs.language)}
                      </span>
                    </div>

                    <CommentText content={comment.content} />

                    <div className="comment-actions">
                      <button
                        type="button"
                        className={`comment-action-btn ${comment.likedByMe ? "comment-action-liked" : ""}`}
                        aria-pressed={comment.likedByMe}
                        aria-label={comment.likedByMe ? t("Batal suka", "Unlike") : t("Suka", "Like")}
                        disabled={Boolean(likingIds[comment.id])}
                        onClick={() => void toggleLike(comment)}
                      >
                        <Icon name={comment.likedByMe ? "heart-filled" : "heart"} size={14} />
                        <span>{comment.likesCount > 0 ? comment.likesCount : t("Suka", "Like")}</span>
                      </button>

                      <button
                        type="button"
                        className="comment-action-btn"
                        onClick={() => openReply(comment.id, comment.authorName, false)}
                      >
                        <Icon name="message" size={14} />
                        <span>{t("Balas", "Reply")}</span>
                      </button>

                      {comment.canDelete && (
                        confirmDeleteId === comment.id ? (
                          <span className="comment-delete-confirm">
                            <span>{t("Hapus?", "Delete?")}</span>
                            <button
                              type="button"
                              className="comment-action-btn comment-action-danger"
                              disabled={deletingId === comment.id}
                              onClick={() => void removeComment(comment.id)}
                            >
                              {deletingId === comment.id ? "..." : t("Ya", "Yes")}
                            </button>
                            <button
                              type="button"
                              className="comment-action-btn"
                              disabled={deletingId === comment.id}
                              onClick={() => setConfirmDeleteId(null)}
                            >
                              {t("Batal", "Cancel")}
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            className="comment-action-btn comment-action-muted"
                            aria-label={t("Hapus komentar", "Delete comment")}
                            onClick={() => setConfirmDeleteId(comment.id)}
                          >
                            <Icon name="trash" size={13} />
                            <span>{t("Hapus", "Delete")}</span>
                          </button>
                        )
                      )}
                    </div>
                  </div>
                </div>

                {/* Daftar balasan */}
                {(hasReplies || isReplyingHere) && (
                  <div className="comment-replies">
                    {hiddenRepliesCount > 0 && (
                      <button
                        type="button"
                        className="comment-expand-btn"
                        onClick={() => setExpandedThreads((prev) => ({ ...prev, [comment.id]: true }))}
                      >
                        {t(
                          `Lihat ${hiddenRepliesCount} balasan lainnya`,
                          `View ${hiddenRepliesCount} more ${hiddenRepliesCount === 1 ? "reply" : "replies"}`,
                        )}
                      </button>
                    )}

                    {visibleReplies.map((reply) => (
                      <div className="comment-item comment-reply-item" key={reply.id}>
                        <Avatar name={reply.authorName} isTeacher={reply.isTeacher} small />
                        <div className="comment-main">
                          <div className="comment-meta">
                            <strong className="comment-author">{reply.authorName}</strong>
                            {reply.isTeacher && <span className="comment-badge comment-badge-teacher">{t("Guru", "Teacher")}</span>}
                            {reply.isOwn && !reply.isTeacher && <span className="comment-badge">{t("Kamu", "You")}</span>}
                            <span className="comment-time" title={new Date(reply.createdAt).toLocaleString()}>
                              {formatRelativeTime(reply.createdAt, prefs.language)}
                            </span>
                          </div>

                          <CommentText content={reply.content} />

                          <div className="comment-actions">
                            <button
                              type="button"
                              className={`comment-action-btn ${reply.likedByMe ? "comment-action-liked" : ""}`}
                              aria-pressed={reply.likedByMe}
                              aria-label={reply.likedByMe ? t("Batal suka", "Unlike") : t("Suka", "Like")}
                              disabled={Boolean(likingIds[reply.id])}
                              onClick={() => void toggleLike(reply)}
                            >
                              <Icon name={reply.likedByMe ? "heart-filled" : "heart"} size={14} />
                              <span>{reply.likesCount > 0 ? reply.likesCount : t("Suka", "Like")}</span>
                            </button>

                            <button
                              type="button"
                              className="comment-action-btn"
                              onClick={() => openReply(comment.id, reply.authorName, true)}
                            >
                              <Icon name="message" size={14} />
                              <span>{t("Balas", "Reply")}</span>
                            </button>

                            {reply.canDelete && (
                              confirmDeleteId === reply.id ? (
                                <span className="comment-delete-confirm">
                                  <span>{t("Hapus?", "Delete?")}</span>
                                  <button
                                    type="button"
                                    className="comment-action-btn comment-action-danger"
                                    disabled={deletingId === reply.id}
                                    onClick={() => void removeComment(reply.id)}
                                  >
                                    {deletingId === reply.id ? "..." : t("Ya", "Yes")}
                                  </button>
                                  <button
                                    type="button"
                                    className="comment-action-btn"
                                    disabled={deletingId === reply.id}
                                    onClick={() => setConfirmDeleteId(null)}
                                  >
                                    {t("Batal", "Cancel")}
                                  </button>
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  className="comment-action-btn comment-action-muted"
                                  aria-label={t("Hapus balasan", "Delete reply")}
                                  onClick={() => setConfirmDeleteId(reply.id)}
                                >
                                  <Icon name="trash" size={13} />
                                  <span>{t("Hapus", "Delete")}</span>
                                </button>
                              )
                            )}
                          </div>
                        </div>
                      </div>
                    ))}

                    {isReplyingHere && (
                      <div className="comment-reply-composer">
                        <Avatar name={displayName} isTeacher={mode === "teacher"} small />
                        <div className="comment-composer-body">
                          <textarea
                            ref={replyInputRef}
                            className="plain-input comment-textarea comment-textarea-sm"
                            rows={2}
                            maxLength={COMMENT_MAX}
                            placeholder={t(`Balas ${replyingTo.targetName}...`, `Reply to ${replyingTo.targetName}...`)}
                            value={replyDraft}
                            disabled={replyPosting}
                            onChange={(event) => {
                              setReplyDraft(event.target.value);
                              if (replyError) setReplyError(null);
                            }}
                            onKeyDown={(event) => {
                              if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && replyDraft.trim() && !replyPosting) {
                                event.preventDefault();
                                void submitReply();
                              }
                              if (event.key === "Escape" && !replyPosting) {
                                setReplyingTo(null);
                                setReplyError(null);
                              }
                            }}
                          />
                          {replyError && (
                            <div className="comment-inline-error" role="alert">
                              <Icon name="alert" size={14} />
                              <span>{replyError}</span>
                            </div>
                          )}
                          <div className="comment-reply-foot">
                            <span className="comment-char-hint">{replyDraft.length} / {COMMENT_MAX}</span>
                            <div className="comment-reply-btns">
                              <button
                                type="button"
                                className="btn btn-outline btn-sm"
                                disabled={replyPosting}
                                onClick={() => {
                                  setReplyingTo(null);
                                  setReplyError(null);
                                }}
                              >
                                {t("Batal", "Cancel")}
                              </button>
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                disabled={replyPosting || replyDraft.trim().length === 0}
                                onClick={() => void submitReply()}
                              >
                                <Icon name="send" size={13} />
                                {replyPosting ? t("Mengirim...", "Sending...") : t("Balas", "Reply")}
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Composer di bawah seperti kolom komentar media sosial */}
      <div className="comment-composer comment-composer-bottom">
        <Avatar name={displayName} isTeacher={mode === "teacher"} />
        <div className="comment-composer-body">
          <div className="comment-composer-profile">
            <strong>{displayName}</strong>
            {mode === "teacher" && <span className="comment-badge comment-badge-teacher">{t("Guru", "Teacher")}</span>}
          </div>
          <textarea
            className="plain-input comment-textarea"
            rows={2}
            maxLength={COMMENT_MAX}
            placeholder={
              mode === "teacher"
                ? t("Tulis komentar atau pengumuman untuk murid...", "Write a comment or announcement for students...")
                : t("Tulis komentarmu tentang ulangan ini...", "Write a comment about this exam...")
            }
            value={draft}
            disabled={posting}
            onChange={(event) => {
              setDraft(event.target.value);
              if (postError) setPostError(null);
            }}
            onKeyDown={(event) => {
              if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && draft.trim() && !posting) {
                event.preventDefault();
                void submitTopComment();
              }
            }}
          />
          {postError && (
            <div className="comment-inline-error" role="alert">
              <Icon name="alert" size={14} />
              <span>{postError}</span>
            </div>
          )}
          <div className="comment-composer-foot">
            <span className="comment-char-hint">
              {draft.length} / {COMMENT_MAX} · {t("Komentar difilter otomatis", "Comments are automatically filtered")}
            </span>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={posting || draft.trim().length === 0}
              onClick={() => void submitTopComment()}
            >
              <Icon name="send" size={14} />
              {posting ? t("Mengirim...", "Posting...") : t("Kirim", "Post")}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
