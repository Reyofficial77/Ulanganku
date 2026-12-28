import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "../../lib/api";
import { usePreferences } from "../../lib/preferences";
import { formatNumber } from "../../lib/format";
import MarkdownContent from "../../components/MarkdownContent";
import { Icon } from "../../components/Icon";
import { Topbar } from "./shell";
import AiBilling from "./AiBilling";
import "../../ai.css";

type AiModel = { id: string; provider: string; inputModalities: string[]; available: boolean };
type Session = { id: string; title: string; updated_at: string };
type Message = { role: "user" | "assistant"; content: string };
type Credits = { limit: number; used: number; paid: number; remaining: number; resetAt: string; school: boolean; schoolBalance: number };

export default function AiPage() {
  const { t } = usePreferences();
  const [sessions, setSessions] = useState<Session[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [credits, setCredits] = useState<Credits | null>(null);
  const [input, setInput] = useState("");
  const [attachment, setAttachment] = useState<{ name: string; mimeType: string; data: string } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const requestRef = useRef<{ fingerprint: string; id: string } | null>(null);
  const [models, setModels] = useState<AiModel[]>([]);
  const [model, setModel] = useState("");
  const [tools, setTools] = useState(false);
  useEffect(() => {
    void api<{ models: AiModel[]; defaultModel: string }>("/ai/models")
      .then((r) => { setModels(r.models); setModel(r.defaultModel); })
      .catch((e: Error) => setError(e.message));
  }, []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const refresh = useCallback(async () => {
    const [s, c] = await Promise.all([
      api<{ sessions: Session[] }>("/ai/sessions"),
      api<Credits>("/ai/credits"),
    ]);
    setSessions(s.sessions);
    setCredits(c);
  }, []);
  useEffect(() => { void refresh().catch((e: Error) => setError(e.message)); }, [refresh]);

  async function selectSession(id: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const data = await api<{ messages: Message[] }>(`/ai/sessions/${id}`);
      setSelected(id);
      setMessages(data.messages);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  async function attachFile(file?: File) {
    if (!file) return;
    if (file.size > 2_097_152 || !["image/png","image/jpeg","image/webp","application/pdf"].includes(file.type)) {
      setError(t("Pilih PNG, JPEG, WebP, atau PDF maksimal 2 MB.", "Choose a PNG, JPEG, WebP or PDF up to 2 MB."));
      return;
    }
    try {
      const data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      setAttachment({ name: file.name, mimeType: file.type, data });
      setError("");
    } catch { setError(t("Lampiran gagal dibaca.", "Unable to read attachment.")); }
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    const content = input.trim();
    if (!content || busy) return;
    setBusy(true);
    setError("");
    setTools(false);
    try {
      let id = selected;
      if (!id) {
        const data = await api<{ session: Session }>("/ai/sessions", { body: {} });
        id = data.session.id;
        setSelected(id);
      }
      const fingerprint = JSON.stringify({ id, content, attachment, model });
      if (requestRef.current?.fingerprint !== fingerprint) requestRef.current = { fingerprint, id: crypto.randomUUID() };
      const result = await api<{ answer: string; credits: Credits }>(`/ai/sessions/${id}/messages`, { body: { content, attachment, model, requestId: requestRef.current.id } });
      requestRef.current = null;
      setMessages((prev) => [...prev, { role: "user", content }, { role: "assistant", content: result.answer }]);
      setCredits(result.credits);
      setInput("");
      setAttachment(null);
      await refresh().catch(() => {});
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  async function removeSession() {
    if (!selected || !window.confirm(t("Hapus percakapan ini?", "Delete this conversation?"))) return;
    setBusy(true);
    try {
      await api(`/ai/sessions/${selected}`, { method: "DELETE" });
      setSelected(null);
      setMessages([]);
      await refresh();
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  const prompts = [
    t("Buat soal pilihan ganda tentang ", "Create multiple-choice questions about "),
    t("Buat kisi-kisi penilaian untuk ", "Create an assessment blueprint for "),
    t("Jelaskan materi pembelajaran tentang ", "Explain the learning material on "),
    t("Buat rubrik penilaian untuk ", "Create a grading rubric for "),
  ];
  return <>
    <Topbar title="Ulanganku AI" />
    <div className="page-content ai-page">
      <div className="ai-history">
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => { setSelected(null); setMessages([]); setError(""); setInput(""); }}>
          + {t("Percakapan baru", "New conversation")}
        </button>
        <h3>{t("Riwayat", "History")}</h3>
        {sessions.map((s) => <button type="button" key={s.id} disabled={busy} className={selected === s.id ? "ai-history-active" : ""} onClick={() => void selectSession(s.id)}>{s.title}</button>)}
        {selected && <button type="button" disabled={busy} onClick={() => void removeSession()}>{t("Hapus percakapan", "Delete conversation")}</button>}
      </div>
      <section className="ai-workspace">
        {credits && <div className="ai-credit">
          <strong>{credits.school ? "School PAYG" : t("Kredit harian", "Daily credits")}</strong>
          {!credits.school && <>
            <span>{formatNumber(credits.used)} / {formatNumber(credits.limit)} {t("terpakai", "used")}</span>
            <progress max={credits.limit || 1} value={Math.min(credits.used, credits.limit)} />
            <small>{t("Reset pukul 06.00 WIB", "Resets at 06:00 WIB")}</small>
          </>}
          {credits.school && <small>{t("Alokasi School", "School allocation")} {formatNumber(credits.schoolBalance)}</small>}
          <small>{t("Saldo top up pribadi", "Personal top-up balance")} {formatNumber(credits.paid)}</small>
          <AiBilling school={credits.school} />
        </div>}
        <div className={messages.length ? "ai-messages" : "ai-empty"}>
          {messages.length === 0 ? <h1>{t("Apa yang bisa saya bantu?", "How can I help you?")}</h1> :
            messages.map((m, i) => <div className={`ai-message ai-message-${m.role}`} key={i}>
              <strong>{m.role === "user" ? t("Anda", "You") : "Ulanganku AI"}</strong>
              <MarkdownContent content={m.content} />
            </div>)}
        </div>
        {error && <p className="notice notice-danger" role="alert">{error}</p>}
        <form className="ai-composer" onSubmit={(e) => void send(e)}>
          <textarea aria-label={t("Pesan untuk AI", "Message to AI")} placeholder={t("Tulis pesan...", "Message...")} maxLength={6000} value={input} onChange={(e) => setInput(e.target.value)} />
          {attachment && <button type="button" className="btn btn-secondary" onClick={() => setAttachment(null)}>{attachment.name} ×</button>}
          <input ref={fileInput} type="file" hidden accept="image/png,image/jpeg,image/webp,application/pdf" onChange={(e) => { void attachFile(e.target.files?.[0]); e.target.value = ""; }} />
          <label className="ai-model-picker">
            {t("Model", "Model")}
            <select value={model} onChange={(e) => setModel(e.target.value)} aria-label={t("Pilih model AI", "Select AI model")}>
              {models.map((m) => <option key={m.id} value={m.id} disabled={!m.available}>
                {m.id} · {m.inputModalities.join(", ")}{!m.available ? " · unavailable" : ""}
              </option>)}
            </select>
          </label>
          <div className="ai-composer-actions">
            <button type="button" className="btn btn-secondary" aria-label={t("Tambah lampiran", "Add attachment")} onClick={() => fileInput.current?.click()}>+</button>
            <button type="button" className="btn btn-secondary" aria-expanded={tools} onClick={() => setTools(!tools)}>Tools</button>
            <button type="submit" className="btn btn-primary" disabled={busy || !input.trim() || !model || !models.some((m) => m.id === model && m.available)} aria-label={t("Kirim", "Send")}><Icon name="arrow" size={18} /></button>
          </div>
          {tools && <div className="ai-tools">{prompts.map((p) => <button type="button" key={p} onClick={() => { setInput(p); setTools(false); }}>{p.trim()}</button>)}</div>}
        </form>
      </section>
    </div>
  </>;
}
