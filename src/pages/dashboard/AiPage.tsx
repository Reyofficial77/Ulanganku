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

const FRIENDLY_MODEL_NAMES: Record<string, string> = {
  "nvidia/nemotron-3.5-super-vl:free": "Nemotron 3.5 Super VL",
  "perplexity/pplx-decider-v1.3:free": "PPLX Decider 1.3",
  "nvidia/nemotron-3-ultra-550b-a55b:free": "Nemotron 3 Ultra",
  "nvidia/nemotron-3.5-lightning:free": "Nemotron 3.5 Lightning",
  "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free": "Nemotron 3 Nano Omni",
  "google/gemma-4-26b-a4b-it:free": "Gemma 4 26B",
  "deepseek-v4.1-flash-free": "DeepSeek V4.1 Flash",
  "deepseek-v4-1-flash-1017": "DeepSeek V4.1 Flash 1017",
  "gpt-6-luna": "GPT-6 Luna",
  "gpt-6-1-sol": "GPT-6.1 Sol",
  "gpt-6-1-terra": "GPT-6.1 Terra",
  "gpt-6-2-sol": "GPT-6.2 Sol",
};

function friendlyModelName(id: string): string {
  const normalized = id.toLowerCase();
  if (FRIENDLY_MODEL_NAMES[normalized]) return FRIENDLY_MODEL_NAMES[normalized];
  const slug = normalized.split("/").at(-1)?.replace(/:[^:]+$/, "") ?? normalized;
  return slug.replace(/[-_]+/g, " ").replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
}

export default function AiPage() {
  const { t } = usePreferences();
  const [sessions, setSessions] = useState<Session[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [credits, setCredits] = useState<Credits | null>(null);
  const [input, setInput] = useState("");
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const [attachment, setAttachment] = useState<{ name: string; displayName: string; mimeType: string; data: string } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const requestRef = useRef<{ fingerprint: string; id: string } | null>(null);
  const [models, setModels] = useState<AiModel[]>([]);
  const [modelsLoading, setModelsLoading] = useState(true);
  const [serviceError, setServiceError] = useState("");
  const [model, setModel] = useState("");
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const modelPickerRef = useRef<HTMLDivElement>(null);
  const modelOptionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [tools, setTools] = useState(false);
  useEffect(() => {
    void api<{ models: AiModel[]; defaultModel: string }>("/ai/models")
      .then((r) => {
        setModels(r.models);
        setModel(r.defaultModel);
        if (!r.models.some((item) => item.available)) {
          setServiceError(t("Model AI belum tersedia. Admin perlu mengatur API key penyedia.", "AI models are unavailable. An administrator must configure provider API keys."));
        }
      })
      .catch((e: Error) => setServiceError(e.message))
      .finally(() => setModelsLoading(false));
  }, []);
  useEffect(() => {
    if (!modelMenuOpen) return;
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !modelPickerRef.current?.contains(event.target)) setModelMenuOpen(false);
    };
    const closeEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setModelMenuOpen(false);
        modelPickerRef.current?.querySelector<HTMLButtonElement>(".ai-model-trigger")?.focus();
      }
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", closeEscape);
    };
  }, [modelMenuOpen]);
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
  useEffect(() => {
    void refresh().catch((e: Error) => { setError(e.message); setServiceError(e.message); });
  }, [refresh]);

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
    const types: Record<string, { extension: string; signature: (bytes: Uint8Array) => boolean }> = {
      "image/png": { extension: ".png", signature: (b) => b.length >= 8 && [137,80,78,71,13,10,26,10].every((v, i) => b[i] === v) },
      "image/jpeg": { extension: ".jpg", signature: (b) => b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
      "image/webp": { extension: ".webp", signature: (b) => b.length >= 12 && String.fromCharCode(...b.slice(0,4)) === "RIFF" && String.fromCharCode(...b.slice(8,12)) === "WEBP" },
      "application/pdf": { extension: ".pdf", signature: (b) => b.length >= 5 && String.fromCharCode(...b.slice(0,5)) === "%PDF-" },
    };
    const descriptor = types[file.type];
    if (!descriptor || file.size === 0 || file.size > 2_097_152) {
      setError(t("Pilih PNG, JPEG, WebP, atau PDF yang valid dan maksimal 2 MB.", "Choose a valid PNG, JPEG, WebP or PDF up to 2 MB."));
      return;
    }
    try {
      const bytes = new Uint8Array(await file.slice(0, 16).arrayBuffer());
      if (!descriptor.signature(bytes)) throw new Error("invalid-file");
      const data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      if (!data || data.length > 2_800_000) throw new Error("invalid-file");
      setAttachment({
        name: crypto.randomUUID() + descriptor.extension,
        displayName: file.name.slice(0, 120),
        mimeType: file.type,
        data,
      });
      setError("");
    } catch {
      setAttachment(null);
      setError(t("Isi file tidak sesuai format yang didukung.", "File contents do not match a supported format."));
    }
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
      const result = await api<{ answer: string; credits: Credits }>(`/ai/sessions/${id}/messages`, { body: { content, attachment: attachment ? { name: attachment.name, mimeType: attachment.mimeType, data: attachment.data } : null, model, requestId: requestRef.current.id } });
      requestRef.current = null;
      setMessages((prev) => [...prev, { role: "user", content }, { role: "assistant", content: result.answer }]);
      setCredits(result.credits);
      setInput("");
      setAttachment(null);
      await refresh().catch(() => {});
    } catch (e) {
      const message = (e as Error).message;
      setError(message);
      if (/database|skema AI|AI_DATABASE_URL/i.test(message)) setServiceError(message);
    }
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
        {serviceError && <div className="ai-service-status" role="status">
          <div><strong>{t("Ulanganku AI belum siap", "Ulanganku AI is not ready")}</strong><p>{serviceError}</p></div>
          <button type="button" className="btn btn-secondary" onClick={() => {
            setServiceError(""); setError(""); setModelsLoading(true);
            void Promise.all([
              refresh(),
              api<{ models: AiModel[]; defaultModel: string }>("/ai/models"),
            ]).then(([_, response]) => {
              setModels(response.models);
              setModel(response.defaultModel);
              if (!response.models.some((item) => item.available)) {
                setServiceError(t("Model AI belum tersedia. Admin perlu mengatur API key penyedia.", "AI models are unavailable. An administrator must configure provider API keys."));
              }
            }).catch((e: Error) => setServiceError(e.message)).finally(() => setModelsLoading(false));
          }}>{t("Coba lagi", "Retry")}</button>
        </div>}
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
          {messages.length === 0 ? <div className="ai-welcome">
            <div className="ai-welcome-icon" aria-hidden="true"><Icon name="sparkle" size={24} /></div>
            <p className="ai-welcome-eyebrow">{t("ASISTEN PEMBELAJARAN", "LEARNING ASSISTANT")}</p>
            <h1>{t("Apa yang bisa saya bantu?", "How can I help you?")}</h1>
            <p className="ai-welcome-description">{t("Rancang materi, susun soal, dan siapkan penilaian untuk kelasmu.", "Plan lessons, write questions, and prepare assessments for your class.")}</p>
            <div className="ai-starter-prompts" aria-label={t("Mulai dengan contoh", "Start with an example")}>
              {prompts.map((prompt) => {
                const label = prompt.trim();
                return <button type="button" key={prompt} onClick={() => {
                  setInput(prompt);
                  composerRef.current?.focus();
                }}>{label}<Icon name="arrow" size={15} /></button>;
              })}
            </div>
          </div> :
            messages.map((m, i) => <div className={`ai-message ai-message-${m.role}`} key={i}>
              <strong>{m.role === "user" ? t("Anda", "You") : "Ulanganku AI"}</strong>
              <MarkdownContent content={m.content} />
            </div>)}
        </div>
        {error && <p className="notice notice-danger" role="alert">{error}</p>}
        <form className="ai-composer" onSubmit={(e) => void send(e)}>
          <textarea ref={composerRef} aria-label={t("Pesan untuk AI", "Message to AI")} placeholder={t("Tulis pesan...", "Message...")} maxLength={6000} value={input} onChange={(e) => setInput(e.target.value)} />
          {attachment && <button type="button" className="btn btn-secondary" onClick={() => setAttachment(null)}>{attachment.displayName} ×</button>}
          <input ref={fileInput} type="file" hidden accept="image/png,image/jpeg,image/webp,application/pdf" onChange={(e) => { void attachFile(e.target.files?.[0]); e.target.value = ""; }} />
          <div className="ai-composer-controls">
            <div className="ai-model-picker" ref={modelPickerRef}>
              <span className="ai-model-label">{t("Model", "Model")}</span>
              <div className="ai-model-control">
                <button type="button" className="ai-model-trigger" aria-haspopup="listbox"
                  aria-expanded={modelMenuOpen} aria-controls="ai-model-options"
                  disabled={modelsLoading || models.length === 0}
                  onClick={() => setModelMenuOpen((open) => !open)}
                  onKeyDown={(event) => {
                    if (event.key === "ArrowDown" || event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      setModelMenuOpen(true);
                      window.setTimeout(() => modelOptionRefs.current[models.findIndex((item) => item.available)]?.focus(), 0);
                    }
                  }}>
                  <span className="ai-model-trigger-main">
                    <strong>{models.find((item) => item.id === model)
                      ? friendlyModelName(model)
                      : modelsLoading
                        ? t("Memuat model...", "Loading models...")
                        : t("Model belum tersedia", "Models unavailable")}</strong>
                  </span>
                  <Icon name="chevron" size={16} />
                </button>
                {modelMenuOpen && <div id="ai-model-options" role="listbox" aria-label={t("Pilih model AI", "Choose an AI model")} className="ai-model-menu">
                  {models.map((item, index) => <button type="button" role="option" aria-selected={model === item.id}
                    aria-disabled={!item.available} disabled={!item.available} key={item.id}
                    ref={(node) => { modelOptionRefs.current[index] = node; }}
                    className={`ai-model-option${model === item.id ? " ai-model-option-active" : ""}`}
                    onClick={() => { setModel(item.id); setModelMenuOpen(false); }}
                    onKeyDown={(event) => {
                      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                        event.preventDefault();
                        const direction = event.key === "ArrowDown" ? 1 : -1;
                        for (let step = 1; step <= models.length; step++) {
                          const next = (index + direction * step + models.length) % models.length;
                          if (models[next].available) { modelOptionRefs.current[next]?.focus(); break; }
                        }
                      }
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        if (item.available) {
                          setModel(item.id); setModelMenuOpen(false);
                          modelPickerRef.current?.querySelector<HTMLButtonElement>(".ai-model-trigger")?.focus();
                        }
                      }
                    }}>
                    <span className="ai-model-option-name">{friendlyModelName(item.id)}</span>
                    {!item.available && <span className="ai-model-unavailable">{t("Tidak tersedia", "Unavailable")}</span>}
                    {model === item.id && <span className="ai-model-selected">{t("Dipilih", "Selected")}</span>}
                  </button>)}
                </div>}
              </div>
            </div>
            <div className="ai-composer-actions">
              <button type="button" className="btn btn-secondary" aria-label={t("Tambah lampiran", "Add attachment")} onClick={() => fileInput.current?.click()}>+</button>
              <button type="button" className="btn btn-secondary" aria-expanded={tools} onClick={() => setTools(!tools)}>Tools</button>
              <button type="submit" className="btn btn-primary" disabled={busy || !input.trim() || !model || modelsLoading || !models.some((m) => m.id === model && m.available)} aria-label={t("Kirim", "Send")}><Icon name="arrow" size={18} /></button>
            </div>
          </div>
          {tools && <div className="ai-tools">{prompts.map((p) => <button type="button" key={p} onClick={() => { setInput(p); setTools(false); }}>{p.trim()}</button>)}</div>}
        </form>
      </section>
    </div>
  </>;
}
