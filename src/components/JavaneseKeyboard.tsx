import { useEffect, useMemo, useState, type RefObject } from "react";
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
};

type SandhanganKind = "vowel" | "panyigeg" | "wyanjana" | "pangkon";

type SandhanganDef = {
  insert: string;
  label: string;
  kind: SandhanganKind;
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

const NGLEGENA_SET = new Set(NGLEGENA_KEYS.map((k) => k.insert));
const VOWEL_SIGNS = ["ꦺꦴ", "ꦶ", "ꦸ", "ꦺ", "ꦼ", "ꦽ"];
const PANYIGEG_SIGNS = ["ꦃ", "ꦁ", "ꦂ"];
const WYANJANA_SIGNS = ["ꦿ", "ꦾ"];
const PANGKON = "꧀";

const SANDHANGAN_KEYS: SandhanganDef[] = [
  { insert: "ꦶ", label: "wulu (i)", kind: "vowel" },
  { insert: "ꦸ", label: "suku (u)", kind: "vowel" },
  { insert: "ꦺ", label: "taling (é)", kind: "vowel" },
  { insert: "ꦼ", label: "pepet (ê)", kind: "vowel" },
  { insert: "ꦺꦴ", label: "taling tarung (o)", kind: "vowel" },
  { insert: "ꦃ", label: "wignyan (-h)", kind: "panyigeg" },
  { insert: "ꦁ", label: "cecak (-ng)", kind: "panyigeg" },
  { insert: "ꦂ", label: "layar (-r)", kind: "panyigeg" },
  { insert: "ꦿ", label: "cakra (-ra)", kind: "wyanjana" },
  { insert: "ꦽ", label: "keret (-rê)", kind: "vowel" },
  { insert: "ꦾ", label: "pengkal (-ya)", kind: "wyanjana" },
  { insert: PANGKON, label: "pangkon", kind: "pangkon", accent: true },
];

const PUNCTUATION_KEYS: KeyDef[] = [
  { glyph: "꧋", insert: "꧋", label: "adeg-adeg" },
  { glyph: "꧈", insert: "꧈", label: "koma" },
  { glyph: "꧉", insert: "꧉", label: "titik" },
];

type SyllableState = {
  baseChar: string | null;
  wyanjana: string;
  vowelRange: { start: number; end: number } | null;
  panyigegRange: { start: number; end: number } | null;
  endsWithPangkon: boolean;
  syllableWithoutPanyigeg: string;
  baseForVowel: string;
  canAttachSandhangan: boolean;
  canAttachPasangan: boolean;
};

function matchTrailing(str: string, end: number, candidates: string[]): string | null {
  for (const token of candidates) {
    if (end >= token.length && str.slice(end - token.length, end) === token) {
      return token;
    }
  }
  return null;
}

function analyzeBeforeCursor(before: string): SyllableState {
  const empty: SyllableState = {
    baseChar: null,
    wyanjana: "",
    vowelRange: null,
    panyigegRange: null,
    endsWithPangkon: false,
    syllableWithoutPanyigeg: "",
    baseForVowel: "",
    canAttachSandhangan: false,
    canAttachPasangan: false,
  };
  if (!before) return empty;

  let pos = before.length;
  let endsWithPangkon = false;

  if (before.endsWith(PANGKON)) {
    endsWithPangkon = true;
    pos -= PANGKON.length;
    const prevConsonant = matchTrailing(before, pos, Array.from(NGLEGENA_SET));
    if (!prevConsonant) return empty;
    return {
      ...empty,
      baseChar: prevConsonant,
      endsWithPangkon: true,
      canAttachPasangan: true,
    };
  }

  let panyigegRange: { start: number; end: number } | null = null;
  const panyigeg = matchTrailing(before, pos, PANYIGEG_SIGNS);
  if (panyigeg) {
    panyigegRange = { start: pos - panyigeg.length, end: pos };
    pos -= panyigeg.length;
  }

  let vowelRange: { start: number; end: number } | null = null;
  const vowel = matchTrailing(before, pos, VOWEL_SIGNS);
  if (vowel) {
    vowelRange = { start: pos - vowel.length, end: pos };
    pos -= vowel.length;
  }

  const wyanjana = matchTrailing(before, pos, WYANJANA_SIGNS) ?? "";
  if (wyanjana) pos -= wyanjana.length;

  const baseChar = matchTrailing(before, pos, Array.from(NGLEGENA_SET));
  if (!baseChar) return empty;

  const syllableStart = pos - baseChar.length;
  const syllableEndNoPanyigeg = panyigegRange ? panyigegRange.start : before.length;
  const syllableWithoutPanyigeg = before.slice(syllableStart, syllableEndNoPanyigeg);
  const baseForVowel = `${baseChar}${wyanjana}`;

  return {
    baseChar,
    wyanjana,
    vowelRange,
    panyigegRange,
    endsWithPangkon: false,
    syllableWithoutPanyigeg,
    baseForVowel,
    canAttachSandhangan: true,
    canAttachPasangan: !vowelRange && !panyigegRange && !wyanjana,
  };
}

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
  const [mode, setMode] = useState<"aksara" | "pasangan">("aksara");
  const [cursorPos, setCursorPos] = useState(value.length);

  useEffect(() => {
    if (typeof document === "undefined") return;
    if (document.getElementById(NOTO_JAVANESE_LINK_ID)) return;
    const link = document.createElement("link");
    link.id = NOTO_JAVANESE_LINK_ID;
    link.rel = "stylesheet";
    link.href = NOTO_JAVANESE_HREF;
    document.head.appendChild(link);
  }, []);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) {
      setCursorPos(value.length);
      return;
    }
    const sync = () => {
      const pos = el.selectionStart ?? value.length;
      setCursorPos(Math.min(pos, value.length));
    };
    sync();
    el.addEventListener("keyup", sync);
    el.addEventListener("mouseup", sync);
    el.addEventListener("select", sync);
    el.addEventListener("focus", sync);
    return () => {
      el.removeEventListener("keyup", sync);
      el.removeEventListener("mouseup", sync);
      el.removeEventListener("select", sync);
      el.removeEventListener("focus", sync);
    };
  }, [inputRef, value, open]);

  const effectiveCursor = Math.min(cursorPos, value.length);
  const syllable = useMemo(() => analyzeBeforeCursor(value.slice(0, effectiveCursor)), [value, effectiveCursor]);

  useEffect(() => {
    if (mode === "pasangan" && !syllable.canAttachPasangan) {
      setMode("aksara");
    }
  }, [mode, syllable.canAttachPasangan]);

  function restoreCaret(pos: number) {
    setCursorPos(pos);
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

  function replaceRange(start: number, end: number, chars: string) {
    if (disabled) return;
    const before = value.slice(0, start);
    const after = value.slice(end);
    const remaining = maxLength - (before.length + after.length);
    if (remaining <= 0) return;
    const clipped = chars.slice(0, remaining);
    const next = `${before}${clipped}${after}`;
    onChange(next);
    restoreCaret(start + clipped.length);
  }

  function insertAtCursor(chars: string) {
    const el = inputRef.current;
    const start = el?.selectionStart ?? effectiveCursor;
    const end = el?.selectionEnd ?? effectiveCursor;
    replaceRange(start, end, chars);
  }

  function handleNglegenaOrPasangan(item: KeyDef) {
    if (disabled) return;
    if (mode === "pasangan" && syllable.canAttachPasangan) {
      const chars = syllable.endsWithPangkon ? item.insert : `${PANGKON}${item.insert}`;
      insertAtCursor(chars);
      setMode("aksara");
      return;
    }
    insertAtCursor(item.insert);
  }

  function handleSandhangan(item: SandhanganDef) {
    if (disabled || !syllable.canAttachSandhangan) return;
    const el = inputRef.current;
    const start = el?.selectionStart ?? effectiveCursor;
    const end = el?.selectionEnd ?? effectiveCursor;
    if (start !== end) return;

    if (item.kind === "vowel") {
      if (syllable.panyigegRange) return;
      if (syllable.vowelRange) {
        replaceRange(syllable.vowelRange.start, syllable.vowelRange.end, item.insert);
        return;
      }
    } else if (item.kind === "panyigeg") {
      if (syllable.panyigegRange) {
        replaceRange(syllable.panyigegRange.start, syllable.panyigegRange.end, item.insert);
        return;
      }
    } else if (item.kind === "pangkon" || item.kind === "wyanjana") {
      if (syllable.panyigegRange || syllable.vowelRange) return;
    }

    replaceRange(start, end, item.insert);
  }

  function backspace() {
    if (disabled || !value) return;
    const el = inputRef.current;
    const start = el?.selectionStart ?? effectiveCursor;
    const end = el?.selectionEnd ?? effectiveCursor;
    if (start !== end) {
      replaceRange(start, end, "");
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

  function sandhanganDisabled(item: SandhanganDef): boolean {
    if (disabled || !syllable.canAttachSandhangan) return true;
    if (item.kind === "panyigeg") return false;
    if (syllable.panyigegRange) return true;
    if (item.kind === "pangkon" || item.kind === "wyanjana") {
      return Boolean(syllable.vowelRange) || (item.kind === "wyanjana" && Boolean(syllable.wyanjana));
    }
    return false;
  }

  function sandhanganGlyph(item: SandhanganDef): string {
    if (!syllable.canAttachSandhangan) return `◌${item.insert}`;
    if (item.kind === "panyigeg") return `${syllable.syllableWithoutPanyigeg}${item.insert}`;
    if (item.kind === "pangkon") return `${syllable.baseChar}${item.insert}`;
    if (item.kind === "wyanjana") return `${syllable.baseChar}${item.insert}`;
    return `${syllable.baseForVowel}${item.insert}`;
  }

  const pasanganPrefix = syllable.baseChar ? `${syllable.baseChar}${PANGKON}` : `◌${PANGKON}`;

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
            <div className="java-kbd-heading-row">
              <div className="java-kbd-tabs" role="tablist" aria-label={t("Mode aksara", "Script mode")}>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === "aksara"}
                  className={`java-kbd-tab ${mode === "aksara" ? "java-kbd-tab-on" : ""}`}
                  disabled={disabled}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setMode("aksara")}
                >
                  {t("Aksara (ꦲ–ꦔ)", "Base (ꦲ–ꦔ)")}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === "pasangan"}
                  className={`java-kbd-tab ${mode === "pasangan" ? "java-kbd-tab-on" : ""}`}
                  disabled={disabled || !syllable.canAttachPasangan}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setMode((prev) => (prev === "pasangan" ? "aksara" : "pasangan"))}
                  title={t("Sambung dengan pasangan aksara berikutnya", "Attach consonant conjunct (pasangan)")}
                >
                  + {t("Pasangan", "Pasangan")} {syllable.canAttachPasangan ? `(${pasanganPrefix}…)` : ""}
                </button>
              </div>
              {!syllable.canAttachPasangan && !syllable.canAttachSandhangan && (
                <span className="java-kbd-status">{t("Pilih aksara dulu", "Pick a letter first")}</span>
              )}
            </div>

            <div className="java-kbd-grid">
              {NGLEGENA_KEYS.map((item) => {
                const isPasangan = mode === "pasangan" && syllable.canAttachPasangan;
                const glyph = isPasangan ? `${pasanganPrefix}${item.insert}` : item.glyph;
                const label = isPasangan ? `pas. ${item.label}` : item.label;
                return (
                  <button
                    key={item.glyph}
                    type="button"
                    className={`java-kbd-key ${isPasangan ? "java-kbd-key-pasangan" : ""}`}
                    disabled={disabled}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handleNglegenaOrPasangan(item)}
                    title={`${glyph} (${label})`}
                  >
                    <span className="java-kbd-key-glyph">{glyph}</span>
                    <span className="java-kbd-key-label">{label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="java-kbd-section">
            <div className="java-kbd-heading-row">
              <div className="java-kbd-heading">{t("Sandhangan & Pangkon", "Vowel Signs & Pangkon")}</div>
              {!syllable.canAttachSandhangan && (
                <span className="java-kbd-status">
                  {syllable.endsWithPangkon
                    ? t("Pilih + Pasangan di atas atau spasi", "Choose + Pasangan above or space")
                    : t("Ketik aksara di atas dulu", "Tap a base letter above first")}
                </span>
              )}
            </div>
            <div className="java-kbd-grid java-kbd-grid-sandhangan">
              {SANDHANGAN_KEYS.map((item) => {
                const isOff = sandhanganDisabled(item);
                const glyph = sandhanganGlyph(item);
                return (
                  <button
                    key={item.label}
                    type="button"
                    className={`java-kbd-key ${item.accent ? "java-kbd-key-accent" : ""}`}
                    disabled={isOff}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handleSandhangan(item)}
                    title={`${glyph} · ${item.label}`}
                  >
                    <span className="java-kbd-key-glyph">{glyph}</span>
                    <span className="java-kbd-key-label">{item.label}</span>
                  </button>
                );
              })}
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
                onClick={() => insertAtCursor(item.insert)}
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
              onClick={() => insertAtCursor(" ")}
            >
              <span className="java-kbd-key-label">{t("Spasi", "Space")}</span>
            </button>
            {multiline && (
              <button
                type="button"
                className="java-kbd-key java-kbd-key-ctl"
                disabled={disabled}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => insertAtCursor("\n")}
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
        </div>
      )}
    </div>
  );
}
