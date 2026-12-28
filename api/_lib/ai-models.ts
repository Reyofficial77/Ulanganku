import catalog from "../../data/ai-model-pricing.json" with { type: "json" };
import { HttpError } from "./http.js";

export type AiModel = (typeof catalog.models)[number];
export const AI_CONTEXT_LIMIT = catalog.applicationContextLimitTokens;
export const AI_MODELS = catalog.models;
export const DEFAULT_AI_MODEL = "nvidia/nemotron-3.5-super-vl:free";
export const ANALYSIS_MODEL = DEFAULT_AI_MODEL;

export function modelForUser(id: unknown, pro: boolean): AiModel {
  const model = AI_MODELS.find((m) => m.model === (id ?? DEFAULT_AI_MODEL));
  if (!model || (!pro && model.tier !== "free_and_pro")) throw new HttpError(403, "Model tidak tersedia untuk akun ini.");
  if (model.pricingStatus === "unverified_model_not_in_live_catalog") throw new HttpError(503, "Model ini belum terverifikasi pada penyedia.");
  return model;
}

export function publicModels(pro: boolean) {
  return AI_MODELS.filter((m) => pro || m.tier === "free_and_pro").map((m) => ({
    id: m.model, provider: m.provider, inputModalities: m.inputModalities,
    available: m.pricingStatus !== "unverified_model_not_in_live_catalog" && Boolean(providerKey(m.provider)),
  }));
}

function providerKey(provider: string) {
  const env: Record<string,string> = { openrouter: "OPENROUTER_API_KEY", coarena: "COARENA_API_KEY", "100milionseek": "MILLIONSEEK_API_KEY" };
  return process.env[env[provider]]?.trim();
}

export function providerConfig(provider: string) {
  const urls: Record<string,string> = { openrouter: "https://openrouter.ai/api/v1", coarena: "https://coarena.ai/api/v1", "100milionseek": "https://100milionseek.top/v1" };
  const key = providerKey(provider);
  if (!key || !urls[provider]) throw new HttpError(503, "API penyedia model belum dikonfigurasi.");
  return { key, url: urls[provider] };
}

export function modelRates(model: AiModel) {
  const rates = model.totalWithServiceFeeUsdPerMillion;
  if (!rates || !Number.isFinite(rates.input) || !Number.isFinite(rates.output)) throw new HttpError(503, "Tarif model belum tersedia.");
  return rates;
}

export async function completeModel(model: AiModel, messages: unknown[], maxTokens: number) {
  const { key, url } = providerConfig(model.provider);
  const response = await fetch(url + "/chat/completions", {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + key },
    body: JSON.stringify({ model: model.model, messages, max_tokens: maxTokens, stream: false }),
    signal: AbortSignal.timeout(60000),
  });
  if (!response.ok) throw new HttpError(502, "Penyedia model gagal merespons.");
  const data: any = await response.json();
  const input = data.usage?.prompt_tokens, output = data.usage?.completion_tokens;
  if (!Number.isSafeInteger(input) || input < 0 || !Number.isSafeInteger(output) || output < 0)
    throw new HttpError(502, "Metadata token tidak tersedia. Transaksi perlu diperiksa.");
  const answer = data.choices?.[0]?.message?.content;
  if (typeof answer !== "string" || !answer.trim()) throw new HttpError(502, "Model tidak mengembalikan jawaban.");
  return { answer: answer.trim(), input: input as number, output: output as number };
}
