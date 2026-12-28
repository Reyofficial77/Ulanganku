import { useEffect, useRef, useState } from "react";
import { Brand, Icon } from "../components/Icon";
import PaymentWindow from "../components/PaymentWindow";
import { CheckoutSkeleton, PageSkeleton } from "../components/Skeleton";
import { useAuth } from "../lib/auth";
import { api, ApiError, type ProCheckoutInfo, type ProOrder, type ProPlanCode, type ProPlanOption } from "../lib/api";
import { formatDateShort, formatNumber } from "../lib/format";
import { useApi, useTitle } from "../lib/hooks";
import { usePreferences } from "../lib/preferences";
import { Link, navigate, useLocation } from "../lib/router";

type Method = "dana" | "gopay";

const METHOD_LABEL: Record<Method, string> = { dana: "DANA", gopay: "GoPay" };

const FALLBACK_PLANS: ProPlanOption[] = [
  { code: "1_month", label: "Pro 1 Bulan", labelEn: "Pro 1 Month", priceIdr: 30_000, durationDays: 30, isLifetime: false, tier: "individual", maxSeats: 1 },
  { code: "3_months", label: "Pro 3 Bulan", labelEn: "Pro 3 Months", priceIdr: 50_000, durationDays: 90, isLifetime: false, tier: "individual", maxSeats: 1 },
  { code: "lifetime", label: "Pro Selamanya", labelEn: "Pro Lifetime", priceIdr: 100_000, durationDays: null, isLifetime: true, tier: "individual", maxSeats: 1 },
  { code: "school_pro_starter_monthly", label: "School Pro Starter (Bulanan)", labelEn: "School Pro Starter (Monthly)", priceIdr: 130_000, durationDays: 30, isLifetime: false, tier: "school", billingCycle: "monthly", maxSeats: 15 },
  { code: "school_pro_starter_yearly", label: "School Pro Starter (Tahunan)", labelEn: "School Pro Starter (Yearly)", priceIdr: 1_250_000, durationDays: 365, isLifetime: false, tier: "school", billingCycle: "yearly", maxSeats: 15 },
  { code: "school_pro_medium_monthly", label: "School Pro Medium (Bulanan)", labelEn: "School Pro Medium (Monthly)", priceIdr: 275_000, durationDays: 30, isLifetime: false, tier: "school", billingCycle: "monthly", maxSeats: 35 },
  { code: "school_pro_medium_yearly", label: "School Pro Medium (Tahunan)", labelEn: "School Pro Medium (Yearly)", priceIdr: 2_575_000, durationDays: 365, isLifetime: false, tier: "school", billingCycle: "yearly", maxSeats: 35 },
  { code: "school_pro_max_monthly", label: "School Pro Max (Bulanan)", labelEn: "School Pro Max (Monthly)", priceIdr: 450_000, durationDays: 30, isLifetime: false, tier: "school", billingCycle: "monthly", maxSeats: 70 },
  { code: "school_pro_max_yearly", label: "School Pro Max (Tahunan)", labelEn: "School Pro Max (Yearly)", priceIdr: 4_250_000, durationDays: 365, isLifetime: false, tier: "school", billingCycle: "yearly", maxSeats: 70 },
];

function DanaLogo() {
  return (
    <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" className="pay-logo">
      <rect width="24" height="24" rx="6" fill="#118EEA" />
      <path
        d="M5.5 10.6c2.2-1.4 4.1-1.3 6.5-.2 2.4 1.1 4.3 1.2 6.5-.2v3.2c-2.2 1.4-4.1 1.3-6.5.2-2.4-1.1-4.3-1.2-6.5.2v-3.2Z"
        fill="#FFFFFF"
      />
    </svg>
  );
}

function GopayLogo() {
  return (
    <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" className="pay-logo">
      <rect width="24" height="24" rx="6" fill="#00AED6" />
      <rect x="5" y="7" width="14" height="10" rx="3" fill="#FFFFFF" />
      <rect x="13" y="10.2" width="6" height="3.6" rx="1.2" fill="#00AED6" />
      <circle cx="15.2" cy="12" r="1" fill="#FFFFFF" />
    </svg>
  );
}

export default function ProCheckout() {
  const { t } = usePreferences();
  useTitle(`${t("Konfigurasikan paket Anda", "Configure your plan")} - Ulanganku`, true);
  const { user, loading } = useAuth();
  const { pathname, search, params } = useLocation();
  // Kompatibilitas tautan lama: /unlockpro?=<checkoutSession>
  const legacyOrderId = (params.get("") || params.get("checkout") || "").trim();
  const initialTier = (params.get("tier") || "").toLowerCase() === "school" ? "school" : "individual";

  const [tier, setTier] = useState<"individual" | "school">(initialTier);
  const [billingCycle, setBillingCycle] = useState<"monthly" | "yearly">("monthly");
  const [selectedPlan, setSelectedPlan] = useState<ProPlanCode>(
    initialTier === "school" ? "school_pro_medium_monthly" : "lifetime",
  );
  const [selectedMethod, setSelectedMethod] = useState<Method>("dana");
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [schoolName, setSchoolName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [promoInput, setPromoInput] = useState("");
  const [promoQuote, setPromoQuote] = useState<(ProPlanOption & { promoCode: string }) | null>(null);
  const [promoError, setPromoError] = useState("");
  const [promoBusy, setPromoBusy] = useState(false);
  const promoRequest = useRef(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{ fullName?: string; phone?: string }>({});
  const fullNameRef = useRef<HTMLInputElement>(null);
  const phoneRef = useRef<HTMLInputElement>(null);
  const [submitted, setSubmitted] = useState<{
    orderCode: string;
    waUrl: string;
    planLabel: string;
    priceIdr: number;
    methodLabel: string;
    expiresAt: string;
  } | null>(null);

  useEffect(() => {
    if (!loading && !user) navigate(`/login?next=${encodeURIComponent(pathname + search)}`, { replace: true });
  }, [loading, user, pathname, search]);

  useEffect(() => {
    if (user?.name && !fullName) setFullName(user.name);
  }, [user?.name]); // eslint-disable-line react-hooks/exhaustive-deps

  const { data: checkoutInfo, error: infoError, loading: infoLoading, reload: reloadCheckout } = useApi<ProCheckoutInfo>(
    user ? "/pro/checkout-info" : null,
  );
  const { data: legacyData, error: legacyError, loading: legacyLoading } = useApi<{ order: ProOrder }>(
    user && legacyOrderId ? `/pro/orders/${encodeURIComponent(legacyOrderId)}` : null,
  );

  const legacyOrder = legacyData?.order;

  useEffect(() => {
    if (!legacyOrder) return;
    if (legacyOrder.planCode) {
      setSelectedPlan(legacyOrder.planCode);
      if (legacyOrder.planCode.startsWith("school_")) {
        setTier("school");
        setBillingCycle(legacyOrder.planCode.endsWith("_yearly") ? "yearly" : "monthly");
      } else {
        setTier("individual");
      }
    }
    if (legacyOrder.customerName && !fullName) setFullName(legacyOrder.customerName);
    if (legacyOrder.customerPhone && !phone) setPhone(legacyOrder.customerPhone);
    if (legacyOrder.schoolName && !schoolName) setSchoolName(legacyOrder.schoolName);
    if (legacyOrder.paymentMethod) {
      const m = legacyOrder.paymentMethod.toLowerCase();
      if (m === "dana" || m === "gopay") setSelectedMethod(m);
    }
  }, [legacyOrder]); // eslint-disable-line react-hooks/exhaustive-deps

  const allPlans = checkoutInfo?.plans?.length ? checkoutInfo.plans : FALLBACK_PLANS;
  const visiblePlans = allPlans.filter((p) => {
    const planTier = p.tier ?? (p.code.startsWith("school_") ? "school" : "individual");
    if (tier === "individual") return planTier === "individual";
    const cycle = p.billingCycle ?? (p.code.endsWith("_yearly") ? "yearly" : "monthly");
    return planTier === "school" && cycle === billingCycle;
  });
  const baseActivePlan = allPlans.find((p) => p.code === selectedPlan) ?? visiblePlans[0] ?? null;
  const appliedPromo = promoQuote?.code === baseActivePlan?.code ? promoQuote : null;
  const activePlan = baseActivePlan ? { ...baseActivePlan, ...(appliedPromo ?? {}) } : null;

  useEffect(() => {
    promoRequest.current += 1;
    setPromoQuote(null);
    setPromoError("");
    setPromoBusy(false);
  }, [selectedPlan]);

  async function applyPromo() {
    if (!baseActivePlan || !promoInput.trim()) return;
    const request = ++promoRequest.current;
    setPromoBusy(true);
    setPromoError("");
    setPromoQuote(null);
    try {
      const quote = await api<ProPlanOption & { promoCode: string }>("/pro/quote", {
        body: { plan: baseActivePlan.code, promoCode: promoInput.trim() },
      });
      if (request === promoRequest.current) setPromoQuote(quote);
    } catch (error) {
      if (request === promoRequest.current) setPromoError((error as Error).message);
    } finally {
      if (request === promoRequest.current) setPromoBusy(false);
    }
  }
  const adminWhatsappReady = checkoutInfo ? checkoutInfo.adminWhatsappReady : legacyOrder ? legacyOrder.adminWhatsappReady : true;
  const isSchoolPlan = Boolean(activePlan && (activePlan.tier === "school" || activePlan.code.startsWith("school_")));

  function switchTier(nextTier: "individual" | "school") {
    setTier(nextTier);
    setNotice(null);
    if (nextTier === "individual") {
      setSelectedPlan("lifetime");
    } else {
      setSelectedPlan(billingCycle === "yearly" ? "school_pro_medium_yearly" : "school_pro_medium_monthly");
    }
  }

  function switchCycle(nextCycle: "monthly" | "yearly") {
    setBillingCycle(nextCycle);
    setNotice(null);
    setSelectedPlan((prev) => {
      if (prev.startsWith("school_pro_starter_")) return `school_pro_starter_${nextCycle}` as ProPlanCode;
      if (prev.startsWith("school_pro_max_")) return `school_pro_max_${nextCycle}` as ProPlanCode;
      return `school_pro_medium_${nextCycle}` as ProPlanCode;
    });
  }

  function planDisplayLabel(plan: ProPlanOption) {
    return t(plan.label, plan.labelEn);
  }

  function planSubtitle(plan: ProPlanOption) {
    if (plan.code === "1_month") return t("Akses penuh fitur PRO selama 30 hari", "Full PRO access for 30 days");
    if (plan.code === "3_months") return t("90 hari · Hemat Rp 40.000", "90 days · Save Rp 40,000");
    if (plan.code === "lifetime") return t("Sekali bayar, aktif selamanya", "One-time payment, lifetime access");
    const seats = plan.maxSeats ?? 15;
    const days = plan.durationDays ?? 30;
    return t(
      `Hingga ${seats} email guru · Grup chat · ${days} hari`,
      `Up to ${seats} teacher emails · Group chats · ${days} days`,
    );
  }

  function planBadge(plan: ProPlanOption) {
    if (plan.code === "3_months") return t("Hemat", "Save");
    if (plan.code === "lifetime") return t("Terpopuler", "Most popular");
    if (plan.code.startsWith("school_pro_medium")) return t("Populer", "Popular");
    if (plan.code.endsWith("_yearly")) return t("Tahunan", "Yearly");
    return null;
  }

  function priceRowLabel(plan: ProPlanOption) {
    if (plan.isLifetime) return t("Pembelian Selamanya", "Lifetime Purchase");
    if (plan.durationDays === 365) return t("Langganan Tahunan", "Annual Subscription");
    if (plan.durationDays === 90) return t("Langganan 3 Bulan", "3-Month Subscription");
    return t("Langganan Bulanan", "Monthly Subscription");
  }

  async function completePayment(e?: React.FormEvent) {
    e?.preventDefault();
    if (!activePlan || !selectedMethod) return;
    if (promoInput.trim() && !appliedPromo) {
      setPromoError(t("Terapkan atau hapus kode promo sebelum melanjutkan.", "Apply or remove the promo code before continuing."));
      return;
    }
    const trimmedName = fullName.trim().replace(/\s+/g, " ");
    const trimmedPhone = phone.trim();
    const digits = trimmedPhone.replace(/\D/g, "");
    const nextErrors: { fullName?: string; phone?: string } = {};
    if (trimmedName.length < 2) {
      nextErrors.fullName = t("Masukkan nama lengkap minimal 2 karakter.", "Please enter at least 2 characters.");
    }
    if (!/^[+\d()\s-]+$/.test(trimmedPhone) || digits.length < 8 || digits.length > 16) {
      nextErrors.phone = t("Masukkan nomor telepon/WhatsApp valid (8–16 digit).", "Please enter a valid phone number (8–16 digits).");
    }
    if (nextErrors.fullName || nextErrors.phone) {
      setFieldErrors(nextErrors);
      setNotice(null);
      if (nextErrors.fullName) fullNameRef.current?.focus();
      else phoneRef.current?.focus();
      return;
    }

    setSubmitting(true);
    setNotice(null);
    setFieldErrors({});
    try {
      let waUrl = "";
      let orderCode = "";
      let expiresAt = "";
      if (legacyOrderId && legacyOrder && (legacyOrder.status === "pending" || legacyOrder.status === "waiting_payment")) {
        const res = await api<{ waUrl: string; expiresAt: string }>(`/pro/orders/${encodeURIComponent(legacyOrderId)}/method`, {
          method: "POST",
          body: {
            method: selectedMethod,
            plan: activePlan.code,
            expectedPrice: activePlan.priceIdr,
            promoCode: appliedPromo?.promoCode,
            fullName: trimmedName,
            phone: trimmedPhone,
            schoolName: isSchoolPlan ? schoolName.trim() : undefined,
          },
        });
        waUrl = res.waUrl;
        expiresAt = res.expiresAt;
        orderCode = legacyOrderId.slice(0, 8).toUpperCase();
      } else {
        const res = await api<{ id: string; orderCode: string; waUrl: string; order: { expiresAt: string } }>("/pro/orders/checkout", {
          method: "POST",
          body: {
            plan: activePlan.code,
            expectedPrice: activePlan.priceIdr,
            promoCode: appliedPromo?.promoCode,
            method: selectedMethod,
            fullName: trimmedName,
            phone: trimmedPhone,
            schoolName: isSchoolPlan ? schoolName.trim() : undefined,
          },
        });
        waUrl = res.waUrl;
        orderCode = res.orderCode;
        expiresAt = res.order.expiresAt;
      }
      if (!waUrl.startsWith("https://wa.me/")) {
        throw new Error(t("Tautan WhatsApp admin tidak valid.", "Invalid admin WhatsApp URL."));
      }
      setSubmitted({
        orderCode,
        waUrl,
        planLabel: planDisplayLabel(activePlan),
        priceIdr: activePlan.priceIdr,
        methodLabel: METHOD_LABEL[selectedMethod],
        expiresAt,
      });
      setSubmitting(false);
      window.location.assign(waUrl);
    } catch (err) {
      setNotice((err as Error).message);
      if (err instanceof ApiError && err.status === 409) void reloadCheckout();
      setSubmitting(false);
    }
  }

  if (loading || !user) {
    return <PageSkeleton fullScreen label={t("Memuat...", "Loading...")} />;
  }

  const isLegacyDone = legacyOrder?.status === "done";
  const isLegacyCancelled = legacyOrder?.status === "cancelled" || legacyOrder?.status === "expired";
  const pageLoading = infoLoading && !checkoutInfo && (!legacyOrderId || legacyLoading);

  const highlights = activePlan
    ? isSchoolPlan
      ? [
          {
            icon: "users" as const,
            text: t(
              `Bagikan akses PRO ke hingga ${activePlan.maxSeats ?? 15} email guru`,
              `Share PRO access with up to ${activePlan.maxSeats ?? 15} teacher emails`,
            ),
          },
          {
            icon: "message" as const,
            text: t(
              "Buat grup komunikasi guru di Chat Ulanganku",
              "Create teacher communication groups in Ulanganku Chat",
            ),
          },
          {
            icon: "shield" as const,
            text: t(
              "Identitas, logo & warna sekolah otomatis untuk seluruh anggota",
              "School logo, name & colors automatically shared with members",
            ),
          },
          {
            icon: "sparkle" as const,
            text: t(
              "Akses Ulanganku AI PAYG dengan alokasi kredit per guru dan akses MCP",
              "Ulanganku AI PAYG with per-teacher credit allocation and MCP access",
            ),
          },
        ]
      : [
          {
            icon: "sparkle" as const,
            text: t(`Ulanganku AI · ${activePlan.isLifetime ? "10.000" : activePlan.code === "3_months" ? "5.000" : "3.000"} kredit harian`, `Ulanganku AI · ${activePlan.isLifetime ? "10,000" : activePlan.code === "3_months" ? "5,000" : "3,000"} daily credits`),
          },
          {
            icon: "file" as const,
            text: t("Susun soal, kisi-kisi dan pembahasan dari materi pendidikan", "Create questions, blueprints and explanations from educational materials"),
          },
          {
            icon: "image" as const,
            text: t("Kustomisasi nama sekolah, logo, warna & banner ulangan", "Customize school name, logo, accent color & exam banner"),
          },
          {
            icon: "bolt" as const,
            text: t("Generator hingga 200 soal sesuai akses PRO", "Generate up to 200 questions with PRO access"),
          },
          {
            icon: "code" as const,
            text: t("Koneksi penuh MCP AI Agent untuk ChatGPT, Claude & editor", "Full MCP AI Agent integration for ChatGPT, Claude & editors"),
          },
        ]
    : [];

  return (
    <div className="checkout-page">
      <div className="checkout-shell">
        <header className="checkout-topbar">
          <div className="checkout-topbar-left">
            <Link to="/dashboard" className="checkout-back-btn" aria-label={t("Kembali ke dashboard", "Back to dashboard")}>
              <Icon name="chevron" size={20} />
            </Link>
            <h1>{t("Konfigurasikan paket Anda", "Configure your plan")}</h1>
          </div>
          <Link to="/" className="checkout-brand-link" aria-label="Ulanganku">
            <Brand size={24} />
          </Link>
        </header>

        {pageLoading && <CheckoutSkeleton />}

        {!pageLoading && infoError && !checkoutInfo && (
          <div className="notice notice-danger" role="alert">
            <Icon name="alert" size={16} />
            <span>{infoError.message}</span>
          </div>
        )}

        {legacyOrderId && legacyError && !legacyOrder && (
          <div className="notice notice-danger" role="alert">
            <Icon name="alert" size={16} />
            <span>{legacyError.message}</span>
          </div>
        )}

        {isLegacyDone && (
          <div className="panel checkout-state-panel">
            <div className="notice">
              <Icon name="check" size={16} />
              <span>{t(`Pembayaran sudah dikonfirmasi. Fitur PRO aktif untuk akun ${user.email}.`, `Payment confirmed. PRO features are active for ${user.email}.`)}</span>
            </div>
            <Link to="/dashboard" className="btn btn-primary">{t("Buka dashboard", "Open dashboard")}</Link>
          </div>
        )}

        {isLegacyCancelled && (
          <div className="panel checkout-state-panel">
            <div className="notice notice-danger" role="alert">
              <Icon name="alert" size={16} />
              <span>{legacyOrder?.status === "expired"
                ? t("Sesi pembayaran sudah berakhir. Buat pesanan baru.", "Payment session expired. Create a new order.")
                : t("Pesanan ini dibatalkan. Buat pesanan baru di bawah.", "This order was cancelled. Create a new order below.")}</span>
            </div>
            <button type="button" className="btn btn-primary" onClick={() => navigate("/unlockpro", { replace: true })}>
              {t("Buat pesanan baru", "Create new order")}
            </button>
          </div>
        )}

        {!pageLoading && !isLegacyDone && !isLegacyCancelled && (
          <form className="checkout-grid" onSubmit={completePayment} noValidate>
            {/* Kolom Kiri: Pilihan Paket, Metode Pembayaran, Informasi Pembeli */}
            <div className="checkout-left">
              {checkoutInfo?.proActive && (
                <div className="notice" role="status">
                  <Icon name="shield" size={16} />
                  <span>
                    {checkoutInfo.planTier === "individual"
                      ? checkoutInfo.isLifetime
                        ? t(
                            `Akun ${user.email} memiliki PRO Individu selamanya. Anda tetap dapat meningkatkan ke Pro Plan Sekolah tanpa kehilangan akses pribadi.`,
                            `Account ${user.email} has lifetime Individual PRO. You can still upgrade to a School Pro Plan without losing personal access.`,
                          )
                        : t(
                            `PRO Individu kamu aktif sampai ${checkoutInfo.expiresOn ? formatDateShort(checkoutInfo.expiresOn) : "-"}. Anda tetap dapat meningkatkan ke Pro Plan Sekolah atau memperpanjang masa aktif.`,
                            `Your Individual PRO is active until ${checkoutInfo.expiresOn ? formatDateShort(checkoutInfo.expiresOn) : "-"}. You can still upgrade to a School Pro Plan or extend your access.`,
                          )
                      : checkoutInfo.isLifetime
                        ? t(`Akun ${user.email} sudah memiliki akses PRO selamanya.`, `Account ${user.email} already has lifetime PRO access.`)
                        : t(
                            `PRO kamu sedang aktif sampai ${checkoutInfo.expiresOn ? formatDateShort(checkoutInfo.expiresOn) : "-"}. Pembelian baru akan memperpanjang masa aktif setelah dikonfirmasi admin.`,
                            `Your PRO is active until ${checkoutInfo.expiresOn ? formatDateShort(checkoutInfo.expiresOn) : "-"}. A new order will extend access after admin confirmation.`,
                          )}
                  </span>
                </div>
              )}

              <section className="checkout-section">
                <h2>{t("Pilih paket", "Choose plan")}</h2>
                <div
                  className="tabs pro-tier-tabs"
                  role="tablist"
                  aria-label={t("Kategori paket PRO", "PRO plan category")}
                  onKeyDown={(e) => {
                    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
                      e.preventDefault();
                      switchTier(tier === "individual" ? "school" : "individual");
                    }
                  }}
                >
                  <button
                    type="button"
                    role="tab"
                    tabIndex={tier === "individual" ? 0 : -1}
                    aria-selected={tier === "individual"}
                    className={tier === "individual" ? "tab tab-on" : "tab"}
                    onClick={() => switchTier("individual")}
                  >
                    {t("PRO Individu", "Individual PRO")}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    tabIndex={tier === "school" ? 0 : -1}
                    aria-selected={tier === "school"}
                    className={tier === "school" ? "tab tab-on" : "tab"}
                    onClick={() => switchTier("school")}
                  >
                    {t("Pro Plan Sekolah", "School Pro Plan")}
                  </button>
                </div>

                {tier === "school" && (
                  <div className="pro-cycle-row" role="group" aria-label={t("Durasi tagihan sekolah", "School billing cycle")}>
                    <button
                      type="button"
                      aria-pressed={billingCycle === "monthly"}
                      className={`pro-cycle-btn${billingCycle === "monthly" ? " pro-cycle-btn-on" : ""}`}
                      onClick={() => switchCycle("monthly")}
                    >
                      {t("Bulanan (30 hari)", "Monthly (30 days)")}
                    </button>
                    <button
                      type="button"
                      aria-pressed={billingCycle === "yearly"}
                      className={`pro-cycle-btn${billingCycle === "yearly" ? " pro-cycle-btn-on" : ""}`}
                      onClick={() => switchCycle("yearly")}
                    >
                      {t("Tahunan (365 hari)", "Yearly (365 days)")}
                    </button>
                  </div>
                )}

                <div className="checkout-plan-list" role="radiogroup" aria-label={t("Pilihan paket PRO", "PRO package options")}>
                  {visiblePlans.map((plan) => {
                    const selected = activePlan?.code === plan.code;
                    const badge = planBadge(plan);
                    return (
                      <button
                        key={plan.code}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        className={`checkout-plan-item${selected ? " checkout-plan-item-on" : ""}`}
                        onClick={() => {
                          setSelectedPlan(plan.code);
                          setNotice(null);
                        }}
                        disabled={submitting}
                      >
                        <div className="checkout-plan-main">
                          <div className="checkout-plan-title-row">
                            <strong>{planDisplayLabel(plan)}</strong>
                            {badge && <span className="pro-plan-badge">{badge}</span>}
                          </div>
                          <span>{planSubtitle(plan)}</span>
                        </div>
                        <div className="checkout-plan-right-meta">
                          <div className="checkout-plan-price">
                            {Boolean(plan.discountAmountIdr) && <del>Rp {formatNumber(plan.basePriceIdr)}</del>}
                            {" "}Rp {formatNumber(plan.priceIdr)}
                            {plan.discountLabel && <small>{plan.discountLabel}</small>}
                          </div>
                          {selected && (
                            <span className="pay-check-dot" aria-hidden="true">
                              <Icon name="check" size={11} />
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>

              <section className="checkout-section">
                <h2>{t("Bayar dengan", "Pay with")}</h2>
                <div className="pay-method-grid" role="radiogroup" aria-label={t("Metode pembayaran", "Payment method")}>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={selectedMethod === "dana"}
                    className={`pay-method-card${selectedMethod === "dana" ? " pay-method-card-on" : ""}`}
                    onClick={() => {
                      setSelectedMethod("dana");
                      setNotice(null);
                    }}
                    disabled={submitting}
                  >
                    <DanaLogo />
                    <span>DANA</span>
                    {selectedMethod === "dana" && (
                      <span className="pay-check-dot pay-check-corner" aria-hidden="true">
                        <Icon name="check" size={11} />
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    role="radio"
                    aria-checked={selectedMethod === "gopay"}
                    className={`pay-method-card${selectedMethod === "gopay" ? " pay-method-card-on" : ""}`}
                    onClick={() => {
                      setSelectedMethod("gopay");
                      setNotice(null);
                    }}
                    disabled={submitting}
                  >
                    <GopayLogo />
                    <span>GoPay</span>
                    {selectedMethod === "gopay" && (
                      <span className="pay-check-dot pay-check-corner" aria-hidden="true">
                        <Icon name="check" size={11} />
                      </span>
                    )}
                  </button>
                </div>

                <div className="pay-method-info">
                  <Icon name="external" size={18} />
                  <span>
                    {t(
                      `Setelah penyerahan, Anda akan diarahkan ke WhatsApp admin untuk menyelesaikan pembayaran ${METHOD_LABEL[selectedMethod]} dengan aman.`,
                      `After submitting, you will be redirected to admin WhatsApp to complete your ${METHOD_LABEL[selectedMethod]} payment safely.`,
                    )}
                  </span>
                </div>
              </section>

              <section className="checkout-section">
                <h2>{t("Informasi pembeli", "Buyer information")}</h2>

                <div className="checkout-field-group">
                  <label className={`checkout-field-box${fieldErrors.fullName ? " checkout-field-box-error" : ""}`}>
                    <span>{t("Nama lengkap", "Full name")}</span>
                    <input
                      ref={fullNameRef}
                      type="text"
                      required
                      maxLength={100}
                      autoComplete="name"
                      aria-invalid={Boolean(fieldErrors.fullName)}
                      aria-describedby={fieldErrors.fullName ? "checkout-err-name" : undefined}
                      placeholder={t("Contoh: Budi Santoso", "Example: Budi Santoso")}
                      value={fullName}
                      onChange={(e) => {
                        setFullName(e.target.value);
                        if (fieldErrors.fullName) setFieldErrors((p) => ({ ...p, fullName: undefined }));
                        if (notice) setNotice(null);
                      }}
                      disabled={submitting}
                    />
                  </label>
                  {fieldErrors.fullName && (
                    <small id="checkout-err-name" className="checkout-field-err-msg" role="alert">
                      {fieldErrors.fullName}
                    </small>
                  )}
                </div>

                <div className="checkout-field-group">
                  <label className={`checkout-field-box${fieldErrors.phone ? " checkout-field-box-error" : ""}`}>
                    <span>{t("Nomor telepon", "Phone number")}</span>
                    <input
                      ref={phoneRef}
                      type="tel"
                      required
                      maxLength={28}
                      autoComplete="tel"
                      aria-invalid={Boolean(fieldErrors.phone)}
                      aria-describedby={fieldErrors.phone ? "checkout-err-phone" : undefined}
                      placeholder="0812xxxxxxxx"
                      value={phone}
                      onChange={(e) => {
                        setPhone(e.target.value);
                        if (fieldErrors.phone) setFieldErrors((p) => ({ ...p, phone: undefined }));
                        if (notice) setNotice(null);
                      }}
                      disabled={submitting}
                    />
                  </label>
                  {fieldErrors.phone && (
                    <small id="checkout-err-phone" className="checkout-field-err-msg" role="alert">
                      {fieldErrors.phone}
                    </small>
                  )}
                </div>

                {tier === "school" && (
                  <label className="checkout-field-box">
                    <span>{t("Nama sekolah (opsional)", "School name (optional)")}</span>
                    <input
                      type="text"
                      maxLength={60}
                      placeholder={t("Contoh: SMAN 1 Nusantara", "Example: Springfield High School")}
                      value={schoolName}
                      onChange={(e) => setSchoolName(e.target.value)}
                      disabled={submitting}
                    />
                  </label>
                )}
              </section>
            </div>

            {/* Kolom Kanan: Ringkasan Paket & Tombol Direct WhatsApp Admin */}
            <aside className="checkout-right">
              <div className="checkout-summary-card">
                {activePlan && (
                  <>
                    <div className="checkout-summary-head">
                      <h2>{planDisplayLabel(activePlan)}</h2>
                      {isSchoolPlan && (
                        <span className="badge badge-published">
                          {activePlan.maxSeats ?? 15} email
                        </span>
                      )}
                    </div>

                    <div className="checkout-features-block">
                      <span className="checkout-features-title">{t("Fitur unggulan", "Featured benefits")}</span>
                      <ul className="checkout-feature-list">
                        {highlights.map((item) => (
                          <li key={item.text}>
                            <Icon name={item.icon} size={16} />
                            <span>{item.text}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    {isSchoolPlan && <p className="notice">{t(
                      "Jika PRO Individual aktif beralih ke School, Anda dapat memilih refund 65% dari harga pembelian penuh atau konversi seluruh harga ke kredit AI. Hubungi admin dalam 7 hari untuk refund.",
                      "When an active Individual PRO account moves to School, choose a 65% refund of the full purchase price or convert the full price to AI credits. Contact admin within 7 days for a refund."
                    )}</p>}

                    <div className="field" style={{ marginBottom: 12 }}>
                      <label htmlFor="checkout-promo">{t("Kode promo", "Promo code")}</label>
                      <div style={{ display: "flex", gap: 8 }}>
                        <input id="checkout-promo" className="plain-input" maxLength={32} value={promoInput}
                          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void applyPromo(); } }}
                          onChange={(e) => {
                            promoRequest.current += 1;
                            setPromoInput(e.target.value.toUpperCase());
                            setPromoQuote(null);
                            setPromoError("");
                            setPromoBusy(false);
                          }} placeholder="HEMAT10" />
                        <button type="button" className="btn btn-outline" disabled={promoBusy || !promoInput.trim()}
                          onClick={() => void applyPromo()}>{promoBusy ? t("Memeriksa...", "Checking...") : t("Terapkan", "Apply")}</button>
                      </div>
                      {appliedPromo && <p role="status">{t("Kode diterapkan", "Code applied")}: {appliedPromo.promoCode}
                        {" "}<button type="button" className="btn btn-outline btn-sm" onClick={() => {
                          setPromoQuote(null); setPromoInput(""); setPromoError("");
                        }}>{t("Hapus", "Remove")}</button></p>}
                      {promoError && <p role="alert">{promoError}</p>}
                    </div>
                    <div className="checkout-totals">
                      <div>
                        <span>{priceRowLabel(activePlan)}</span>
                        <span>Rp {formatNumber(activePlan.basePriceIdr ?? activePlan.priceIdr)}</span>
                      </div>
                      <div>
                        <span>{t("Akun Google", "Google account")}</span>
                        <span className="truncate">{user.email}</span>
                      </div>
                      <div>
                        <span>{t("Metode", "Method")}</span>
                        <span>{METHOD_LABEL[selectedMethod]}</span>
                      </div>
                      {Boolean(activePlan.discountAmountIdr) && <div>
                        <span>{activePlan.discountLabel || t("Diskon", "Discount")}</span>
                        <span>− Rp {formatNumber(activePlan.discountAmountIdr)}</span>
                      </div>}
                      <div className="checkout-total-due">
                        <strong>{t("Jatuh tempo hari ini", "Due today")}</strong>
                        <strong>Rp {formatNumber(activePlan.priceIdr)}</strong>
                      </div>
                    </div>

                    <button
                      type="submit"
                      className="btn btn-primary btn-block checkout-cta-pill"
                      disabled={submitting || !adminWhatsappReady}
                    >
                      {submitting
                        ? t("Mengarahkan ke WhatsApp Admin...", "Redirecting to Admin WhatsApp...")
                        : activePlan.isLifetime
                          ? t("Lanjutkan ke WhatsApp Admin", "Continue to Admin WhatsApp")
                          : t("Berlangganan via WhatsApp", "Subscribe via WhatsApp")}
                    </button>

                    <p className="checkout-footnote">
                      {t(
                        "Pesanan akan tercatat otomatis dan Anda langsung diarahkan ke WhatsApp admin Ulanganku untuk konfirmasi pembayaran DANA / GoPay. Akses PRO diaktifkan setelah pembayaran diverifikasi.",
                        "Your order is recorded automatically and you will be redirected to Ulanganku admin WhatsApp to confirm DANA / GoPay payment.",
                      )}
                    </p>
                  </>
                )}

                {submitted && (
                  <div className="notice" role="status" style={{ marginTop: 12 }}>
                    <Icon name="check" size={16} />
                    <div>
                      <div>
                        {t(
                          `Pesanan ${submitted.orderCode} (${submitted.planLabel} · Rp ${formatNumber(submitted.priceIdr)} via ${submitted.methodLabel}) sudah dicatat. Jika WhatsApp belum terbuka otomatis, klik tombol di bawah.`,
                          `Order ${submitted.orderCode} (${submitted.planLabel} · Rp ${formatNumber(submitted.priceIdr)} via ${submitted.methodLabel}) has been recorded.`,
                        )}
                      </div>
                      <PaymentWindow expiresAt={submitted.expiresAt} href={submitted.waUrl} className="btn btn-outline btn-sm">
                        <Icon name="external" size={14} /> {t("Buka WhatsApp Admin", "Open Admin WhatsApp")}
                      </PaymentWindow>
                    </div>
                  </div>
                )}

                {!adminWhatsappReady && (
                  <div className="notice notice-warn" role="status" style={{ marginTop: 12 }}>
                    <Icon name="alert" size={16} />
                    <span>{t("Nomor WhatsApp admin belum diatur. Hubungi pengelola Ulanganku.", "Admin WhatsApp number is not configured.")}</span>
                  </div>
                )}

                {notice && (
                  <div className="notice notice-danger" role="alert" style={{ marginTop: 12 }}>
                    <Icon name="alert" size={16} />
                    <span>{notice}</span>
                  </div>
                )}
              </div>
            </aside>
          </form>
        )}
      </div>
    </div>
  );
}
