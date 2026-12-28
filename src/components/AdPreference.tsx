import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { usePreferences } from "../lib/preferences";

export default function AdPreference() {
  const { t } = usePreferences();
  const [hidden, setHidden] = useState<boolean | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { void api<{ hideAds: boolean }>("/dashboard-content").then((v) => setHidden(v.hideAds)).catch(() => {}); }, []);
  if (hidden === null) return null;
  return <div className="ai-ad-check"><label><input type="checkbox" checked={hidden} onChange={(e) => {
    const next = e.target.checked;
    void api("/dashboard-content/preferences", { method: "PUT", body: { hideAds: next } })
      .then(() => { setHidden(next); setError(""); }).catch((cause: Error) => setError(cause.message));
  }} /> {t("Jangan tampilkan iklan", "Do not show ads")}</label>{error && <p role="alert">{error}</p>}</div>;
}
