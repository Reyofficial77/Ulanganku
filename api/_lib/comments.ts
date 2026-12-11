import { validateCommentContent } from "./comment-filter.js";
import { q } from "./db.js";
import { HttpError } from "./http.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ExamCommentItem = {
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
  replies: ExamCommentItem[];
};

function assertUuid(id: unknown, label = "ID komentar"): string {
  if (typeof id !== "string" || !UUID_RE.test(id)) {
    throw new HttpError(400, `${label} tidak valid.`);
  }
  return id;
}

export async function listExamComments(
  examId: string,
  viewerActorId: string,
  isTeacherViewer: boolean,
): Promise<{ comments: ExamCommentItem[]; total: number }> {
  const rows = await q(
    `SELECT c.id,
            c.parent_id,
            c.device_id,
            c.author_name,
            c.is_teacher,
            c.content,
            c.created_at,
            COALESCE(l.cnt, 0)::int AS likes_count,
            EXISTS(
              SELECT 1 FROM exam_comment_likes ml
               WHERE ml.comment_id = c.id AND ml.liker_id = $2
            ) AS liked_by_me
       FROM exam_comments c
       LEFT JOIN (
         SELECT comment_id, COUNT(*)::int AS cnt
           FROM exam_comment_likes
          GROUP BY comment_id
       ) l ON l.comment_id = c.id
      WHERE c.exam_id = $1
      ORDER BY c.created_at ASC
      LIMIT 500`,
    [examId, viewerActorId],
  );

  const byId = new Map<string, ExamCommentItem>();
  const roots: ExamCommentItem[] = [];

  for (const row of rows) {
    const isOwn = row.device_id === viewerActorId;
    const item: ExamCommentItem = {
      id: String(row.id),
      parentId: row.parent_id ? String(row.parent_id) : null,
      authorName: String(row.author_name),
      isTeacher: Boolean(row.is_teacher),
      content: String(row.content),
      createdAt: String(row.created_at),
      likesCount: Number(row.likes_count ?? 0),
      likedByMe: Boolean(row.liked_by_me),
      isOwn,
      canDelete: isTeacherViewer || isOwn,
      replies: [],
    };
    byId.set(item.id, item);
  }

  for (const item of byId.values()) {
    if (item.parentId && byId.has(item.parentId)) {
      byId.get(item.parentId)!.replies.push(item);
    } else if (!item.parentId) {
      roots.push(item);
    }
  }

  // Komentar utama terbaru di atas; balasan di dalamnya kronologis (terlama -> terbaru).
  roots.reverse();
  return { comments: roots, total: rows.length };
}

export async function createExamComment(params: {
  examId: string;
  actorId: string;
  authorName: string;
  isTeacher: boolean;
  rawContent: unknown;
  parentId?: unknown;
}): Promise<ExamCommentItem> {
  const content = validateCommentContent(params.rawContent);

  let resolvedParentId: string | null = null;
  if (params.parentId !== undefined && params.parentId !== null && params.parentId !== "") {
    const targetId = assertUuid(params.parentId, "ID komentar induk");
    const parentRows = await q(
      "SELECT id, parent_id FROM exam_comments WHERE id = $1 AND exam_id = $2",
      [targetId, params.examId],
    );
    if (!parentRows[0]) {
      throw new HttpError(404, "Komentar yang dibalas tidak ditemukan.");
    }
    // Jaga kedalaman balasan maksimal 1 tingkat seperti kolom komentar media sosial.
    resolvedParentId = parentRows[0].parent_id ? String(parentRows[0].parent_id) : String(parentRows[0].id);
  }

  const inserted = await q(
    `INSERT INTO exam_comments (exam_id, parent_id, device_id, author_name, is_teacher, content)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id, parent_id, author_name, is_teacher, content, created_at`,
    [params.examId, resolvedParentId, params.actorId, params.authorName, params.isTeacher, content],
  );
  const row = inserted[0];
  return {
    id: String(row.id),
    parentId: row.parent_id ? String(row.parent_id) : null,
    authorName: String(row.author_name),
    isTeacher: Boolean(row.is_teacher),
    content: String(row.content),
    createdAt: String(row.created_at),
    likesCount: 0,
    likedByMe: false,
    isOwn: true,
    canDelete: true,
    replies: [],
  };
}

export async function toggleCommentLike(
  examId: string,
  rawCommentId: unknown,
  likerId: string,
): Promise<{ liked: boolean; likesCount: number }> {
  const commentId = assertUuid(rawCommentId);
  const exists = await q("SELECT id FROM exam_comments WHERE id = $1 AND exam_id = $2", [commentId, examId]);
  if (!exists[0]) {
    throw new HttpError(404, "Komentar tidak ditemukan.");
  }

  const removed = await q(
    "DELETE FROM exam_comment_likes WHERE comment_id = $1 AND liker_id = $2 RETURNING comment_id",
    [commentId, likerId],
  );
  let liked = false;
  if (!removed[0]) {
    await q(
      "INSERT INTO exam_comment_likes (comment_id, liker_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
      [commentId, likerId],
    );
    liked = true;
  }

  const countRows = await q("SELECT COUNT(*)::int AS count FROM exam_comment_likes WHERE comment_id = $1", [commentId]);
  return { liked, likesCount: Number(countRows[0]?.count ?? 0) };
}

export async function deleteExamComment(
  examId: string,
  rawCommentId: unknown,
  actorId: string,
  isTeacher: boolean,
): Promise<void> {
  const commentId = assertUuid(rawCommentId);
  const deleted = isTeacher
    ? await q("DELETE FROM exam_comments WHERE id = $1 AND exam_id = $2 RETURNING id", [commentId, examId])
    : await q(
        "DELETE FROM exam_comments WHERE id = $1 AND exam_id = $2 AND device_id = $3 AND is_teacher = false RETURNING id",
        [commentId, examId, actorId],
      );
  if (!deleted[0]) {
    throw new HttpError(404, "Komentar tidak ditemukan atau tidak bisa dihapus.");
  }
}
