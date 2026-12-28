import assert from "node:assert/strict";
import { applyProDiscount } from "../api/_lib/discount-math.ts";
const all = { plan_code: "all", label: "Promo", kind: "percent", amount: 10 };
const specific = { plan_code: "1_month", label: "Bulanan", kind: "fixed", amount: 5000 };
assert.deepEqual(applyProDiscount(30000, "1_month", [all, specific]), {
  priceIdr: 25000, basePriceIdr: 30000, discountAmountIdr: 5000, discountLabel: "Bulanan",
});
assert.equal(applyProDiscount(50000, "3_months", [all]).priceIdr, 45000);
assert.equal(applyProDiscount(30000, "1_month", [{ ...specific, amount: 999999 }]).priceIdr, 1);
assert.equal(applyProDiscount(30000, "1_month", [{ ...all, amount: 100 }]).priceIdr, 30000);
assert.equal(applyProDiscount(30000, "1_month", []).priceIdr, 30000);
console.log("PASS: discount pricing and precedence");
