import { useEffect, useState } from "react";
import { tr } from "./preferences";

const STORAGE_KEY = "ulanganku_user_gemini_api_key";
const STORAGE_KEYS = "ulanganku_user_gemini_api_keys";
const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta";

const PREFERRED_USER_MODELS = [
  "gemini-2.5-flash",
  "gemini-2.5-flash-lite",
  "gemini-2.0-flash",
  "gemini-2.0-flash-lite",
  "gemini-1.5-flash",
];

const NON_TEXT_MODEL_RE = /-(tts|image|audio|live)|embedding|aqa|robotics|computer-use|deep-research|imagen|veo/i;

type KeyListener = (keys: string[]) => void;

const listeners = new Set<KeyListener>();

function normalizeKeys(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    if (typeof value !== "string") continue;
    const cleaned = value.trim();
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    result.push(cleaned);
  }
  return result;
}

function readStoredKeys(): string[] {
  try {
    const rawList = localStorage.getItem(STORAGE_KEYS);
    if (rawList) {
      const parsed = JSON.parse(rawList);
      const keys = normalizeKeys(parsed);
      if (keys.length > 0) return keys;
    }
    const legacy = (localStorage.getItem(STORAGE_KEY) ?? "").trim();
    return legacy ? [legacy] : [];
  } catch {
    return [];
  }
}

let cachedKeys: string[] = typeof window !== "undefined" ? readStoredKeys() : [];

function broadcastKeys() {
  for (const listener of listeners) listener(cachedKeys);
}

function persistKeys(keys: string[]) {
  cachedKeys = keys;
  try {
    if (keys.length > 0) {
      localStorage.setItem(STORAGE_KEYS, JSON.stringify(keys));
      localStorage.setItem(STORAGE_KEY, keys[0]);
    } else {
      localStorage.removeItem(STORAGE_KEYS);
      localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    /* storage may be disabled */
  }
  broadcastKeys();
}

export function getUserGeminiApiKeys(): string[] {
  return [...cachedKeys];
}

export function getUserGeminiApiKey(): string {
  return cachedKeys[0] ?? "";
}

export function setUserGeminiApiKeys(next: string[]) {
  persistKeys(normalizeKeys(next));
}

export function setUserGeminiApiKey(next: string) {
  persistKeys(normalizeKeys([next]));
}

export function clearUserGeminiApiKey() {
  persistKeys([]);
}

export function maskApiKey(key: string): string {
  const trimmed = key.trim();
  if (!trimmed) return "";
  if (trimmed.length <= 8) return "••••••••";
  return `${trimmed.slice(0, 4)}••••••••${trimmed.slice(-4)}`;
}

export function useUserGeminiApiKeys() {
  const [apiKeys, setApiKeys] = useState<string[]>(cachedKeys);

  useEffect(() => {
    listeners.add(setApiKeys);
    const onStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY || event.key === STORAGE_KEYS) {
        cachedKeys = readStoredKeys();
        setApiKeys(cachedKeys);
      }
    };
    window.addEventListener("storage", onStorage);
    return () => {
      listeners.delete(setApiKeys);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  return {
    apiKeys,
    hasApiKey: apiKeys.length > 0,
    maskedApiKeys: apiKeys.map(maskApiKey),
    saveApiKeys: setUserGeminiApiKeys,
    clearApiKeys: clearUserGeminiApiKey,
  };
}

export function useUserGeminiApiKey() {
  const { apiKeys, hasApiKey, saveApiKeys, clearApiKeys } = useUserGeminiApiKeys();
  const apiKey = apiKeys[0] ?? "";
  return {
    apiKey,
    hasApiKey,
    maskedApiKey: maskApiKey(apiKey),
    saveApiKey: (next: string) => saveApiKeys(normalizeKeys([next])),
    clearApiKey: clearApiKeys,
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
    return { ok: false, message: tr("Masukkan API key terlebih dahulu.", "Please enter an API key first.") };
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
      message: tr("Koneksi berhasil! API key siap digunakan di Bantuan AI.", "Connection succeeded! The API key is ready to use in AI Help."),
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
type ChatKeyRejectedError = Error & { userKeyRejected?: boolean };

export async function chatWithUserGeminiKey({
  apiKey,
  apiKeys,
  messages,
  files = [],
  preferredModel,
}: {
  apiKey: string;
  apiKeys?: string[];
  messages: DirectChatMessage[];
  files?: DirectChatFile[];
  preferredModel?: string;
}): Promise<{ reply: string; model: string }> {
  const candidateKeys = normalizeKeys([
    ...(apiKeys && apiKeys.length > 0 ? apiKeys : []),
    apiKey,
  ]);
  if (candidateKeys.length === 0) {
    throw new Error(tr("API key belum diisi.", "API key is not set."));
  }

  let lastKeyError: Error | null = null;
  for (const candidateKey of candidateKeys) {
    try {
      return await chatWithSingleUserGeminiKey({
        apiKey: candidateKey,
        messages,
        files,
        preferredModel,
      });
    } catch (err) {
      const error = err as ChatKeyRejectedError;
      lastKeyError = error;
      const retryable =
        error?.userKeyRejected === true ||
        /429|quota|rate|too many|5\d\d|temporar|timeout|fetch|network/i.test(error?.message ?? "");
      if (!retryable || candidateKey === candidateKeys[candidateKeys.length - 1]) {
        throw error;
      }
    }
  }
  throw lastKeyError ?? new Error(tr("API key belum diisi.", "API key is not set."));
}

async function chatWithSingleUserGeminiKey({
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
    throw new Error(tr("API key belum diisi.", "API key is not set."));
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
          const rejected = new Error(
            tr(
              `API key ditolak oleh Google (${apiMsg}). Periksa kembali key di Pengaturan > Asisten.`,
              `API key was rejected by Google (${apiMsg}). Check your key in Settings > Assistant.`,
            ),
          ) as ChatKeyRejectedError;
          rejected.userKeyRejected = true;
          throw rejected;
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
