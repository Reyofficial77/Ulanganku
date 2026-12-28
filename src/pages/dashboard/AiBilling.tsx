import { useEffect, useState, type FormEvent } from "react";
import { api } from "../../lib/api";
import PaymentWindow from "../../components/PaymentWindow";
import { usePreferences } from "../../lib/preferences";

type Plan = { code: string; label: string; credits: string; price_idr: string };
type School = { pool: number; members: { id: string; email: string; balance: number }[] };

export default function AiBilling({ school }: { school: boolean }) {
  const { t } = usePreferences();
  const [open, setOpen] = useState(false);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [allocation, setAllocation] = useState<School | null>(null);
  const [payment, setPayment] = useState<{ whatsappUrl: string; expiresAt: string } | null>(null);
  const [error, setError] = useState("");
  const [member, setMember] = useState("");
  const [delta, setDelta] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    void api<{ plans: Plan[] }>("/ai/topup/plans").then((v) => setPlans(v.plans)).catch((e: Error) => setError(e.message));
    if (school) void api<School>("/ai/school").then(setAllocation).catch(() => {});
  }, [open, school]);

  async function order(code: string) {
    setBusy(true); setError(""); setPayment(null);
    try {
      const result = await api<{ whatsappUrl: string; expiresAt: string }>("/ai/topup/orders", { body: { code } });
      setPayment(result);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  async function allocate(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError("");
    try {
      setAllocation(await api<School>("/ai/school", { body: { member, delta: Number(delta) } }));
      setDelta("");
    } catch (cause) { setError((cause as Error).message); }
    finally { setBusy(false); }
  }
  return <div className="ai-billing">
    <button type="button" className="btn btn-secondary" onClick={() => setOpen(!open)}>{t("Top up kredit", "Top up credits")}</button>
    {open && <div className="ai-billing-panel">
      {plans.length ? plans.map((p) => <button type="button" key={p.code} className="btn btn-secondary" disabled={busy} onClick={() => void order(p.code)}>
        {p.label} · {Number(p.credits).toLocaleString("id-ID")} · Rp{Number(p.price_idr).toLocaleString("id-ID")}
      </button>) : <p>{t("Paket top up belum diaktifkan.", "Top-up plans are not available yet.")}</p>}
      {payment && <PaymentWindow expiresAt={payment.expiresAt} href={payment.whatsappUrl}>
        {t("Hubungi admin via WhatsApp", "Contact admin on WhatsApp")}
      </PaymentWindow>}
      {allocation && <form onSubmit={(e) => void allocate(e)}>
        <p>{t("Pool School", "School pool")}: {allocation.pool.toLocaleString("id-ID")}</p>
        <select value={member} required onChange={(e) => setMember(e.target.value)}>
          <option value="">{t("Pilih guru", "Select teacher")}</option>
          {allocation.members.map((m) => <option key={m.id} value={m.id}>{m.email} · {m.balance}</option>)}
        </select>
        <input type="number" step="1" required value={delta} onChange={(e) => setDelta(e.target.value)} placeholder={t("Kredit (+/-)", "Credits (+/-)")} />
        <button type="submit" className="btn btn-primary" disabled={busy}>{t("Ubah alokasi", "Update allocation")}</button>
      </form>}
      {error && <p role="alert">{error}</p>}
    </div>}
  </div>;
}
