import { useEffect, useState } from "react";
import { Brand, Icon } from "../components/Icon";
import { FormPanelSkeleton, PageSkeleton } from "../components/Skeleton";
import { useAuth } from "../lib/auth";
import { api, type ProCheckoutInfo, type ProOrder, type ProPlanCode, type ProPlanOption } from "../lib/api";
import { formatDateShort, formatNumber } from "../lib/format";
import { useApi, useTitle } from "../lib/hooks";
import { usePreferences } from "../lib/preferences";
import { Link, navigate, useLocation } from "../lib/router";

type Method = "dana" | "gopay";

const METHOD_LABEL: Record<Method, string> = { dana: "DANA", gopay: "GoPay" };

const FALLBACK_PLANS: ProPlanOption[] = [
  { code: "1_month", label: "Pro 1 Bulan", labelEn: "Pro 1 Month", priceIdr: 30_000, durationDays: 30, isLifetime: false },
  { code: "3_months", label: "Pro 3 Bulan", labelEn: "Pro 3 Months", priceIdr: 50_000, durationDays: 90, isLifetime: false },
  { code: "lifetime", label: "Pro Selamanya", labelEn: "Pro Lifetime", priceIdr: 100_000, durationDays: null, isLifetime: true },
];

export default function ProCheckout() {
  const { t } = usePreferences();
  useTitle(`${t("Upgrade PRO", "Upgrade to PRO")} - Ulanganku`, true);
  const { user, loading } = useAuth();
  const { pathname, search, params } = useLocation();
  // Kompatibilitas tautan lama: /unlockpro?=<checkoutSession>
  const legacyOrderId = (params.get("") || params.get("checkout") || "").trim();

  const [selectedPlan, setSelectedPlan] = useState<ProPlanCode | null>(null);
  const [selectedMethod, setSelectedMethod] = useState<Method | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState<{ orderCode: string; waUrl: string; planLabel: string; priceIdr: number; methodLabel: string } | null>(null);

  useEffect(() => {
    if (!loading && !user) navigate(`/login?next=${encodeURIComponent(pathname + search)}`, { replace: true });
  }, [loading, user, pathname, search]);

  const { data: checkoutInfo, error: infoError, loading: infoLoading } = useApi<ProCheckoutInfo>(
    user ? "/pro/checkout-info" : null,
  );
  const { data: legacyData, error: legacyError, loading: legacyLoading } = useApi<{ order: ProOrder }>(
    user && legacyOrderId ? `/pro/orders/${encodeURIComponent(legacyOrderId)}` : null,
  );

  const legacyOrder = legacyData?.order;

  useEffect(() => {
    if (!legacyOrder) return;
    if (legacyOrder.planCode && !selectedPlan) setSelectedPlan(legacyOrder.planCode);
    if (legacyOrder.paymentMethod && !selectedMethod) {
      const m = legacyOrder.paymentMethod.toLowerCase();
      if (m === "dana" || m === "gopay") setSelectedMethod(m);
    }
  }, [legacyOrder, selectedPlan, selectedMethod]);

  const plans = checkoutInfo?.plans?.length ? checkoutInfo.plans : FALLBACK_PLANS;
  const activePlan = plans.find((p) => p.code === selectedPlan) ?? null;
  const adminWhatsappReady = checkoutInfo ? checkoutInfo.adminWhatsappReady : legacyOrder ? legacyOrder.adminWhatsappReady : true;

  function planDisplayLabel(plan: ProPlanOption) {
    return t(plan.label, plan.labelEn);
  }

  function planSubtitle(plan: ProPlanOption) {
    if (plan.code === "1_month") return t("Akses penuh fitur PRO selama 30 hari", "Full PRO access for 30 days");
    if (plan.code === "3_months") return t("Akses penuh 90 hari · Hemat Rp 40.000", "Full 90-day access · Save Rp 40,000");
    return t("Sekali bayar, akses PRO aktif selamanya", "One-time payment, lifetime PRO access");
  }

  function planBadge(plan: ProPlanOption) {
    if (plan.code === "3_months") return t("Hemat", "Save");
    if (plan.code === "lifetime") return t("Terpopuler", "Most popular");
    return null;
  }

  async function completePayment() {
    if (!activePlan || !selectedMethod) return;
    setSubmitting(true);
    setNotice(null);
    try {
      let waUrl = "";
      let orderCode = "";
      if (legacyOrderId && legacyOrder && (legacyOrder.status === "pending" || legacyOrder.status === "waiting_payment")) {
        const res = await api<{ waUrl: string }>(`/pro/orders/${encodeURIComponent(legacyOrderId)}/method`, {
          method: "POST",
          body: { method: selectedMethod, plan: activePlan.code },
        });
        waUrl = res.waUrl;
        orderCode = legacyOrderId.slice(0, 8).toUpperCase();
      } else {
        const res = await api<{ id: string; orderCode: string; waUrl: string }>("/pro/orders/checkout", {
          method: "POST",
          body: { plan: activePlan.code, method: selectedMethod },
        });
        waUrl = res.waUrl;
        orderCode = res.orderCode;
      }
      setSubmitted({
        orderCode,
        waUrl,
        planLabel: planDisplayLabel(activePlan),
        priceIdr: activePlan.priceIdr,
        methodLabel: METHOD_LABEL[selectedMethod],
      });
      setSubmitting(false);
      window.location.assign(waUrl);
    } catch (err) {
      setNotice((err as Error).message);
      setSubmitting(false);
    }
  }

  if (loading || !user) {
    return <PageSkeleton fullScreen label={t("Memuat...", "Loading...")} />;
  }

  const isLegacyDone = legacyOrder?.status === "done";
  const isLegacyCancelled = legacyOrder?.status === "cancelled";
  const pageLoading = infoLoading && !checkoutInfo && (!legacyOrderId || legacyLoading);

  return (
    <div className="auth-page">
      <div className="auth-card pro-checkout-card">
        <Link to="/" aria-label={t("Kembali ke beranda", "Back to home")}>
          <Brand />
        </Link>
        <h1>{t("Upgrade ke PRO", "Upgrade to PRO")}</h1>

        {pageLoading && <FormPanelSkeleton rows={3} />}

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
          <>
            <div className="notice">
              <Icon name="check" size={16} />
              <span>{t(`Pembayaran sudah dikonfirmasi. Fitur PRO aktif untuk akun ${user.email}.`, `Payment confirmed. PRO features are active for ${user.email}.`)}</span>
            </div>
            <Link to="/dashboard" className="btn btn-primary btn-block">{t("Buka dashboard", "Open dashboard")}</Link>
          </>
        )}

        {isLegacyCancelled && (
          <>
            <div className="notice notice-danger" role="alert">
              <Icon name="alert" size={16} />
              <span>{t("Pesanan ini dibatalkan. Pilih paket di bawah untuk membuat pesanan baru.", "This order was cancelled. Select a package below to create a new order.")}</span>
            </div>
            <button
              type="button"
              className="btn btn-primary btn-block"
              onClick={() => navigate("/unlockpro", { replace: true })}
            >
              {t("Buat pesanan baru", "Create new order")}
            </button>
          </>
        )}

        {!pageLoading && !isLegacyDone && !isLegacyCancelled && (
          <>
            {checkoutInfo?.proActive && (
              <div className="notice" role="status">
                <Icon name="shield" size={16} />
                <span>
                  {checkoutInfo.isLifetime
                    ? t(`Akun ${user.email} sudah memiliki akses PRO selamanya.`, `Account ${user.email} already has lifetime PRO access.`)
                    : t(
                        `PRO kamu sedang aktif sampai ${checkoutInfo.expiresOn ? formatDateShort(checkoutInfo.expiresOn) : "-"}. Pembelian baru akan memperpanjang masa aktif setelah dikonfirmasi admin.`,
                        `Your PRO is active until ${checkoutInfo.expiresOn ? formatDateShort(checkoutInfo.expiresOn) : "-"}. A new order will extend your access once confirmed by admin.`,
                      )}
                </span>
              </div>
            )}

            <p>
              {t(
                "Pilih paket PRO dan metode pembayaran. Pesanan akan tercatat otomatis di dashboard admin dan kamu akan diarahkan ke WhatsApp admin untuk menyelesaikan pembayaran.",
                "Choose a PRO package and payment method. Your order is recorded in the admin dashboard and you will be directed to admin WhatsApp to complete payment.",
              )}
            </p>

            {/* Langkah 1: Pilih Paket */}
            <div className="pro-checkout-section">
              <div className="pro-step-label">
                <span className="pro-step-num">1</span>
                <span>{t("Pilih paket PRO", "Choose a PRO package")}</span>
              </div>

              <div className="pro-plans" role="radiogroup" aria-label={t("Pilihan paket PRO", "PRO package options")}>
                {plans.map((plan) => {
                  const selected = selectedPlan === plan.code;
                  const badge = planBadge(plan);
                  return (
                    <button
                      key={plan.code}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      className={`pro-plan${selected ? " pro-plan-on" : ""}`}
                      onClick={() => {
                        setSelectedPlan(plan.code);
                        setNotice(null);
                      }}
                      disabled={submitting}
                    >
                      <div className="pro-plan-top">
                        <span className="pro-plan-title">{planDisplayLabel(plan)}</span>
                        {badge && <span className="pro-plan-badge">{badge}</span>}
                      </div>
                      <div className="pro-plan-price">Rp {formatNumber(plan.priceIdr)}</div>
                      <div className="pro-plan-meta">{planSubtitle(plan)}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Langkah 2: Pilih Metode Pembayaran (muncul setelah memilih paket) */}
            {activePlan && (
              <div className="pro-checkout-section">
                <div className="pro-step-label">
                  <span className="pro-step-num">2</span>
                  <span>{t("Pilih metode pembayaran", "Choose payment method")}</span>
                </div>

                <div className="pro-methods" role="radiogroup" aria-label={t("Metode pembayaran", "Payment method")}>
                  {(["dana", "gopay"] as Method[]).map((method) => {
                    const selected = selectedMethod === method;
                    return (
                      <button
                        key={method}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        className={`pro-method${selected ? " pro-method-on" : ""}`}
                        onClick={() => {
                          setSelectedMethod(method);
                          setNotice(null);
                        }}
                        disabled={submitting}
                      >
                        {METHOD_LABEL[method]}
                      </button>
                    );
                  })}
                </div>

                <dl className="pro-summary">
                  <div><dt>Email</dt><dd className="truncate">{user.email}</dd></div>
                  <div><dt>{t("Paket", "Package")}</dt><dd>{planDisplayLabel(activePlan)}</dd></div>
                  <div><dt>{t("Metode", "Method")}</dt><dd>{selectedMethod ? METHOD_LABEL[selectedMethod] : t("Belum dipilih", "Not selected")}</dd></div>
                  <div><dt>Total</dt><dd>Rp {formatNumber(activePlan.priceIdr)}</dd></div>
                </dl>

                <button
                  type="button"
                  className="btn btn-primary btn-block pro-submit-btn"
                  onClick={completePayment}
                  disabled={!selectedMethod || submitting || !adminWhatsappReady}
                >
                  {submitting
                    ? t("Mencatat pesanan & membuka WhatsApp...", "Recording order & opening WhatsApp...")
                    : t("Selesaikan Pembayaran", "Complete Payment")}
                </button>

                <p className="pro-note">
                  {t(
                    "Setelah klik Selesaikan Pembayaran, pesananmu tercatat di sistem admin dan WhatsApp admin akan terbuka. Akses PRO diaktifkan oleh admin setelah pembayaran dikonfirmasi.",
                    "After clicking Complete Payment, your order is recorded for the admin and admin WhatsApp will open. PRO access is activated by admin after payment confirmation.",
                  )}
                </p>
              </div>
            )}

            {submitted && (
              <div className="notice" role="status">
                <Icon name="check" size={16} />
                <div>
                  <div>
                    {t(
                      `Pesanan ${submitted.orderCode} (${submitted.planLabel} · Rp ${formatNumber(submitted.priceIdr)} via ${submitted.methodLabel}) sudah dicatat. Jika WhatsApp belum terbuka otomatis, buka lewat tombol di bawah.`,
                      `Order ${submitted.orderCode} (${submitted.planLabel} · Rp ${formatNumber(submitted.priceIdr)} via ${submitted.methodLabel}) has been recorded. If WhatsApp did not open automatically, use the button below.`,
                    )}
                  </div>
                  <a
                    href={submitted.waUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-outline btn-sm"
                    style={{ marginTop: 8 }}
                  >
                    <Icon name="external" size={14} /> {t("Buka WhatsApp Admin", "Open Admin WhatsApp")}
                  </a>
                </div>
              </div>
            )}

            {!adminWhatsappReady && (
              <div className="notice notice-warn" role="status">
                <Icon name="alert" size={16} />
                <span>{t("Nomor WhatsApp admin belum diatur. Hubungi pengelola Ulanganku.", "Admin WhatsApp number is not configured. Contact the Ulanganku administrator.")}</span>
              </div>
            )}
            {notice && (
              <div className="notice notice-danger" role="alert">
                <Icon name="alert" size={16} />
                <span>{notice}</span>
              </div>
            )}
          </>
        )}

        <Link to="/dashboard" className="auth-back"><Icon name="arrow" size={14} /> {t("Kembali ke dashboard", "Back to dashboard")}</Link>
      </div>
    </div>
  );
}
