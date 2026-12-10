import { useEffect, useState } from "react";
import { Icon } from "../../components/Icon";
import { FormPanelSkeleton } from "../../components/Skeleton";
import { ErrorState } from "../../components/ui";
import { api, type ProAiConfig } from "../../lib/api";
import { useApi, useTitle } from "../../lib/hooks";
import { DEFAULT_ACCENT, isAccentReadable, usePreferences, type ThemeMode } from "../../lib/preferences";
import { navigate, useLocation } from "../../lib/router";
import { testUserGeminiApiKey, useUserGeminiApiKey } from "../../lib/user-gemini";
import { Topbar, useShell } from "./shell";

type SettingsTab = "appearance" | "assistant";

const PRESETS = ["#1b78c8", "#0f766e", "#15803d", "#b45309", "#be123c", "#6d28d9", "#334155"];
const HEX_RE = /^#[0-9a-f]{6}$/i;

const README_PLACEHOLDER_ID = `# Topik Percakapan
- Bantu saya berdiskusi tentang materi pelajaran, penyusunan RPP, serta pembahasan soal.
- Jawab juga pertanyaan umum di luar platform Ulanganku jika diperlukan.

## Gaya & Aturan Jawaban
- Gunakan bahasa Indonesia yang jelas, ringkas, dan terstruktur.
- Sertakan contoh konkret bila menjelaskan konsep baru.`;

const README_PLACEHOLDER_EN = `# Conversation Topics
- Help me discuss lesson materials, lesson plans, and question reviews.
- Also answer general questions outside the Ulanganku platform when needed.

## Response Style & Rules
- Use clear, concise, and structured English.
- Include concrete examples when explaining new concepts.`;

export default function Settings() {
  const { prefs, setTheme, setAccent, resetAppearance, t } = usePreferences();
  useTitle(`${t("Pengaturan", "Settings")} - Ulanganku`, true);
  const { notify } = useShell();
  const { params } = useLocation();

  const initialTab = (): SettingsTab => {
    const q = (params.get("tab") ?? "").toLowerCase();
    const hash = typeof window !== "undefined" ? window.location.hash.replace(/^#/, "").toLowerCase() : "";
    if (q === "asisten" || q === "assistant" || hash === "asisten" || hash === "assistant") return "assistant";
    return "appearance";
  };
  const [activeTab, setActiveTab] = useState<SettingsTab>(initialTab);

  useEffect(() => {
    const q = (params.get("tab") ?? "").toLowerCase();
    if (q === "asisten" || q === "assistant") setActiveTab("assistant");
  }, [params]);

  const { apiKey: storedGeminiKey, hasApiKey, maskedApiKey, saveApiKey, clearApiKey } = useUserGeminiApiKey();
  const [geminiKeyInput, setGeminiKeyInput] = useState(storedGeminiKey);
  const [testingKey, setTestingKey] = useState(false);
  const [keyTestResult, setKeyTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  useEffect(() => {
    setGeminiKeyInput(storedGeminiKey);
  }, [storedGeminiKey]);

  const [hexInput, setHexInput] = useState(prefs.accent);
  useEffect(() => setHexInput(prefs.accent), [prefs.accent]);

  const { data: aiData, setData: setAiData, error: aiError, loading: aiLoading, reload: reloadAi } = useApi<ProAiConfig>("/pro/ai-config");
  const [aiEnabled, setAiEnabled] = useState(false);
  const [customPrompt, setCustomPrompt] = useState("");
  const [savingAi, setSavingAi] = useState(false);

  useEffect(() => {
    if (!aiData) return;
    setAiEnabled(aiData.config.enabled);
    setCustomPrompt(aiData.config.customPrompt);
  }, [aiData]);

  const proActive = Boolean(aiData?.active);
  const accentTooBright = HEX_RE.test(hexInput) && !isAccentReadable(hexInput);

  function applyHex(value: string) {
    setHexInput(value);
    if (isAccentReadable(value)) setAccent(value);
  }

  async function saveAiConfig() {
    setSavingAi(true);
    try {
      const updated = await api<ProAiConfig>("/pro/ai-config", {
        method: "PUT",
        body: { enabled: aiEnabled, customPrompt },
      });
      setAiData(updated);
      notify(t("Konfigurasi AI disimpan.", "AI configuration saved."));
    } catch (err) {
      notify((err as Error).message);
    } finally {
      setSavingAi(false);
    }
  }

  async function upgrade() {
    try {
      const { id } = await api<{ id: string }>("/pro/orders", { method: "POST", body: {} });
      navigate(`/unlockpro?=${id}`);
    } catch (err) {
      notify((err as Error).message);
    }
  }

  function handleSaveGeminiKey() {
    const cleaned = geminiKeyInput.trim();
    saveApiKey(cleaned);
    setKeyTestResult(null);
    if (cleaned) {
      notify(t("GEMINI_API_KEY disimpan secara lokal di browser.", "GEMINI_API_KEY saved locally in your browser."));
    } else {
      notify(t("GEMINI_API_KEY dikosongkan. Bantuan AI kembali memakai bawaan Ulanganku.", "GEMINI_API_KEY cleared. AI Help now uses Ulanganku's default key."));
    }
  }

  function handleClearGeminiKey() {
    clearApiKey();
    setGeminiKeyInput("");
    setKeyTestResult(null);
    notify(t("GEMINI_API_KEY dihapus. Bantuan AI memakai bawaan Ulanganku.", "GEMINI_API_KEY removed. AI Help now uses Ulanganku's default key."));
  }

  async function handleTestGeminiKey() {
    const candidate = geminiKeyInput.trim();
    if (!candidate) {
      setKeyTestResult({ ok: false, message: t("Masukkan GEMINI_API_KEY terlebih dahulu.", "Please enter a GEMINI_API_KEY first.") });
      return;
    }
    setTestingKey(true);
    setKeyTestResult(null);
    try {
      const res = await testUserGeminiApiKey(candidate);
      setKeyTestResult({ ok: res.ok, message: res.message });
    } finally {
      setTestingKey(false);
    }
  }

  const themes: { id: ThemeMode; label: string; icon: "sun" | "moon" | "monitor" }[] = [
    { id: "light", label: t("Terang", "Light"), icon: "sun" },
    { id: "dark", label: t("Gelap", "Dark"), icon: "moon" },
    { id: "system", label: t("Ikuti sistem", "System"), icon: "monitor" },
  ];

  return (
    <>
      <Topbar title={t("Pengaturan", "Settings")} />
      <div className="page-content">
        <section className="welcome-row">
          <div>
            <span className="eyebrow">{t("PREFERENSI", "PREFERENCES")}</span>
            <h1>{t("Pengaturan", "Settings")}</h1>
            <p>{t("Atur tampilan dashboard, warna aksen, dan konfigurasi AI.", "Customize dashboard appearance, accent color, and AI settings.")}</p>
          </div>
        </section>

        <div className="settings-tabs-bar">
          <div className="tabs" role="tablist" aria-label={t("Kategori pengaturan", "Settings categories")}>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "appearance"}
              className={activeTab === "appearance" ? "tab tab-on" : "tab"}
              onClick={() => setActiveTab("appearance")}
            >
              <Icon name="sun" size={14} /> {t("Tampilan", "Appearance")}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "assistant"}
              className={activeTab === "assistant" ? "tab tab-on" : "tab"}
              onClick={() => setActiveTab("assistant")}
            >
              <Icon name="sparkle" size={14} /> {t("Asisten", "Assistant")}
              {hasApiKey && <span>BYOK</span>}
            </button>
          </div>
        </div>

        <div className="settings-stack">
          {activeTab === "appearance" && (
          <section className="panel">
            <div className="panel-heading">
              <div>
                <h2>{t("Tema & warna aksen", "Theme & accent color")}</h2>
                <p>{t("Perubahan diterapkan langsung dan tersimpan di browser.", "Changes apply immediately and are saved in your browser.")}</p>
              </div>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => {
                  resetAppearance();
                  notify(t("Tampilan dikembalikan ke default.", "Appearance reset to default."));
                }}
              >
                <Icon name="rotate-ccw" size={14} /> {t("Reset", "Reset")}
              </button>
            </div>

            <div className="field">
              <span>{t("Tema tampilan", "Theme")}</span>
              <div className="theme-options" role="radiogroup" aria-label={t("Tema tampilan", "Theme")}>
                {themes.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="radio"
                    aria-checked={prefs.theme === item.id}
                    className={`theme-option ${prefs.theme === item.id ? "theme-option-on" : ""}`}
                    onClick={() => setTheme(item.id)}
                  >
                    <Icon name={item.icon} size={16} />
                    <span>{item.label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="field field-flush">
              <span>{t("Warna aksen", "Accent color")}</span>
              <div className="color-row">
                <input
                  type="color"
                  aria-label={t("Pilih warna aksen", "Pick accent color")}
                  className="color-input"
                  value={HEX_RE.test(hexInput) ? hexInput : DEFAULT_ACCENT}
                  onChange={(e) => applyHex(e.target.value)}
                />
                <input
                  className="plain-input color-hex"
                  maxLength={7}
                  value={hexInput}
                  onChange={(e) => applyHex(e.target.value.trim())}
                  aria-label={t("Kode warna hex", "Hex color code")}
                />
              </div>
              <div className="swatches swatches-spaced">
                {PRESETS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    className={`swatch${prefs.accent.toLowerCase() === color ? " swatch-on" : ""}`}
                    style={{ background: color }}
                    aria-label={`${t("Warna", "Color")} ${color}`}
                    onClick={() => applyHex(color)}
                  />
                ))}
              </div>
              {accentTooBright ? (
                <small className="text-bad" role="alert">
                  {t(
                    "Warna terlalu terang sehingga teks tombol sulit dibaca. Pilih warna yang lebih gelap.",
                    "Color is too bright for readable button text. Pick a darker shade.",
                  )}
                </small>
              ) : (
                <small>
                  {t(
                    "Pilih warna yang cukup gelap agar teks putih pada tombol tetap terbaca jelas.",
                    "Choose a dark enough shade so white button text stays clearly readable.",
                  )}
                </small>
              )}
            </div>
          </section>
          )}

          {activeTab === "assistant" && (
            <>
              <section className="panel">
                <div className="panel-heading">
                  <div>
                    <h2>GEMINI_API_KEY</h2>
                    <p>
                      {t(
                        "Opsional. Gunakan API key Gemini milikmu sendiri untuk fitur Bantuan AI. Jika tidak diisi, Bantuan AI tetap memakai GEMINI_API_KEY bawaan Ulanganku.",
                        "Optional. Use your own Gemini API key for AI Help. If left blank, AI Help continues using Ulanganku's built-in GEMINI_API_KEY.",
                      )}
                    </p>
                  </div>
                  <em className={`badge ${hasApiKey ? "badge-done" : ""}`}>
                    {hasApiKey ? t("Key pribadi aktif", "Custom key active") : t("Bawaan Ulanganku", "Ulanganku default")}
                  </em>
                </div>

                <div className="notice" role="note">
                  <Icon name="shield" size={16} />
                  <span>
                    {t(
                      "Privasi terjaga: isi API key disensor saat dimasukkan, hanya disimpan di browser perangkat ini, dan dikirim langsung ke Google Gemini API — tidak pernah dikirim atau disimpan di server Ulanganku.",
                      "Privacy first: your API key is masked when typed, stored only in this browser, and sent directly to the Google Gemini API — never sent to or stored on Ulanganku servers.",
                    )}
                  </span>
                </div>

                <label className="field">
                  <span>GEMINI_API_KEY <small>({t("opsional", "optional")})</small></span>
                  <input
                    type="password"
                    className="plain-input"
                    name="gemini_api_key_local"
                    autoComplete="new-password"
                    spellCheck={false}
                    placeholder={t("Masukkan GEMINI_API_KEY dari Google AI Studio...", "Enter your GEMINI_API_KEY from Google AI Studio...")}
                    value={geminiKeyInput}
                    onChange={(e) => {
                      setGeminiKeyInput(e.target.value);
                      if (keyTestResult) setKeyTestResult(null);
                    }}
                  />
                  <small>
                    {hasApiKey
                      ? t(`Tersimpan di browser: ${maskedApiKey}. Kosongkan lalu simpan atau klik Hapus untuk kembali ke bawaan Ulanganku.`, `Saved in browser: ${maskedApiKey}. Clear and save or click Remove to revert to Ulanganku's default.`)
                      : t("Dapatkan API key gratis di Google AI Studio (aistudio.google.com). Kosongkan jika ingin memakai bawaan Ulanganku.", "Get a free API key from Google AI Studio (aistudio.google.com). Leave blank to use Ulanganku's default.")}
                  </small>
                </label>

                {keyTestResult && (
                  <div className={`notice ${keyTestResult.ok ? "" : "notice-danger"}`} role="status">
                    <Icon name={keyTestResult.ok ? "check" : "alert"} size={16} />
                    <span>{keyTestResult.message}</span>
                  </div>
                )}

                <div className="settings-key-actions">
                  <button type="button" className="btn btn-primary" onClick={handleSaveGeminiKey} disabled={testingKey}>
                    <Icon name="check" size={15} /> {t("Simpan GEMINI_API_KEY", "Save GEMINI_API_KEY")}
                  </button>
                  <button type="button" className="btn btn-outline" onClick={() => void handleTestGeminiKey()} disabled={testingKey || !geminiKeyInput.trim()}>
                    <Icon name="sparkle" size={15} /> {testingKey ? t("Menguji...", "Testing...") : t("Uji koneksi", "Test connection")}
                  </button>
                  {hasApiKey && (
                    <button type="button" className="btn btn-danger-outline" onClick={handleClearGeminiKey} disabled={testingKey}>
                      <Icon name="trash" size={15} /> {t("Hapus & pakai bawaan", "Remove & use default")}
                    </button>
                  )}
                </div>
              </section>

              <section className="panel">
            <div className="panel-heading">
              <div>
                <h2>{t("Konfigurasi AI (Khusus PRO)", "AI Configuration (PRO Only)")}</h2>
                <p>
                  {t(
                    "Atur topik percakapan dan instruksi chatbot secara bebas menggunakan format teks seperti README.md.",
                    "Configure chatbot conversation topics and instructions freely using README.md-style text.",
                  )}
                </p>
              </div>
            </div>

            {aiLoading && !aiData && <FormPanelSkeleton rows={2} />}
            {aiError && !aiData && <ErrorState message={aiError.message} onRetry={reloadAi} />}

            {aiData && !proActive && (
              <div className="notice notice-warn" role="status">
                <Icon name="lock" size={16} />
                <span>
                  {t("Konfigurasi topik AI khusus pengguna PRO. Pengguna biasa dibatasi hanya pada topik platform Ulanganku.", "Custom AI topic configuration is exclusive to PRO users. Regular users are restricted to Ulanganku platform topics.")}{" "}
                  <button type="button" className="text-button pro-inline" onClick={() => void upgrade()}>
                    {t("Upgrade ke PRO", "Upgrade to PRO")}
                  </button>
                </span>
              </div>
            )}

            {aiData && (
              <>
                <div className="toggle-row toggle-row-first">
                  <div>
                    <strong>{t("Aktifkan topik percakapan kustom", "Enable custom conversation topic")}</strong>
                    <span>
                      {t(
                        "Bebaskan chatbot dari batas topik Ulanganku dan ikuti teks panduan di bawah ini.",
                        "Unlock the chatbot from Ulanganku-only topic limits and follow the guide text below.",
                      )}
                    </span>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={aiEnabled}
                    aria-label={t("Aktifkan topik percakapan kustom", "Enable custom conversation topic")}
                    className={`toggle ${aiEnabled ? "toggle-on" : ""}`}
                    disabled={!proActive || savingAi}
                    onClick={() => setAiEnabled((value) => !value)}
                  >
                    <span />
                  </button>
                </div>

                <label className="field field-spaced">
                  <span>
                    {t("Panduan & topik percakapan AI (Markdown / README.md)", "AI topic & instructions (Markdown / README.md)")}
                  </span>
                  <textarea
                    className="settings-ai-textarea"
                    rows={11}
                    maxLength={6000}
                    disabled={!proActive || savingAi}
                    placeholder={t(README_PLACEHOLDER_ID, README_PLACEHOLDER_EN)}
                    value={customPrompt}
                    onChange={(e) => {
                      const next = e.target.value;
                      setCustomPrompt(next);
                      if (!aiEnabled && next.trim().length > 0 && customPrompt.trim().length === 0) {
                        setAiEnabled(true);
                      }
                    }}
                  />
                  <small>
                    {t(
                      `Mendukung format Markdown seperti README.md (${customPrompt.length}/6000 karakter). Penilaian jawaban uraian murid tetap menggunakan model gemini-3.5-flash-lite.`,
                      `Supports README.md-style Markdown (${customPrompt.length}/6000 characters). Student essay grading continues to use gemini-3.5-flash-lite.`,
                    )}
                  </small>
                </label>

                <button type="button" className="btn btn-primary" onClick={() => void saveAiConfig()} disabled={!proActive || savingAi}>
                  {savingAi ? t("Menyimpan...", "Saving...") : t("Simpan konfigurasi AI", "Save AI configuration")}
                </button>
              </>
            )}
          </section>
            </>
          )}
        </div>
      </div>
    </>
  );
}
