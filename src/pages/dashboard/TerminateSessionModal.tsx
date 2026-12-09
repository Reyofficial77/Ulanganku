import { useEffect, useRef, useState } from "react";
import { Icon } from "../../components/Icon";
import { Avatar, Modal } from "../../components/ui";
import { api, type ResultsData } from "../../lib/api";
import { formatBanDuration } from "../../lib/format";
import { usePreferences } from "../../lib/preferences";

const BAN_PRESETS = [5, 10, 15, 30, 60] as const;

export default function TerminateSessionModal({
  examId,
  student,
  onClose,
  onTerminated,
}: {
  examId: string;
  student: ResultsData["submissions"][number];
  onClose: () => void;
  onTerminated: (studentName: string, banMinutes: number) => void;
}) {
  const { t } = usePreferences();
  const [reason, setReason] = useState("");
  const [minutesInput, setMinutesInput] = useState("15");
  const [customMode, setCustomMode] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const minutesInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setConfirmed(false);
    setError(null);
  }, [student.id]);

  const reasonPresets = [
    t("Ketahuan menyontek", "Caught cheating"),
    t("Membuka tab / aplikasi lain", "Opened another tab / app"),
    t("Bekerja sama dengan murid lain", "Collaborating with another student"),
    t("Menggunakan HP / catatan terlarang", "Using phone / unauthorized notes"),
  ];

  const trimmedMinutes = minutesInput.trim();
  const parsedMinutes = /^\d+$/.test(trimmedMinutes) ? Number(trimmedMinutes) : NaN;
  const minutesValid = Number.isInteger(parsedMinutes) && parsedMinutes >= 1 && parsedMinutes <= 10080;
  const reasonValid = reason.trim().length >= 3;
  const canSubmit = reasonValid && minutesValid && confirmed && !busy;

  async function submit() {
    if (!canSubmit) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/exams/${examId}/submissions/${student.id}/terminate`, {
        method: "POST",
        body: { reason: reason.trim(), banMinutes: parsedMinutes },
      });
      onTerminated(student.studentName, parsedMinutes);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <Modal
      icon="ban"
      danger
      title={t("Putuskan sesi murid", "Terminate student session")}
      description={t(
        "Murid akan langsung dikeluarkan dari halaman pengerjaan dan tidak bisa melanjutkan selama masa ban.",
        "The student will be disconnected from the exam and blocked from resuming during the ban period.",
      )}
      onClose={() => !busy && onClose()}
      footer={
        <>
          <button type="button" className="btn btn-outline" onClick={onClose} disabled={busy}>
            {t("Batal", "Cancel")}
          </button>
          <button type="button" className="btn btn-danger" onClick={() => void submit()} disabled={!canSubmit}>
            <Icon name="ban" size={15} /> {busy ? t("Memutus...", "Terminating...") : t("Ya, putuskan sesi", "Yes, terminate session")}
          </button>
        </>
      }
    >
      <div className="terminate-student-box">
        <Avatar name={student.studentName} size={36} />
        <div>
          <strong>{student.studentName}</strong>
          <small>
            {student.attempt > 1 ? `${t("Percobaan", "Attempt")} ${student.attempt} · ` : ""}
            {student.answered}/{student.total} {t("soal dijawab", "questions answered")}
          </small>
        </div>
      </div>

      <div className="field">
        <span>{t("Alasan pemutusan sesi", "Termination reason")}</span>
        <div className="reason-presets">
          {reasonPresets.map((preset) => (
            <button
              key={preset}
              type="button"
              className={`reason-chip ${reason.trim() === preset ? "reason-chip-on" : ""}`}
              onClick={() => setReason(preset)}
              disabled={busy}
            >
              {preset}
            </button>
          ))}
        </div>
        <textarea
          className="question-input"
          rows={3}
          maxLength={300}
          placeholder={t("Tulis alasan yang akan ditampilkan ke murid (minimal 3 karakter)...", "Write the reason shown to the student (min 3 characters)...")}
          value={reason}
          onChange={(event) => {
            setReason(event.target.value);
            if (error) setError(null);
          }}
          disabled={busy}
        />
        <small>
          {reason.trim().length > 0 && !reasonValid ? (
            <span className="terminate-field-error">{t("Minimal 3 karakter.", "Minimum 3 characters.")}</span>
          ) : (
            t("Alasan ini akan tampil di layar murid saat sesinya diputus.", "This reason will be displayed on the student's screen.")
          )}{" "}
          ({reason.length} / 300)
        </small>
      </div>

      <div className="field">
        <span>{t("Waktu ban (menit)", "Ban duration (minutes)")}</span>
        <div className="ban-presets">
          {BAN_PRESETS.map((preset) => {
            const active = !customMode && parsedMinutes === preset;
            return (
              <button
                key={preset}
                type="button"
                className={`ban-preset ${active ? "ban-preset-on" : ""}`}
                onClick={() => {
                  setCustomMode(false);
                  setMinutesInput(String(preset));
                  if (error) setError(null);
                }}
                disabled={busy}
              >
                {preset} {t("mnt", "min")}
              </button>
            );
          })}
          <button
            type="button"
            className={`ban-preset ${customMode || !BAN_PRESETS.includes(parsedMinutes as (typeof BAN_PRESETS)[number]) ? "ban-preset-on" : ""}`}
            onClick={() => {
              setCustomMode(true);
              minutesInputRef.current?.focus();
              minutesInputRef.current?.select();
            }}
            disabled={busy}
          >
            {t("Custom", "Custom")}
          </button>
        </div>

        <label className="field-with-suffix">
          <input
            ref={minutesInputRef}
            type="number"
            min={1}
            max={10080}
            step={1}
            inputMode="numeric"
            aria-label={t("Durasi ban dalam menit", "Ban duration in minutes")}
            value={minutesInput}
            onChange={(event) => {
              const val = event.target.value;
              setMinutesInput(val);
              const numVal = /^\d+$/.test(val.trim()) ? Number(val.trim()) : NaN;
              setCustomMode(!BAN_PRESETS.includes(numVal as (typeof BAN_PRESETS)[number]));
              if (error) setError(null);
            }}
            disabled={busy}
          />
          <span>{t("menit", "minutes")}</span>
        </label>
        <small>
          {minutesValid ? (
            <>
              {t("Durasi ban:", "Ban duration:")} <b>{formatBanDuration(parsedMinutes)}</b>
            </>
          ) : (
            <span className="terminate-field-error">
              {t("Masukkan angka bulat antara 1 sampai 10.080 menit (maks. 7 hari).", "Enter a whole number between 1 and 10,080 minutes (max 7 days).")}
            </span>
          )}
        </small>
      </div>

      <label className="terminate-confirm-box">
        <input
          type="checkbox"
          checked={confirmed}
          onChange={(event) => setConfirmed(event.target.checked)}
          disabled={busy}
        />
        <span>
          {minutesValid
            ? t(
                `Saya yakin ingin memutus sesi ${student.studentName} dan memblokirnya selama ${formatBanDuration(parsedMinutes)}.`,
                `I confirm terminating ${student.studentName}'s session and banning them for ${formatBanDuration(parsedMinutes)}.`,
              )
            : t(
                `Saya yakin ingin memutus sesi ${student.studentName} dan memberikan ban sementara.`,
                `I confirm terminating ${student.studentName}'s session and issuing a temporary ban.`,
              )}
        </span>
      </label>

      {error && (
        <div className="notice notice-danger" role="alert">
          <Icon name="alert" size={16} />
          <span>{error}</span>
        </div>
      )}
    </Modal>
  );
}
