export type DiscountRule = { plan_code: string; label: string; kind: string; amount: number | string };

export function applyProDiscount(basePrice: number, planCode: string, rules: DiscountRule[]) {
  const rule = rules.find((r) => r.plan_code === planCode) ?? rules.find((r) => r.plan_code === "all");
  const amount = Number(rule?.amount);
  if (!rule || !Number.isSafeInteger(amount) || amount <= 0 ||
      (rule.kind !== "percent" && rule.kind !== "fixed") || (rule.kind === "percent" && amount >= 100)) {
    return { priceIdr: basePrice, basePriceIdr: basePrice, discountAmountIdr: 0, discountLabel: null };
  }
  const raw = rule.kind === "percent" ? Math.round(basePrice * amount / 100) : amount;
  const discount = Math.min(Math.max(0, basePrice - 1), raw);
  return { priceIdr: basePrice - discount, basePriceIdr: basePrice,
    discountAmountIdr: discount, discountLabel: discount ? rule.label || "Promo PRO" : null };
}
