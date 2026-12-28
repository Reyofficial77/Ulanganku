import { useState } from "react";
import { api } from "../lib/api";
import { usePreferences } from "../lib/preferences";
import { Modal } from "./ui";

export type ConversionClaim = {
  id: string; original_plan: string; original_price_idr: string; claim_deadline: string;
  status: string; refund_idr: string | null; proposed_credit: string | null; whatsappUrl: string | null;
};

export default function ConversionNotice({ claim, onDone }: { claim: ConversionClaim; onDone: () => void }) {
  const { t } = usePreferences();
  const [current, setCurrent] = useState(claim);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [choice, setChoice] = useState<"refund" | "credit" | null>(null);
  const rupiah = (n: number) => `Rp${n.toLocaleString("id-ID")}`;
  const refund = Math.floor(Number(current.original_price_idr) * 0.65);
  const expired = Date.now() > new Date(current.claim_deadline).getTime();
  async function submit() {
    if (!choice) return;
    setBusy(true); setError("");
    try {
      const result = await api<{ whatsappUrl: string | null }>(`/ai/conversions/${current.id}`, { body: { choice } });
      if (choice === "credit") { onDone(); return; }
      setCurrent({ ...current, status: "refund_requested", whatsappUrl: result.whatsappUrl });
      setChoice(null);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  return <Modal title={t("Penyelesaian PRO Individual", "Individual PRO settlement")} icon="check" onClose={onDone}
    footer={<button className="btn btn-secondary" onClick={onDone}>{t("Tutup", "Close")}</button>}>
    <p>{current.original_plan} · {rupiah(Number(current.original_price_idr))}</p>
    {current.status === "refund_requested" ? <>
      <p>{t("Hubungi admin sebelum batas klaim dan sertakan screenshot sebagai bukti pendukung.", "Contact admin before the deadline and include your screenshot.")}</p>
      {current.whatsappUrl && !expired && <a className="btn btn-primary" href={current.whatsappUrl} target="_blank" rel="noopener noreferrer">WhatsApp Admin</a>}
    </> : choice ? <>
      <p>{t("Konfirmasi pilihan ini. Pilihan yang sudah diproses tidak dapat diubah.", "Confirm this choice. It cannot be changed after processing.")}</p>
      <button className="btn btn-primary" disabled={busy} onClick={() => void submit()}>{t("Konfirmasi", "Confirm")}</button>
      <button className="btn btn-secondary" disabled={busy} onClick={() => setChoice(null)}>{t("Kembali", "Back")}</button>
    </> : <>
      <p>{t("Pilih refund 65% dari harga penuh atau konversi seluruh harga ke kredit AI.", "Choose a 65% refund or convert the full purchase price into AI credits.")}</p>
      <p>{t("Batas menghubungi admin", "Contact deadline")}: {new Date(current.claim_deadline).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })} WIB</p>
      <button className="btn btn-secondary" disabled={expired} onClick={() => setChoice("refund")}>Refund {rupiah(refund)}</button>
      <button className="btn btn-primary" disabled={!current.proposed_credit} onClick={() => setChoice("credit")}>
        {t("Konversi kredit", "Convert to credits")} {current.proposed_credit ? Number(current.proposed_credit).toLocaleString("id-ID") : ""}
      </button>
    </>}
    {error && <p role="alert">{error}</p>}
  </Modal>;
}
