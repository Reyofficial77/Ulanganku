import { useState } from "react";
import { Icon } from "../../components/Icon";
import { api, type ProStatus } from "../../lib/api";
import { formatDateShort } from "../../lib/format";
import { useApi } from "../../lib/hooks";
import { usePreferences } from "../../lib/preferences";
import { navigate } from "../../lib/router";

export default function ProCard({ notify }: { notify: (message: string) => void }) {
  const { t } = usePreferences();
  const { data, error, reload } = useApi<ProStatus>("/pro/status");
  const [busy, setBusy] = useState(false);

  function startUpgrade() {
    navigate("/unlockpro");
  }

  async function claimTrial() {
    setBusy(true);
    try {
      await api<ProStatus>("/pro/trial", { method: "POST", body: {} });
      notify(t("Promo PRO aktif. Nikmati fitur PRO.", "PRO promo active. Enjoy PRO features."));
      reload();
    } catch (error) {
      notify((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!data && !error) return null;

  if (data?.active && data.expiresOn) {
    const isLifetime = Boolean(data.isLifetime || data.expiresOn >= "2099-01-01");
    const isSchool = data.planTier === "school" && data.schoolPlan;
    return (
      <div className="pro-card pro-card-active">
        <strong>
          <Icon name="shield" size={15} />{" "}
          {isSchool
            ? data.schoolPlan?.isOwner
              ? t("PRO Sekolah (Admin)", "School PRO (Admin)")
              : t("PRO Sekolah", "School PRO")
            : t("PRO aktif", "PRO active")}
        </strong>
        <p>
          {isSchool && data.schoolPlan?.isOwner
            ? t(
                `${data.schoolPlan.usedSeats}/${data.schoolPlan.maxSeats} email terpakai · s.d. ${formatDateShort(data.expiresOn)}`,
                `${data.schoolPlan.usedSeats}/${data.schoolPlan.maxSeats} emails used · until ${formatDateShort(data.expiresOn)}`,
              )
            : isSchool && data.schoolPlan
              ? t(
                  `${data.schoolPlan.schoolName || "Akses sekolah"} · s.d. ${formatDateShort(data.expiresOn)}`,
                  `${data.schoolPlan.schoolName || "School access"} · until ${formatDateShort(data.expiresOn)}`,
                )
              : isLifetime
                ? t("Aktif selamanya", "Active forever")
                : `${t("Berlaku sampai", "Valid until")} ${formatDateShort(data.expiresOn)}`}
        </p>
        {isSchool && (
          <button
            type="button"
            className="btn btn-outline btn-sm btn-block pro-button"
            onClick={() => navigate("/dashboard/pro?tab=school")}
          >
            {data.schoolPlan?.isOwner ? t("Kelola email sekolah", "Manage school emails") : t("Info paket sekolah", "School plan info")}
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="pro-card">
      {data?.trialAvailable && (
        <div className="pro-card-trial">
          <strong>{t(`Coba PRO gratis ${data.trialDays} hari`, `Try PRO free for ${data.trialDays} days`)}</strong>
          <p>{t("Promo untuk akun terdaftar. Hanya berlaku satu kali per perangkat.", "Promo for registered accounts. Valid once per device.")}</p>
          <button type="button" className="btn btn-outline btn-block pro-button" onClick={claimTrial} disabled={busy}>
            {t("Aktifkan promo", "Activate promo")}
          </button>
        </div>
      )}
      <strong>{t("Upgrade ke PRO", "Upgrade to PRO")}</strong>
      <p>{t("Buka fitur tambahan untuk ulangan sekolahmu.", "Unlock extra features for your school exams.")}</p>
      <button type="button" className="btn btn-primary btn-block pro-button" onClick={startUpgrade} disabled={busy}>
        {busy ? t("Memproses...", "Processing...") : t("Upgrade ke PRO", "Upgrade to PRO")}
      </button>
    </div>
  );
}
