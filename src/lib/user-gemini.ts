import { useEffect, useState } from "react";
import { tr } from "./preferences";

const STORAGE_KEY = "ulanganku_user_gemini_api_key";
const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta";

const PREFERRED_USER_MODELS = [
  "gemini-2.5-flash",
  "gemini-2.5-flash-lite",
  "gemini-2.0-flash",
  "gemini-2.0-flash-lite",
  "gemini-1.5-flash",
];

const NON_TEXT_MODEL_RE = /-(tts|image|audio|live)|embedding|aqa|robotics|computer-use|deep-research|imagen|veo/i;

const listeners = new Set<(key: string) => void>();

function readStoredKey(): string {
  try {
    return (localStorage.getItem(STORAGE_KEY) ?? "").trim();
  } catch {
    return "";
  }
}

let cachedKey = typeof window !== "undefined" ? readStoredKey() : "";

export function getUserGeminiApiKey(): string {
  return cachedKey;
}

export function setUserGeminiApiKey(next: string) {
  const cleaned = next.trim();
  cachedKey = cleaned;
  try {
    if (cleaned) localStorage.setItem(STORAGE_KEY, cleaned);
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* storage may be disabled */
  }
  for (const listener of listeners) listener(cachedKey);
}

export function clearUserGeminiApiKey() {
  setUserGeminiApiKey("");
}

export function maskApiKey(key: string): string {
  const trimmed = key.trim();
  if (!trimmed) return "";
  if (trimmed.length <= 8) return "••••••••";
  return `${trimmed.slice(0, 4)}••••••••${trimmed.slice(-4)}`;
}

export function useUserGeminiApiKey() {
  const [apiKey, setApiKey] = useState<string>(cachedKey);

  useEffect(() => {
    listeners.add(setApiKey);
    const onStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY) {
        cachedKey = readStoredKey();
        setApiKey(cachedKey);
      }
    };
    window.addEventListener("storage", onStorage);
    return () => {
      listeners.delete(setApiKey);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  return {
    apiKey,
    hasApiKey: apiKey.length > 0,
    maskedApiKey: maskApiKey(apiKey),
    saveApiKey: setUserGeminiApiKey,
    clearApiKey: clearUserGeminiApiKey,
  };
}

export type DirectChatMessage = {
  role: "user" | "assistant";
  content: string;
};

export type DirectChatFile = {
  name: string;
  mimeType: string;
  data: string;
};

const SYSTEM_INSTRUCTION =
  "Kamu adalah Asisten Ulanganku, asisten AI yang membantu guru dan pengguna platform Ulanganku (aplikasi pembuatan ulangan online). " +
  "Jawab dengan bahasa yang digunakan pengguna (Indonesia atau Inggris) secara jelas, ringkas, ramah, dan terstruktur dengan Markdown bila membantu. " +
  "Bantu pengguna terkait pembuatan soal, pengelolaan ulangan, analitik nilai, maupun pertanyaan edukasi lainnya.";

async function discoverUserModels(apiKey: string): Promise<string[]> {
  try {
    const response = await fetch(`${GEMINI_API_BASE}/models?pageSize=100`, {
      method: "GET",
      headers: { "x-goog-api-key": apiKey },
    });
    if (!response.ok) return [];
    const payload = await response.json().catch(() => null);
    const entries = Array.isArray(payload?.models) ? payload.models : [];
    const found: string[] = [];
    for (const entry of entries) {
      const name = typeof entry?.name === "string" ? entry.name.replace(/^models\//, "") : "";
      const methods = Array.isArray(entry?.supportedGenerationMethods) ? entry.supportedGenerationMethods : [];
      if (!name || !name.startsWith("gemini-")) continue;
      if (!methods.includes("generateContent")) continue;
      if (NON_TEXT_MODEL_RE.test(name)) continue;
      found.push(name);
    }
    return found;
  } catch {
    return [];
  }
}

export async function testUserGeminiApiKey(apiKey: string): Promise<{ ok: boolean; message: string; modelCount?: number }> {
  const cleaned = apiKey.trim();
  if (!cleaned) {
    return { ok: false, message: tr("Masukkan GEMINI_API_KEY terlebih dahulu.", "Please enter a GEMINI_API_KEY first.") };
  }
  try {
    const response = await fetch(`${GEMINI_API_BASE}/models?pageSize=20`, {
      method: "GET",
      headers: { "x-goog-api-key": cleaned },
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      const detail = payload?.error?.message || `HTTP ${response.status}`;
      return {
        ok: false,
        message: tr(`API key tidak valid atau ditolak Google Gemini (${detail}).`, `API key is invalid or rejected by Google Gemini (${detail}).`),
      };
    }
    const count = Array.isArray(payload?.models) ? payload.models.length : 0;
    return {
      ok: true,
      modelCount: count,
      message: tr("Koneksi berhasil! GEMINI_API_KEY siap digunakan di Bantuan AI.", "Connection succeeded! GEMINI_API_KEY is ready to use in AI Help."),
    };
  } catch {
    return {
      ok: false,
      message: tr("Gagal menghubungi Google Gemini API. Periksa koneksi internetmu.", "Failed to reach Google Gemini API. Please check your internet connection."),
    };
  }
}

function extractReplyText(payload: any): string {
  const parts = payload?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return "";
  return parts
    .map((part: any) => (typeof part?.text === "string" ? part.text : ""))
    .join("")
    .trim();
}

/**
 * Mengirim percakapan langsung dari browser ke Google Gemini API menggunakan API key milik user.
 * API key TIDAK PERNAH dikirim ke server Ulanganku.
 */
export async function chatWithUserGeminiKey({
  apiKey,
  messages,
  files = [],
  preferredModel,
}: {
  apiKey: string;
  messages: DirectChatMessage[];
  files?: DirectChatFile[];
  preferredModel?: string;
}): Promise<{ reply: string; model: string }> {
  const cleanedKey = apiKey.trim();
  if (!cleanedKey) {
    throw new Error(tr("GEMINI_API_KEY belum diisi.", "GEMINI_API_KEY is not set."));
  }

  const contents = messages.map((msg, index) => {
    const parts: ({ text: string } | { inlineData: { mimeType: string; data: string } })[] = [{ text: msg.content }];
    if (index === messages.length - 1 && files.length > 0) {
      for (const file of files) {
        parts.push({ inlineData: { mimeType: file.mimeType, data: file.data } });
      }
    }
    return {
      role: msg.role === "assistant" ? "model" : "user",
      parts,
    };
  });

  const body = JSON.stringify({
    systemInstruction: { parts: [{ text: SYSTEM_INSTRUCTION }] },
    contents,
    generationConfig: {
      temperature: 0.7,
      maxOutputTokens: 2048,
    },
  });

  const initialCandidates = Array.from(
    new Set([
      ...(preferredModel && /^gemini-/i.test(preferredModel) ? [preferredModel] : []),
      ...PREFERRED_USER_MODELS,
    ]),
  );

  let lastError = tr("Gagal mendapatkan jawaban dari Google Gemini API.", "Failed to get a response from Google Gemini API.");
  const tried = new Set<string>();

  async function tryModels(models: string[]) {
    for (const model of models) {
      if (tried.has(model)) continue;
      tried.add(model);
      const response = await fetch(`${GEMINI_API_BASE}/models/${encodeURIComponent(model)}:generateContent`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": cleanedKey,
        },
        body,
      });
      const payload = await response.json().catch(() => null);
      if (response.ok) {
        const reply = extractReplyText(payload);
        if (reply) return { reply, model };
        lastError = tr("Google Gemini tidak mengembalikan teks jawaban.", "Google Gemini did not return a text response.");
        continue;
      }

      const apiMsg = typeof payload?.error?.message === "string" ? payload.error.message : `HTTP ${response.status}`;
      if (response.status === 400 || response.status === 401 || response.status === 403) {
        if (/api key|permission|invalid|unauthorized|forbidden/i.test(apiMsg)) {
          throw new Error(
            tr(
              `GEMINI_API_KEY ditolak oleh Google (${apiMsg}). Periksa kembali key di Pengaturan > Asisten.`,
              `GEMINI_API_KEY was rejected by Google (${apiMsg}). Check your key in Settings > Assistant.`,
            ),
          );
        }
      }
      lastError = tr(`Google Gemini error (${model}): ${apiMsg}`, `Google Gemini error (${model}): ${apiMsg}`);
      // Coba model cadangan bila 404 (model tidak tersedia), 429 (kuota), atau 5xx.
      if (![404, 429, 500, 502, 503, 504].includes(response.status)) {
        throw new Error(lastError);
      }
    }
    return null;
  }

  const firstAttempt = await tryModels(initialCandidates);
  if (firstAttempt) return firstAttempt;

  // Jika semua model default gagal (mis. nama model berbeda), temukan model yang tersedia di akun Google user.
  const discovered = await discoverUserModels(cleanedKey);
  if (discovered.length > 0) {
    const secondAttempt = await tryModels(discovered.slice(0, 4));
    if (secondAttempt) return secondAttempt;
  }

  throw new Error(lastError);
}
