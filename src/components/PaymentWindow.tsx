import { useEffect, useState, type ReactNode } from "react";
import { usePreferences } from "../lib/preferences";

export default function PaymentWindow({ expiresAt, href, children, className }: {
  expiresAt: string;
  href: string;
  children: ReactNode;
  className?: string;
}) {
  const { t } = usePreferences();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.ceil((Date.parse(expiresAt) - now) / 1000));
  const remaining = String(Math.floor(seconds / 60)).padStart(2, "0") + ":" + String(seconds % 60).padStart(2, "0");
  return <div>
    <p role="status">{seconds > 0
      ? t("Sisa waktu pembayaran", "Payment time remaining") + ": " + remaining
      : t("Sesi pembayaran berakhir. Buat pesanan baru jika belum membayar.", "Payment session expired. Create a new order if you have not paid.")}</p>
    {seconds > 0 && <a href={href} target="_blank" rel="noopener noreferrer" className={className}>{children}</a>}
  </div>;
}
