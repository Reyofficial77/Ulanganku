import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { usePreferences } from "../lib/preferences";
import { Modal } from "./ui";
import MarkdownContent from "./MarkdownContent";
import ConversionNotice, { type ConversionClaim } from "./ConversionNotice";

type Notice = { id: string; title: string; body: string; image_url?: string | null; severity?: string };
type Content = { ad: Notice | null; announcements: Notice[]; hideAds: boolean };

export default function DashboardNotices() {
  const { t } = usePreferences();
  const [content, setContent] = useState<Content | null>(null);
  const [index, setIndex] = useState(0);
  const [adClosed, setAdClosed] = useState(false);
  const [error, setError] = useState("");
  const [claims, setClaims] = useState<ConversionClaim[]>([]);
  useEffect(() => {
    let active = true;
    void api<Content>("/dashboard-content").then((data) => { if (active) setContent(data); }).catch(() => {});
    void api<{ claims: ConversionClaim[] }>("/ai/conversions").then((v) => { if (active) setClaims(v.claims); }).catch(() => {});
    return () => { active = false; };
  }, []);
  if (!content) return null;
  const announcement = content.announcements[index];
  if (announcement) return <Modal icon="alert" title={announcement.title} onClose={() => setIndex(index + 1)}
    footer={<button className="btn btn-primary" onClick={() => setIndex(index + 1)}>{t("Tutup", "Close")}</button>}>
    <p className="notice">{announcement.severity}</p><MarkdownContent content={announcement.body} />
  </Modal>;
  if (claims[0]) return <ConversionNotice key={claims[0].id} claim={claims[0]} onDone={() => setClaims((prev) => prev.slice(1))} />;
  const ad = content.ad;
  if (!ad || adClosed || content.hideAds) return null;
  return <Modal title={ad.title} icon="image" onClose={() => setAdClosed(true)}
    footer={<button className="btn btn-primary" onClick={() => setAdClosed(true)}>{t("Tutup", "Close")}</button>}>
    {ad.image_url && /^https:\/\//i.test(ad.image_url) && <img className="dashboard-ad-image" src={ad.image_url} alt="" />}
    <MarkdownContent content={ad.body} />
    <label className="ai-ad-check"><input type="checkbox" onChange={(e) => {
      if (!e.target.checked) return;
      void api("/dashboard-content/preferences", { method: "PUT", body: { hideAds: true } })
        .then(() => { setContent({ ...content, hideAds: true }); setAdClosed(true); })
        .catch((cause: Error) => setError(cause.message));
    }} /> {t("Jangan tampilkan iklan", "Do not show ads")}</label>
    {error && <p role="alert">{error}</p>}
  </Modal>;
}
