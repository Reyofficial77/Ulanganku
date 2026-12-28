import AdPreference from "../../components/AdPreference";
import { useEffect, useRef, useState } from "react";
import { Icon } from "../../components/Icon";
import { FormPanelSkeleton } from "../../components/Skeleton";
import { ErrorState } from "../../components/ui";
import { api, type ProAiConfig } from "../../lib/api";
import { useApi, useTitle } from "../../lib/hooks";
import { DEFAULT_ACCENT, isAccentReadable, usePreferences, type ThemeMode } from "../../lib/preferences";
import { navigate, useLocation } from "../../lib/router";
import { maskApiKey, testUserGeminiApiKey, useUserGeminiApiKeys } from "../../lib/user-gemini";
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

function parseSettingsTab(search: string): SettingsTab {
  const q = (new URLSearchParams(search).get("tab") ?? "").toLowerCase();
  if (q === "asisten" || q === "assistant") return "assistant";
  if (q === "tampilan" || q === "appearance") return "appearance";
  const hash = typeof window !== "undefined" ? window.location.hash.replace(/^#/, "").toLowerCase() : "";
  return hash === "asisten" || hash === "assistant" ? "assistant" : "appearance";
}

export default function Settings() {
  const { prefs, setTheme, setAccent, resetAppearance, t } = usePreferences();
  useTitle(`${t("Pengaturan", "Settings")} - Ulanganku`, true);
  const { notify } = useShell();
  const { search } = useLocation();
  const [activeTab, setActiveTab] = useState<SettingsTab>(() => parseSettingsTab(search));

  useEffect(() => {
    setActiveTab(parseSettingsTab(search));
  }, [search]);

  function selectTab(nextTab: SettingsTab) {
    setActiveTab(nextTab);
    navigate(nextTab === "assistant" ? "/dashboard/pengaturan?tab=assistant" : "/dashboard/pengaturan", {
      replace: true,
      scroll: false,
    });
  }

  const { apiKeys: storedGeminiKeys, hasApiKey, saveApiKeys, clearApiKeys } = useUserGeminiApiKeys();
  const [geminiKeyInputs, setGeminiKeyInputs] = useState<string[]>(() =>
    storedGeminiKeys.length > 0 ? [...storedGeminiKeys] : [""],
  );
  const [testingKey, setTestingKey] = useState(false);
  const [testingKeyIndex, setTestingKeyIndex] = useState<number | null>(null);
  const [keyTestResult, setKeyTestResult] = useState<{ ok: boolean; message: string; index?: number } | null>(null);
  const geminiKeyRefs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    setGeminiKeyInputs((prev) => {
      const saved = storedGeminiKeys;
      const prevFilled = prev.map((value) => value.trim()).filter(Boolean);
      const savedMatches =
        prevFilled.length === saved.length && prevFilled.every((value, idx) => value === saved[idx]);
      if (savedMatches) return prev;
      return saved.length > 0 ? [...saved] : [""];
    });
  }, [storedGeminiKeys]);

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

  function upgrade() {
    navigate("/unlockpro");
  }

  function updateGeminiKeyInput(index: number, value: string) {
    setGeminiKeyInputs((prev) => prev.map((item, idx) => (idx === index ? value : item)));
    if (keyTestResult) setKeyTestResult(null);
  }

  function addGeminiKeyInput() {
    setGeminiKeyInputs((prev) => [...prev, ""]);
    window.setTimeout(() => {
      geminiKeyRefs.current[geminiKeyInputs.length]?.focus();
    }, 0);
  }

  function removeGeminiKeyInput(index: number) {
    setGeminiKeyInputs((prev) => {
      const next = prev.filter((_, idx) => idx !== index);
      return next.length > 0 ? next : [""];
    });
    if (keyTestResult) setKeyTestResult(null);
  }

  function handleSaveGeminiKeys() {
    const cleaned = geminiKeyInputs.map((value) => value.trim()).filter(Boolean);
    const unique = [...new Set(cleaned)];
    saveApiKeys(unique);
    setGeminiKeyInputs(unique.length > 0 ? unique : [""]);
    setKeyTestResult(null);
    if (unique.length > 0) {
      notify(
        unique.length > 1
          ? t(`${unique.length} API key disimpan secara lokal di browser.`, `${unique.length} API keys saved locally in your browser.`)
          : t("API key disimpan secara lokal di browser.", "API key saved locally in your browser."),
      );
    } else {
      notify(t("Semua API key dikosongkan. Bantuan AI kembali memakai bawaan Ulanganku.", "All API keys cleared. AI Help now uses Ulanganku's default key."));
    }
  }

  function handleClearGeminiKeys() {
    clearApiKeys();
    setGeminiKeyInputs([""]);
    setKeyTestResult(null);
    notify(t("Semua API key dihapus. Bantuan AI memakai bawaan Ulanganku.", "All API keys removed. AI Help now uses Ulanganku's default key."));
  }

  async function handleTestGeminiKey(index: number) {
    const candidate = (geminiKeyInputs[index] ?? "").trim();
    if (!candidate) {
      setKeyTestResult({
        ok: false,
        index,
        message: t("Masukkan API key terlebih dahulu.", "Please enter an API key first."),
      });
      return;
    }
    setTestingKey(true);
    setTestingKeyIndex(index);
    setKeyTestResult(null);
    try {
      const res = await testUserGeminiApiKey(candidate);
      setKeyTestResult({ ok: res.ok, index, message: res.message });
    } finally {
      setTestingKey(false);
      setTestingKeyIndex(null);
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
      <AdPreference />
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
              onClick={() => selectTab("appearance")}
            >
              <Icon name="sun" size={14} /> {t("Tampilan", "Appearance")}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "assistant"}
              className={activeTab === "assistant" ? "tab tab-on" : "tab"}
              onClick={() => selectTab("assistant")}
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
                    <h2>{t("Masukkan API Key", "Enter API Key")}</h2>
                    <p>
                      {t(
                        "Opsional. Tambahkan satu atau lebih API key Gemini milikmu sendiri untuk fitur Bantuan AI. Jika tidak diisi, Bantuan AI tetap memakai API key bawaan Ulanganku.",
                        "Optional. Add one or more of your own Gemini API keys for AI Help. If left blank, AI Help continues using Ulanganku's built-in API key.",
                      )}
                    </p>
                  </div>
                  <em className={`badge ${hasApiKey ? "badge-done" : ""}`}>
                    {hasApiKey
                        ? t(
                            storedGeminiKeys.length > 1 ? `${storedGeminiKeys.length} key pribadi aktif` : "Key pribadi aktif",
                            storedGeminiKeys.length > 1 ? `${storedGeminiKeys.length} custom keys active` : "Custom key active",
                          )
                        : t("Bawaan Ulanganku", "Ulanganku default")}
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

                <div className="field">
                  <span id="gemini-key-label">GEMINI_API_KEY <small>({t("opsional", "optional")})</small></span>
                  <div className="api-key-list" role="group" aria-labelledby="gemini-key-label">
                    {geminiKeyInputs.map((value, index) => (
                      <div className="api-key-row" key={index}>
                        <input
                          ref={(el) => {
                            geminiKeyRefs.current[index] = el;
                          }}
                          type="password"
                          className="plain-input"
                          name={`gemini_api_key_local_${index + 1}`}
                          autoComplete="new-password"
                          spellCheck={false}
                          aria-label={
                            index === 0
                              ? "GEMINI_API_KEY"
                              : t(`API key Gemini ${index + 1}`, `Gemini API key ${index + 1}`)
                          }
                          placeholder={
                            index === 0
                              ? t("Masukkan GEMINI_API_KEY dari Google AI Studio...", "Enter your GEMINI_API_KEY from Google AI Studio...")
                              : t(`Masukkan API key Gemini ${index + 1}...`, `Enter Gemini API key ${index + 1}...`)
                          }
                          value={value}
                          onChange={(e) => updateGeminiKeyInput(index, e.target.value)}
                        />
                        {index === 0 && (
                          <button
                            type="button"
                            className="btn btn-outline api-key-add-btn"
                            onClick={addGeminiKeyInput}
                            disabled={testingKey}
                            aria-label={t("Tambah API key lain", "Add another API key")}
                            title={t("Tambah API key lain", "Add another API key")}
                          >
                            <Icon name="plus" size={16} />
                          </button>
                        )}
                        {index > 0 && (
                          <button
                            type="button"
                            className="btn btn-outline api-key-add-btn"
                            onClick={() => removeGeminiKeyInput(index)}
                            disabled={testingKey}
                            aria-label={t(`Hapus API key ${index + 1}`, `Remove API key ${index + 1}`)}
                            title={t(`Hapus API key ${index + 1}`, `Remove API key ${index + 1}`)}
                          >
                            ×
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                  <small>
                    {hasApiKey
                      ? t(
                          `Tersimpan di browser: ${storedGeminiKeys.map(maskApiKey).join(", ")}. Kosongkan semua baris lalu simpan atau klik Hapus untuk kembali ke bawaan Ulanganku.`,
                          `Saved in browser: ${storedGeminiKeys.map(maskApiKey).join(", ")}. Clear all rows and save, or click Remove to revert to Ulanganku's default.`,
                        )
                      : t("Kosongkan jika ingin memakai bawaan Ulanganku. Klik + di kanan baris pertama untuk menambah API key lain.", "Leave blank to use Ulanganku's default. Click + on the right of the first row to add another API key.")}
                  </small>
                </div>

                <div className="notice api-key-guide" role="note">
                  <Icon name="help" size={16} />
                  <span>
                    <strong>{t("Cara mendapatkan API key:", "How to get an API key:")}</strong>{" "}
                    <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer">
                      {t("Buka Google AI Studio — halaman API keys", "Open Google AI Studio — API keys page")}
                    </a>{" "}
                    (aistudio.google.com/apikey).{" "}
                    {t(
                      "Langkah: (1) masuk dengan akun Google; (2) klik tombol “Create API key”; (3) pilih atau buat project, lalu salin key yang muncul; (4) tempel ke kolom di atas, lalu klik Simpan. API key dari AI Studio gratis untuk penggunaan standar.",
                      "Steps: (1) sign in with a Google account; (2) click “Create API key”; (3) pick or create a project, then copy the key shown; (4) paste it into the field above, then click Save. API keys from AI Studio are free for standard usage.",
                    )}
                  </span>
                </div>

                {keyTestResult && (
                  <div className={`notice ${keyTestResult.ok ? "" : "notice-danger"}`} role="status">
                    <Icon name={keyTestResult.ok ? "check" : "alert"} size={16} />
                    <span>{keyTestResult.message}</span>
                  </div>
                )}

                <div className="settings-key-actions">
                  <button type="button" className="btn btn-primary" onClick={handleSaveGeminiKeys} disabled={testingKey}>
                    <Icon name="check" size={15} /> {t("Simpan API Key", "Save API Key")}
                  </button>
                  {geminiKeyInputs.map((value, index) => (
                    <button
                      key={index}
                      type="button"
                      className="btn btn-outline"
                      onClick={() => void handleTestGeminiKey(index)}
                      disabled={testingKey || !value.trim()}
                    >
                      <Icon name="sparkle" size={15} />{" "}
                      {testingKey && testingKeyIndex === index
                        ? t("Menguji...", "Testing...")
                        : geminiKeyInputs.length > 1
                          ? t(`Uji key ${index + 1}`, `Test key ${index + 1}`)
                          : t("Uji koneksi", "Test connection")}
                    </button>
                  ))}
                  {hasApiKey && (
                    <button type="button" className="btn btn-danger-outline" onClick={handleClearGeminiKeys} disabled={testingKey}>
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
