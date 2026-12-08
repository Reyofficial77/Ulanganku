import { Fragment, useMemo } from "react";
import { Icon } from "./Icon";
import MarkdownContent, { FractionText } from "./MarkdownContent";
import type { WrongQuestionReview } from "../lib/api";
import { usePreferences } from "../lib/preferences";
import { getFormatLabel } from "../lib/questions";

export default function WrongQuestionsReview({
  items,
  questionOrder,
  note,
}: {
  items: WrongQuestionReview[];
  questionOrder?: Map<string, number>;
  note?: string;
}) {
  const { t } = usePreferences();

  const sorted = useMemo(
    () => [...items].sort((a, b) => (questionOrder?.get(a.id) ?? a.number) - (questionOrder?.get(b.id) ?? b.number)),
    [items, questionOrder],
  );

  const statusBadge: Record<WrongQuestionReview["status"], { label: string; className: string }> = {
    wrong: { label: t("Salah", "Wrong"), className: "review-wrong" },
    blank: { label: t("Tidak dijawab", "Unanswered"), className: "review-blank" },
    partial: { label: t("Sebagian benar", "Partially correct"), className: "review-partial" },
  };

  if (sorted.length === 0) {
    return (
      <section className="student-card wrong-review-card wrong-review-empty">
        <div className="wrong-review-empty-head">
          <div className="wrong-review-ok-icon">
            <Icon name="check" size={20} />
          </div>
          <div>
            <h2>{t("Semua jawabanmu benar!", "All your answers are correct!")}</h2>
            <p>{t("Tidak ada soal yang salah pada percobaan ini.", "There are no wrong questions on this attempt.")}</p>
          </div>
        </div>
        {note && (
          <div className="notice" role="status">
            <Icon name="sparkle" size={16} />
            <span>{note}</span>
          </div>
        )}
      </section>
    );
  }

  return (
    <section className="student-card wrong-review-card">
      <div className="wrong-review-header">
        <div>
          <h2>{t("Ulasan soal yang salah", "Wrong questions review")}</h2>
          <p>
            {t(
              "Menampilkan soal yang belum tepat, jawabanmu, jawaban yang benar, dan penjelasan jawaban.",
              "Shows questions you missed, your answers, the correct answers, and explanations.",
            )}
          </p>
        </div>
        <span className="badge review-wrong">
          {sorted.length} {t("soal", "question(s)")}
        </span>
      </div>

      {note && (
        <div className="notice" role="status">
          <Icon name="sparkle" size={16} />
          <span>{note}</span>
        </div>
      )}

      {sorted.map((item) => {
        const displayNumber = questionOrder?.get(item.id) ?? item.number;
        const badge = statusBadge[item.status];
        const isChoiceFormat =
          item.format === "multiple_choice" ||
          item.format === "multiple_select" ||
          item.format === "true_false";
        const isTextFormat =
          item.format === "short_answer" ||
          item.format === "fill_blank" ||
          item.format === "numeric";

        return (
          <article className="review-item" key={item.id}>
            <div className="review-head">
              <span className="question-number">{displayNumber}</span>
              <span className="sq-meta">{getFormatLabel(item.format)}</span>
              <em className={`badge ${badge.className}`}>{badge.label}</em>
            </div>

            {item.story && (
              <div className="story-box">
                <MarkdownContent content={item.story} disableLinks />
              </div>
            )}

            {item.image && (
              <img
                className="question-image"
                src={item.image}
                alt={`${t("Gambar soal", "Question image")} ${displayNumber}`}
                loading="lazy"
              />
            )}

            <div className="question-text">
              <MarkdownContent
                content={item.text || t("Teks soal belum ditulis", "Question text not written yet")}
                disableLinks
              />
            </div>

            {isChoiceFormat && (
              <>
                <div className="review-options">
                  {(item.options ?? []).map((option, oi) => {
                    const chosen = Array.isArray(item.studentAnswer)
                      ? item.studentAnswer.includes(oi)
                      : item.studentAnswer === oi;
                    const correct =
                      item.format === "multiple_select"
                        ? (item.correctIndices ?? []).includes(oi)
                        : item.correctIndex === oi;
                    const displayOption =
                      item.format === "true_false"
                        ? option === "Benar"
                          ? t("Benar", "True")
                          : option === "Salah"
                            ? t("Salah", "False")
                            : option
                        : null;
                    return (
                      <div
                        key={oi}
                        className={`review-option ${correct ? "review-option-correct" : ""} ${chosen && !correct ? "review-option-wrong" : ""}`}
                      >
                        {(item.format === "multiple_choice" || item.format === "multiple_select") && (
                          <span className="option-letter">{String.fromCharCode(65 + oi)}</span>
                        )}
                        <span>{displayOption ?? <FractionText text={option} />}</span>
                        {chosen && <b>{t("Jawabanmu", "Your answer")}</b>}
                        {correct && <b className="tag-key">{t("Jawaban benar", "Correct answer")}</b>}
                      </div>
                    );
                  })}
                </div>
                {item.studentAnswer === null && (
                  <div className="review-student-answer">
                    <small>{t("Jawabanmu", "Your answer")}</small>
                    <p>{t("Tidak dijawab", "Unanswered")}</p>
                  </div>
                )}
              </>
            )}

            {isTextFormat && (
              <div className="review-text">
                <div>
                  <small>{t("Jawabanmu", "Your answer")}</small>
                  <p>
                    {typeof item.studentAnswer === "string" && item.studentAnswer.trim() ? (
                      <FractionText text={item.studentAnswer} />
                    ) : (
                      t("Tidak dijawab", "Unanswered")
                    )}
                  </p>
                </div>
                <div>
                  <small>{t("Jawaban benar", "Correct answer")}</small>
                  <p>
                    {(item.acceptedAnswers ?? []).length > 0
                      ? (item.acceptedAnswers ?? []).map((ans, ai) => (
                          <Fragment key={ai}>
                            {ai > 0 ? "  /  " : ""}
                            <FractionText text={ans} />
                          </Fragment>
                        ))
                      : "–"}
                  </p>
                </div>
              </div>
            )}

            {item.format === "essay" && (
              <div className="review-student-answer">
                <small>{t("Jawabanmu", "Your answer")}</small>
                <p>
                  {typeof item.studentAnswer === "string" && item.studentAnswer.trim()
                    ? item.studentAnswer
                    : t("Tidak dijawab", "Unanswered")}
                </p>
              </div>
            )}

            {item.format === "matching" && (
              <div className="review-matching-list">
                {(item.studentMatches ?? []).map((row, pairIndex) => {
                  const isRight =
                    Boolean(row.answer) &&
                    row.answer!.trim().toLowerCase() === row.correctAnswer.trim().toLowerCase();
                  return (
                    <div key={pairIndex}>
                      <span>
                        <FractionText text={row.left} />
                      </span>
                      <span>
                        {row.answer ? <FractionText text={row.answer} /> : t("Tidak dijawab", "Unanswered")}
                      </span>
                      <b className={isRight ? "tag-key" : "review-wrong-label"}>
                        {t("Jawaban benar:", "Correct answer:")} <FractionText text={row.correctAnswer} />
                      </b>
                    </div>
                  );
                })}
              </div>
            )}

            {item.format === "ordering" && (
              <div className="review-text">
                <div>
                  <small>{t("Urutan jawabanmu", "Your submitted order")}</small>
                  <div className="review-ordering-list">
                    {(item.studentOrder ?? []).map((entry, idx) => (
                      <div key={idx} className="review-ordering-row">
                        <span className="review-ordering-rank">{entry.rank === null ? "—" : `${entry.rank}.`}</span>
                        <span>
                          <FractionText text={entry.text} />
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
                <div>
                  <small>{t("Urutan yang benar", "Correct order")}</small>
                  <div className="review-ordering-list">
                    {(item.correctOrderItems ?? []).map((text, idx) => (
                      <div key={idx} className="review-ordering-row">
                        <span className="review-ordering-rank">{idx + 1}.</span>
                        <span>
                          <FractionText text={text} />
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {item.explanation.trim() && (
              <div className="review-rubric">
                <small>{t("Penjelasan jawaban", "Answer explanation")}</small>
                <MarkdownContent content={item.explanation} disableLinks />
              </div>
            )}
          </article>
        );
      })}
    </section>
  );
}
