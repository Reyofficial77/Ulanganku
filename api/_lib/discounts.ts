import { aiQuery } from "./ai-db.js";
import { applyProDiscount, type DiscountRule } from "./discount-math.js";
import { HttpError } from "./http.js";

export async function activeProDiscounts(): Promise<DiscountRule[]> {
  if (!process.env.AI_DATABASE_URL?.trim()) return [];
  return aiQuery<DiscountRule>(`SELECT plan_code,label,kind,amount FROM pro_discounts
    WHERE enabled AND (starts_at IS NULL OR starts_at<=now()) AND (ends_at IS NULL OR ends_at>now())`);
}

export function normalizePromoCode(value: unknown): string | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string") throw new HttpError(400, "Kode promo tidak valid.");
  const code = value.trim().toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9_-]{2,31}$/.test(code)) throw new HttpError(400, "Kode promo tidak valid.");
  return code;
}

export async function quoteProPlan<T extends { code: string; priceIdr: number }>(plan: T, input?: unknown) {
  const promoCode = normalizePromoCode(input);
  if (promoCode) {
    if (!process.env.AI_DATABASE_URL?.trim()) throw new HttpError(503, "Kode promo sedang tidak tersedia.");
    const [promo] = await aiQuery<DiscountRule>(`SELECT plan_code,kind,amount,code AS label FROM pro_promo_codes
      WHERE code=$1 AND enabled AND (plan_code='all' OR plan_code=$2)
        AND (starts_at IS NULL OR starts_at<=now()) AND (ends_at IS NULL OR ends_at>now())`, [promoCode, plan.code]);
    if (!promo) throw new HttpError(400, "Kode promo tidak valid, belum aktif, atau tidak berlaku untuk paket ini.");
    const result = applyProDiscount(plan.priceIdr, plan.code, [promo]);
    if (!result.discountAmountIdr) throw new HttpError(400, "Kode promo tidak dapat digunakan.");
    return { ...plan, ...result, promoCode };
  }
  return { ...plan, ...applyProDiscount(plan.priceIdr, plan.code, await activeProDiscounts()), promoCode: null };
}

export function verifyProQuote(expected: unknown, actual: number) {
  if (expected !== undefined && (!Number.isSafeInteger(expected) || expected !== actual)) {
    throw new HttpError(409, "Harga promo telah berubah. Muat ulang harga sebelum melanjutkan.");
  }
}
