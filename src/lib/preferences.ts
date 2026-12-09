import { useEffect, useState } from "react";

export type ThemeMode = "light" | "dark" | "system";
export type Language = "id" | "en";

export type UserPreferences = {
  theme: ThemeMode;
  accent: string;
  language: Language;
};

const STORAGE_KEY = "ulanganku_preferences";
export const DEFAULT_ACCENT = "#1b78c8";
const HEX_RE = /^#[0-9a-f]{6}$/i;

type Rgb = [number, number, number];

function hexToRgb(hex: string): Rgb {
  const clean = hex.replace("#", "");
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function rgbToHex([r, g, b]: Rgb): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return `#${[r, g, b].map((c) => clamp(c).toString(16).padStart(2, "0")).join("")}`;
}

function mixRgb(fg: Rgb, bg: Rgb, alpha: number): Rgb {
  return [
    Math.round(fg[0] * alpha + bg[0] * (1 - alpha)),
    Math.round(fg[1] * alpha + bg[1] * (1 - alpha)),
    Math.round(fg[2] * alpha + bg[2] * (1 - alpha)),
  ];
}

function relativeLuminance([r, g, b]: Rgb): number {
  const lin = [r, g, b].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

function contrastRatioRgb(a: Rgb, b: Rgb): number {
  const l1 = relativeLuminance(a);
  const l2 = relativeLuminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

export function contrastRatio(hexA: string, hexB: string): number {
  return contrastRatioRgb(hexToRgb(hexA), hexToRgb(hexB));
}

/** Memastikan warna aksen cukup kontras untuk teks putih tombol utama (WCAG AA >= 4.5:1). */
export function isAccentReadable(hex: string): boolean {
  return HEX_RE.test(hex) && contrastRatio(hex, "#ffffff") >= 4.5;
}

/** Menghasilkan warna teks aksen yang tetap kontras di atas --surface dan --brand-soft. */
export function computeBrandText(hex: string, theme: "light" | "dark"): string {
  if (!HEX_RE.test(hex)) return theme === "dark" ? "#6cb8f7" : "#155e9e";
  const base = hexToRgb(hex);
  if (theme === "light") {
    const black: Rgb = [0, 0, 0];
    const soft = mixRgb(base, [255, 255, 255], 0.13);
    for (let step = 0; step <= 80; step += 5) {
      const candidate = mixRgb(black, base, step / 100);
      if (contrastRatioRgb(candidate, soft) >= 5.0 && contrastRatioRgb(candidate, [255, 255, 255]) >= 5.0) {
        return rgbToHex(candidate);
      }
    }
    return "#0f1b2d";
  }
  const white: Rgb = [255, 255, 255];
  const surface: Rgb = [19, 28, 43];
  const soft = mixRgb(base, surface, 0.18);
  for (let step = 0; step <= 85; step += 5) {
    const candidate = mixRgb(white, base, step / 100);
    if (contrastRatioRgb(candidate, soft) >= 5.5 && contrastRatioRgb(candidate, surface) >= 5.5) {
      return rgbToHex(candidate);
    }
  }
  return "#e8eef7";
}

const DEFAULT_PREFS: UserPreferences = {
  theme: "light",
  accent: DEFAULT_ACCENT,
  language: "id",
};

const listeners = new Set<(prefs: UserPreferences) => void>();

function readStored(): UserPreferences {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    if (!raw || typeof raw !== "object") return DEFAULT_PREFS;
    const theme: ThemeMode = raw.theme === "dark" || raw.theme === "system" ? raw.theme : "light";
    const accent = typeof raw.accent === "string" && isAccentReadable(raw.accent) ? raw.accent.toLowerCase() : DEFAULT_ACCENT;
    const language: Language = raw.language === "en" ? "en" : "id";
    return { theme, accent, language };
  } catch {
    return DEFAULT_PREFS;
  }
}

let currentPrefs: UserPreferences = typeof window !== "undefined" ? readStored() : DEFAULT_PREFS;

export function resolveTheme(theme: ThemeMode): "light" | "dark" {
  if (theme === "dark") return "dark";
  if (theme === "light") return "light";
  if (typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: dark)").matches) return "dark";
  return "light";
}

export function applyPreferences(prefs: UserPreferences) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const resolved = resolveTheme(prefs.theme);
  root.dataset.theme = resolved;
  root.lang = prefs.language;

  const isCustom = prefs.accent.toLowerCase() !== DEFAULT_ACCENT && isAccentReadable(prefs.accent);
  if (isCustom) {
    const surface = resolved === "dark" ? "#131c2b" : "#ffffff";
    root.style.setProperty("--brand", prefs.accent);
    root.style.setProperty("--brand-text", computeBrandText(prefs.accent, resolved));
    root.style.setProperty("--brand-hover", `color-mix(in srgb, ${prefs.accent} 85%, black)`);
    root.style.setProperty("--brand-soft", `color-mix(in srgb, ${prefs.accent} ${resolved === "dark" ? "18%" : "13%"}, ${surface})`);
    root.style.setProperty("--brand-fill", prefs.accent);
  } else {
    root.style.removeProperty("--brand");
    root.style.removeProperty("--brand-text");
    root.style.removeProperty("--brand-hover");
    root.style.removeProperty("--brand-soft");
    root.style.removeProperty("--brand-fill");
  }

  const themeMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (themeMeta) {
    themeMeta.content = resolved === "dark" ? "#131c2b" : isCustom ? prefs.accent : "#4aa8ee";
  }
}

let initialized = false;

export function initPreferences() {
  if (typeof window === "undefined") return;
  currentPrefs = readStored();
  applyPreferences(currentPrefs);
  if (initialized) return;
  initialized = true;
  const media = window.matchMedia?.("(prefers-color-scheme: dark)");
  media?.addEventListener?.("change", () => {
    if (currentPrefs.theme === "system") applyPreferences(currentPrefs);
  });
}

export function updatePreferences(patch: Partial<UserPreferences>) {
  currentPrefs = {
    theme: patch.theme ?? currentPrefs.theme,
    accent: patch.accent && isAccentReadable(patch.accent) ? patch.accent.toLowerCase() : currentPrefs.accent,
    language: patch.language ?? currentPrefs.language,
  };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(currentPrefs));
  } catch { /* storage may be disabled */ }
  applyPreferences(currentPrefs);
  for (const listener of listeners) listener(currentPrefs);
}

export function getLanguage(): Language {
  return currentPrefs.language;
}

export function tr(idText: string, enText: string): string {
  return currentPrefs.language === "en" ? enText : idText;
}

export function usePreferences() {
  const [prefs, setPrefs] = useState<UserPreferences>(currentPrefs);

  useEffect(() => {
    listeners.add(setPrefs);
    return () => {
      listeners.delete(setPrefs);
    };
  }, []);

  const t = (idText: string, enText: string) => (prefs.language === "en" ? enText : idText);

  return {
    prefs,
    t,
    setTheme: (theme: ThemeMode) => updatePreferences({ theme }),
    setAccent: (accent: string) => updatePreferences({ accent }),
    setLanguage: (language: Language) => updatePreferences({ language }),
    resetAppearance: () => updatePreferences({ theme: "light", accent: DEFAULT_ACCENT }),
  };
}
