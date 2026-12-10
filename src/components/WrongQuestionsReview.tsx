import { Fragment, useMemo } from "react";
import { Icon } from "./Icon";
import MarkdownContent, { FractionText } from "./MarkdownContent";
import NoCopy from "./NoCopy";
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
              "Menampilkan soal yang belum tepat, jawabanmu, serta pembahasan lengkap beserta jawaban yang benar di akhir penjelasan.",
              "Shows questions you missed, your answers, and explanations ending with the correct answer.",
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

        const isBlank = item.status === "blank";
        const explanationText = item.explanation.trim();
        const hasConclusion = /jadi,\s*jawaban yang benar|therefore,\s*the correct answer/i.test(explanationText);

        const renderConclusion = () => {
          if (isBlank) return null;
          if (item.format === "multiple_choice" && typeof item.correctIndex === "number" && item.options?.[item.correctIndex] !== undefined) {
            const letter = String.fromCharCode(65 + item.correctIndex);
            const optText = item.options[item.correctIndex];
            return (
              <>
                {t("Jadi, jawaban yang benar adalah ", "Therefore, the correct answer is ")}
                <strong>{letter}. <FractionText text={optText} /></strong>.
              </>
            );
          }
          if (item.format === "true_false" && typeof item.correctIndex === "number") {
            const tfLabel = item.correctIndex === 0 ? t("Benar", "True") : t("Salah", "False");
            return (
              <>
                {t("Jadi, jawaban yang benar adalah ", "Therefore, the correct answer is ")}
                <strong>{tfLabel}</strong>.
              </>
            );
          }
          if (item.format === "multiple_select" && (item.correctIndices ?? []).length > 0) {
            const sortedIndices = [...(item.correctIndices ?? [])].sort((a, b) => a - b);
            return (
              <>
                {t("Jadi, jawaban yang benar adalah ", "Therefore, the correct answers are ")}
                <strong>
                  {sortedIndices.map((idx, pos) => (
                    <Fragment key={idx}>
                      {pos > 0 ? "; " : ""}
                      {String.fromCharCode(65 + idx)}. <FractionText text={item.options?.[idx] ?? ""} />
                    </Fragment>
                  ))}
                </strong>.
              </>
            );
          }
          if (isTextFormat && (item.acceptedAnswers ?? []).length > 0) {
            const accepted = item.acceptedAnswers ?? [];
            return (
              <>
                {t("Jadi, jawaban yang benar adalah ", "Therefore, the correct answer is ")}
                <strong>
                  {accepted.map((ans, ai) => (
                    <Fragment key={ai}>
                      {ai > 0 ? " / " : ""}
                      <FractionText text={ans} />
                    </Fragment>
                  ))}
                </strong>.
              </>
            );
          }
          if (item.format === "matching" && (item.studentMatches ?? []).some((m) => m.correctAnswer)) {
            const matches = (item.studentMatches ?? []).filter((m) => m.correctAnswer);
            return (
              <>
                {t("Jadi, pasangan jawaban yang benar adalah ", "Therefore, the correct matches are ")}
                <strong>
                  {matches.map((m, mi) => (
                    <Fragment key={mi}>
                      {mi > 0 ? "; " : ""}
                      <FractionText text={m.left} /> → <FractionText text={m.correctAnswer ?? ""} />
                    </Fragment>
                  ))}
                </strong>.
              </>
            );
          }
          if (item.format === "ordering" && (item.correctOrderItems ?? []).length > 0) {
            const ordered = item.correctOrderItems ?? [];
            return (
              <>
                {t("Jadi, urutan jawaban yang benar adalah ", "Therefore, the correct order is ")}
                <strong>
                  {ordered.map((text, idx) => (
                    <Fragment key={idx}>
                      {idx > 0 ? " → " : ""}
                      {idx + 1}. <FractionText text={text} />
                    </Fragment>
                  ))}
                </strong>.
              </>
            );
          }
          return null;
        };

        const conclusion = hasConclusion ? null : renderConclusion();

        return (
          <article className="review-item" key={item.id}>
            <div className="review-head">
              <span className="question-number">{displayNumber}</span>
              <span className="sq-meta">{getFormatLabel(item.format)}</span>
              <em className={`badge ${badge.className}`}>{badge.label}</em>
            </div>

            {item.story && (
              <NoCopy className="story-box">
                <MarkdownContent content={item.story} disableLinks />
              </NoCopy>
            )}

            {item.image && (
              <NoCopy>
                <img
                  className="question-image"
                  src={item.image}
                  alt={`${t("Gambar soal", "Question image")} ${displayNumber}`}
                  loading="lazy"
                  draggable={false}
                />
              </NoCopy>
            )}

            <NoCopy className="question-text">
              <MarkdownContent
                content={item.text || t("Teks soal belum ditulis", "Question text not written yet")}
                disableLinks
              />
            </NoCopy>

            {isChoiceFormat && (
              <>
                <div className="review-options">
                  {(item.options ?? []).map((option, oi) => {
                    const chosen = Array.isArray(item.studentAnswer)
                      ? item.studentAnswer.includes(oi)
                      : item.studentAnswer === oi;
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
                        className={`review-option ${chosen ? "review-option-wrong" : ""}`}
                      >
                        {(item.format === "multiple_choice" || item.format === "multiple_select") && (
                          <span className="option-letter">{String.fromCharCode(65 + oi)}</span>
                        )}
                        <span>{displayOption ?? <FractionText text={option} />}</span>
                        {chosen && <b>{t("Jawabanmu", "Your answer")}</b>}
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
              <div className="review-student-answer">
                <small>{t("Jawabanmu", "Your answer")}</small>
                <p>
                  {typeof item.studentAnswer === "string" && item.studentAnswer.trim() ? (
                    <FractionText text={item.studentAnswer} />
                  ) : (
                    t("Tidak dijawab", "Unanswered")
                  )}
                </p>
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
                {(item.studentMatches ?? []).map((row, pairIndex) => (
                  <div key={pairIndex}>
                    <span>
                      <FractionText text={row.left} />
                    </span>
                    <span>
                      {row.answer ? <FractionText text={row.answer} /> : t("Tidak dijawab", "Unanswered")}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {item.format === "ordering" && (
              <div className="review-student-answer">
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
            )}

            {isBlank ? (
              <div className="review-rubric">
                <small>{t("Pembahasan", "Explanation")}</small>
                <p className="muted">
                  {t(
                    "Soal ini tidak dijawab, sehingga pembahasan dan kunci jawaban tidak ditampilkan.",
                    "This question was left unanswered, so the explanation and answer key are hidden.",
                  )}
                </p>
              </div>
            ) : (
              (explanationText || conclusion || item.format === "essay") && (
                <div className="review-rubric">
                  <small>{t("Pembahasan", "Explanation")}</small>
                  {explanationText && <MarkdownContent content={explanationText} disableLinks />}
                  {conclusion ? (
                    <p className="review-conclusion">
                      {!explanationText &&
                        t(
                          "Pelajari kembali pertanyaan dan konsep pada soal di atas. ",
                          "Review the question and concept above. ",
                        )}
                      {conclusion}
                    </p>
                  ) : (
                    !explanationText &&
                    item.format === "essay" && (
                      <p className="muted">
                        {t(
                          "Pelajari kembali konsep inti pada soal ini untuk menyempurnakan jawaban uraianmu.",
                          "Review the core concept of this question to improve your essay answer.",
                        )}
                      </p>
                    )
                  )}
                </div>
              )
            )}
          </article>
        );
      })}
    </section>
  );
}
