import { useEffect, useState, type RefObject } from "react";
import { usePreferences } from "../lib/preferences";

const NOTO_JAVANESE_LINK_ID = "ulanganku-noto-javanese";
const NOTO_JAVANESE_HREF = "https://fonts.googleapis.com/css2?family=Noto+Sans+Javanese:wght@400;600;700&display=swap";

export function hasJavanesePrompt(text: string): boolean {
  return /aksara\s+jawa|hanacaraka|carakan|[\uA980-\uA9DF]/i.test(text);
}

type KeyDef = {
  glyph: string;
  insert: string;
  label: string;
  accent?: boolean;
};

const NGLEGENA_KEYS: KeyDef[] = [
  { glyph: "ꦲ", insert: "ꦲ", label: "ha" },
  { glyph: "ꦤ", insert: "ꦤ", label: "na" },
  { glyph: "ꦕ", insert: "ꦕ", label: "ca" },
  { glyph: "ꦫ", insert: "ꦫ", label: "ra" },
  { glyph: "ꦏ", insert: "ꦏ", label: "ka" },
  { glyph: "ꦢ", insert: "ꦢ", label: "da" },
  { glyph: "ꦠ", insert: "ꦠ", label: "ta" },
  { glyph: "ꦱ", insert: "ꦱ", label: "sa" },
  { glyph: "ꦮ", insert: "ꦮ", label: "wa" },
  { glyph: "ꦭ", insert: "ꦭ", label: "la" },
  { glyph: "ꦥ", insert: "ꦥ", label: "pa" },
  { glyph: "ꦝ", insert: "ꦝ", label: "dha" },
  { glyph: "ꦗ", insert: "ꦗ", label: "ja" },
  { glyph: "ꦪ", insert: "ꦪ", label: "ya" },
  { glyph: "ꦚ", insert: "ꦚ", label: "nya" },
  { glyph: "ꦩ", insert: "ꦩ", label: "ma" },
  { glyph: "ꦒ", insert: "ꦒ", label: "ga" },
  { glyph: "ꦧ", insert: "ꦧ", label: "ba" },
  { glyph: "ꦛ", insert: "ꦛ", label: "tha" },
  { glyph: "ꦔ", insert: "ꦔ", label: "nga" },
];

const SANDHANGAN_KEYS: KeyDef[] = [
  { glyph: "◌ꦶ", insert: "ꦶ", label: "wulu (i)" },
  { glyph: "◌ꦸ", insert: "ꦸ", label: "suku (u)" },
  { glyph: "◌ꦺ", insert: "ꦺ", label: "taling (é)" },
  { glyph: "◌ꦼ", insert: "ꦼ", label: "pepet (ê)" },
  { glyph: "◌ꦺꦴ", insert: "ꦺꦴ", label: "taling tarung (o)" },
  { glyph: "◌ꦃ", insert: "ꦃ", label: "wignyan (-h)" },
  { glyph: "◌ꦁ", insert: "ꦁ", label: "cecak (-ng)" },
  { glyph: "◌ꦂ", insert: "ꦂ", label: "layar (-r)" },
  { glyph: "◌ꦿ", insert: "ꦿ", label: "cakra (-ra)" },
  { glyph: "◌ꦽ", insert: "ꦽ", label: "keret (-rê)" },
  { glyph: "◌ꦾ", insert: "ꦾ", label: "pengkal (-ya)" },
  { glyph: "◌꧀", insert: "꧀", label: "pangkon", accent: true },
];

const PUNCTUATION_KEYS: KeyDef[] = [
  { glyph: "꧋", insert: "꧋", label: "adeg-adeg" },
  { glyph: "꧈", insert: "꧈", label: "koma" },
  { glyph: "꧉", insert: "꧉", label: "titik" },
];

export default function JavaneseKeyboard({
  value,
  onChange,
  inputRef,
  multiline = false,
  maxLength,
  defaultOpen = false,
  disabled = false,
}: {
  value: string;
  onChange: (next: string) => void;
  inputRef: RefObject<HTMLTextAreaElement | HTMLInputElement | null>;
  multiline?: boolean;
  maxLength: number;
  defaultOpen?: boolean;
  disabled?: boolean;
}) {
  const { t } = usePreferences();
  const [open, setOpen] = useState(defaultOpen);

  useEffect(() => {
    if (typeof document === "undefined") return;
    if (document.getElementById(NOTO_JAVANESE_LINK_ID)) return;
    const link = document.createElement("link");
    link.id = NOTO_JAVANESE_LINK_ID;
    link.rel = "stylesheet";
    link.href = NOTO_JAVANESE_HREF;
    document.head.appendChild(link);
  }, []);

  function restoreCaret(pos: number) {
    window.requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      try {
        el.setSelectionRange(pos, pos);
      } catch {
        // Ignore selection errors on unsupported input elements.
      }
    });
  }

  function insertText(chars: string) {
    if (disabled) return;
    const el = inputRef.current;
    const start = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? value.length;
    const before = value.slice(0, start);
    const after = value.slice(end);
    const remaining = maxLength - (before.length + after.length);
    if (remaining <= 0) return;
    const clipped = chars.slice(0, remaining);
    const next = `${before}${clipped}${after}`;
    onChange(next);
    restoreCaret(start + clipped.length);
  }

  function backspace() {
    if (disabled || !value) return;
    const el = inputRef.current;
    const start = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? value.length;
    if (start !== end) {
      const next = `${value.slice(0, start)}${value.slice(end)}`;
      onChange(next);
      restoreCaret(start);
      return;
    }
    if (start <= 0) return;
    const codePoints = Array.from(value.slice(0, start));
    codePoints.pop();
    const updatedBefore = codePoints.join("");
    const next = `${updatedBefore}${value.slice(end)}`;
    onChange(next);
    restoreCaret(updatedBefore.length);
  }

  return (
    <div className="java-kbd">
      <button
        type="button"
        className="java-kbd-toggle"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((prev) => !prev)}
      >
        <span className="java-kbd-toggle-title">
          <span className="java-kbd-badge" aria-hidden="true">ꦲꦤ</span>
          <span>{t("Keyboard Aksara Jawa (ꦲꦤꦕꦫꦏ)", "Javanese Script Keyboard (ꦲꦤꦕꦫꦏ)")}</span>
        </span>
        <span className="java-kbd-toggle-action">{open ? t("Sembunyikan", "Hide") : t("Buka", "Open")}</span>
      </button>

      {open && (
        <div className="java-kbd-panel" role="group" aria-label={t("Keyboard virtual Aksara Jawa", "Javanese script virtual keyboard")}>
          <div className="java-kbd-section">
            <div className="java-kbd-heading">{t("Aksara Nglegena", "Base Letters (Nglegena)")}</div>
            <div className="java-kbd-grid">
              {NGLEGENA_KEYS.map((item) => (
                <button
                  key={item.glyph}
                  type="button"
                  className="java-kbd-key"
                  disabled={disabled}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => insertText(item.insert)}
                  title={`${item.glyph} (${item.label})`}
                >
                  <span className="java-kbd-key-glyph">{item.glyph}</span>
                  <span className="java-kbd-key-label">{item.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="java-kbd-section">
            <div className="java-kbd-heading">{t("Sandhangan & Pangkon / Pasangan", "Vowel Signs & Pangkon")}</div>
            <div className="java-kbd-grid java-kbd-grid-sandhangan">
              {SANDHANGAN_KEYS.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  className={`java-kbd-key ${item.accent ? "java-kbd-key-accent" : ""}`}
                  disabled={disabled}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => insertText(item.insert)}
                  title={item.label}
                >
                  <span className="java-kbd-key-glyph">{item.glyph}</span>
                  <span className="java-kbd-key-label">{item.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="java-kbd-controls">
            {PUNCTUATION_KEYS.map((item) => (
              <button
                key={item.label}
                type="button"
                className="java-kbd-key java-kbd-key-ctl"
                disabled={disabled}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => insertText(item.insert)}
                title={item.label}
              >
                <span className="java-kbd-key-glyph">{item.glyph}</span>
                <span className="java-kbd-key-label">{item.label}</span>
              </button>
            ))}
            <button
              type="button"
              className="java-kbd-key java-kbd-key-ctl java-kbd-key-wide"
              disabled={disabled}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => insertText(" ")}
            >
              <span className="java-kbd-key-label">{t("Spasi", "Space")}</span>
            </button>
            {multiline && (
              <button
                type="button"
                className="java-kbd-key java-kbd-key-ctl"
                disabled={disabled}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => insertText("\n")}
              >
                <span className="java-kbd-key-label">{t("Baris baru", "New line")}</span>
              </button>
            )}
            <button
              type="button"
              className="java-kbd-key java-kbd-key-ctl java-kbd-key-danger"
              disabled={disabled}
              onMouseDown={(e) => e.preventDefault()}
              onClick={backspace}
              aria-label={t("Hapus satu karakter", "Backspace")}
            >
              <span className="java-kbd-key-label">⌫ {t("Hapus", "Delete")}</span>
            </button>
          </div>

          <p className="java-kbd-tip">
            {t(
              "Tip pasangan: tekan Pangkon (◌꧀) sebelum aksara berikutnya, misal ꦥ + ◌꧀ + ꦱ → ꦥ꧀ꦱ.",
              "Conjunct tip: press Pangkon (◌꧀) before the next consonant, e.g. ꦥ + ◌꧀ + ꦱ → ꦥ꧀ꦱ.",
            )}
          </p>
        </div>
      )}
    </div>
  );
}
