import { useEffect, useState, type CSSProperties } from "react";
import { usePreferences } from "../lib/preferences";

export function useSlowLoading(active: boolean, delayMs = 3500) {
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    if (!active) {
      setSlow(false);
      return;
    }
    const timer = window.setTimeout(() => setSlow(true), delayMs);
    return () => window.clearTimeout(timer);
  }, [active, delayMs]);

  return slow;
}

export function Skeleton({
  width,
  height = 14,
  radius,
  className = "",
  style,
}: {
  width?: number | string;
  height?: number | string;
  radius?: number | string;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <span
      aria-hidden="true"
      className={`skeleton ${className}`.trim()}
      style={{
        width,
        height,
        borderRadius: radius,
        ...style,
      }}
    />
  );
}

function SlowLoadingBanner({ label }: { label?: string }) {
  const { t } = usePreferences();
  const slow = useSlowLoading(true, 3500);
  if (!slow) return null;
  return (
    <div className="skeleton-slow-hint" role="status" aria-live="polite">
      <span className="spinner" aria-hidden="true" />
      <span>{label ?? t("Masih memuat data, mohon tunggu sebentar...", "Still loading data, please wait a moment...")}</span>
    </div>
  );
}

export function PageSkeleton({ fullScreen = false, label }: { fullScreen?: boolean; label?: string }) {
  const { t } = usePreferences();
  return (
    <div
      className={fullScreen ? "route-skeleton" : "page-content"}
      role="status"
      aria-busy="true"
      aria-label={label ?? t("Memuat halaman...", "Loading page...")}
    >
      <div className="skeleton-container">
        <SlowLoadingBanner label={label} />
        <div className="skeleton-stack" style={{ marginBottom: 22 }}>
          <Skeleton width={110} height={12} />
          <Skeleton width="42%" height={28} />
          <Skeleton width="60%" height={14} />
        </div>
        <div className="metric-grid">
          {Array.from({ length: 4 }).map((_, i) => (
            <div className="metric" key={i}>
              <Skeleton width={42} height={42} radius={10} />
              <div className="skeleton-stack" style={{ flex: 1 }}>
                <Skeleton width="65%" height={12} />
                <Skeleton width="45%" height={24} />
                <Skeleton width="80%" height={11} />
              </div>
            </div>
          ))}
        </div>
        <div className="panel">
          <div className="skeleton-row" style={{ marginBottom: 16 }}>
            <Skeleton width={180} height={18} />
            <Skeleton width={140} height={34} radius={8} />
          </div>
          {Array.from({ length: 4 }).map((_, i) => (
            <div className="skeleton-list-item" key={i}>
              <Skeleton width={36} height={36} radius={999} />
              <div className="skeleton-stack" style={{ flex: 1 }}>
                <Skeleton width="38%" height={14} />
                <Skeleton width="58%" height={12} />
              </div>
              <Skeleton width={72} height={24} radius={999} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function DashboardHomeSkeleton() {
  const { t } = usePreferences();
  return (
    <div role="status" aria-busy="true" aria-label={t("Memuat ringkasan dashboard...", "Loading dashboard summary...")}>
      <SlowLoadingBanner />
      <section className="metric-grid">
        {Array.from({ length: 4 }).map((_, i) => (
          <div className="metric" key={i}>
            <Skeleton width={42} height={42} radius={10} />
            <div className="skeleton-stack" style={{ flex: 1 }}>
              <Skeleton width="62%" height={12} />
              <Skeleton width="42%" height={24} />
              <Skeleton width="78%" height={11} />
            </div>
          </div>
        ))}
      </section>

      <div className="dashboard-grid">
        <section className="panel">
          <div className="skeleton-row" style={{ marginBottom: 16 }}>
            <div className="skeleton-stack" style={{ flex: 1 }}>
              <Skeleton width={96} height={11} />
              <Skeleton width="55%" height={18} />
            </div>
            <Skeleton width={80} height={14} />
          </div>
          {Array.from({ length: 3 }).map((_, i) => (
            <div className="skeleton-list-item" key={i}>
              <Skeleton width={44} height={44} radius={10} />
              <div className="skeleton-stack" style={{ flex: 1 }}>
                <Skeleton width="55%" height={15} />
                <Skeleton width="42%" height={12} />
                <Skeleton width="100%" height={6} radius={99} />
              </div>
              <Skeleton width={74} height={34} radius={8} />
            </div>
          ))}
        </section>

        <section className="panel">
          <div className="skeleton-row" style={{ marginBottom: 16 }}>
            <Skeleton width={140} height={18} />
            <Skeleton width={92} height={30} radius={8} />
          </div>
          {Array.from({ length: 4 }).map((_, i) => (
            <div className="skeleton-list-item" key={i}>
              <Skeleton width={32} height={32} radius={999} />
              <div className="skeleton-stack" style={{ flex: 1 }}>
                <Skeleton width="88%" height={13} />
                <Skeleton width="40%" height={11} />
              </div>
            </div>
          ))}
        </section>
      </div>

      <section className="panel">
        <div className="skeleton-row" style={{ marginBottom: 16 }}>
          <div className="skeleton-stack" style={{ flex: 1 }}>
            <Skeleton width={160} height={18} />
            <Skeleton width={220} height={13} />
          </div>
          <Skeleton width={80} height={14} />
        </div>
        {Array.from({ length: 4 }).map((_, i) => (
          <div className="skeleton-list-item" key={i}>
            <div className="skeleton-stack" style={{ flex: 1 }}>
              <Skeleton width="45%" height={14} />
              <Skeleton width="28%" height={12} />
            </div>
            <Skeleton width={68} height={24} radius={999} />
          </div>
        ))}
      </section>
    </div>
  );
}

export function ExamListSkeleton() {
  const { t } = usePreferences();
  return (
    <section className="panel" role="status" aria-busy="true" aria-label={t("Memuat daftar ulangan...", "Loading exam list...")}>
      <SlowLoadingBanner />
      <div className="list-toolbar">
        <div className="skeleton-row" style={{ gap: 8 }}>
          <Skeleton width={84} height={36} radius={8} />
          <Skeleton width={78} height={36} radius={8} />
          <Skeleton width={76} height={36} radius={8} />
        </div>
        <Skeleton width={240} height={38} radius={8} />
      </div>
      {Array.from({ length: 6 }).map((_, i) => (
        <div className="skeleton-list-item" key={i}>
          <div className="skeleton-stack" style={{ flex: 1 }}>
            <Skeleton width={`${42 + (i % 3) * 14}%`} height={15} />
            <Skeleton width={`${26 + (i % 2) * 12}%`} height={12} />
          </div>
          <Skeleton width={56} height={14} className="hide-sm" />
          <Skeleton width={40} height={14} className="hide-sm" />
          <Skeleton width={74} height={24} radius={999} />
        </div>
      ))}
    </section>
  );
}

export function ResultsSkeleton() {
  const { t } = usePreferences();
  return (
    <div role="status" aria-busy="true" aria-label={t("Memuat hasil dan analitik...", "Loading results and analytics...")}>
      <SlowLoadingBanner />
      <section className="results-header">
        <div className="skeleton-stack" style={{ flex: 1 }}>
          <Skeleton width={140} height={12} />
          <Skeleton width="48%" height={28} />
          <Skeleton width="34%" height={14} />
        </div>
        <Skeleton width={190} height={54} radius={10} />
      </section>

      <section className="results-metrics">
        {Array.from({ length: 4 }).map((_, i) => (
          <article key={i}>
            <Skeleton width="62%" height={12} />
            <Skeleton width="40%" height={28} style={{ marginTop: 8, marginBottom: 6 }} />
            <Skeleton width="54%" height={12} />
          </article>
        ))}
      </section>

      <div className="results-layout">
        <section className="panel">
          <div className="list-toolbar">
            <div className="skeleton-stack" style={{ flex: 1 }}>
              <Skeleton width={140} height={18} />
              <Skeleton width={240} height={13} />
            </div>
            <Skeleton width={240} height={38} radius={8} />
          </div>
          <div className="skeleton-row" style={{ gap: 8, marginBottom: 14 }}>
            <Skeleton width={84} height={34} radius={8} />
            <Skeleton width={88} height={34} radius={8} />
            <Skeleton width={116} height={34} radius={8} />
            <Skeleton width={96} height={34} radius={8} />
          </div>
          <div className="participant-list">
            {Array.from({ length: 5 }).map((_, i) => (
              <div className="participant-card" key={i}>
                <div className="participant-card-top">
                  <div className="participant-card-info" style={{ flex: 1 }}>
                    <Skeleton width={36} height={36} radius={999} />
                    <div className="skeleton-stack" style={{ flex: 1 }}>
                      <Skeleton width={`${36 + (i % 3) * 14}%`} height={15} />
                      <Skeleton width={`${48 + (i % 2) * 16}%`} height={12} />
                    </div>
                  </div>
                  <Skeleton width={46} height={24} radius={6} />
                </div>
                <div className="participant-card-foot">
                  <Skeleton width={88} height={24} radius={999} />
                  <div className="skeleton-row" style={{ gap: 8 }}>
                    <Skeleton width={84} height={32} radius={8} />
                    <Skeleton width={116} height={32} radius={8} />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>

        <aside className="results-side">
          <section className="panel">
            <div className="skeleton-row" style={{ marginBottom: 16 }}>
              <Skeleton width={120} height={18} />
              <Skeleton width={60} height={13} />
            </div>
            {Array.from({ length: 5 }).map((_, i) => (
              <div className="distribution-row" key={i}>
                <Skeleton width={46} height={12} />
                <Skeleton width="100%" height={10} radius={99} />
                <Skeleton width={20} height={12} />
              </div>
            ))}
          </section>
        </aside>
      </div>
    </div>
  );
}

export function EditorSkeleton() {
  const { t } = usePreferences();
  return (
    <div role="status" aria-busy="true" aria-label={t("Memuat editor ulangan...", "Loading exam editor...")}>
      <SlowLoadingBanner />
      <div className="editor-heading skeleton-stack">
        <Skeleton width={90} height={22} radius={999} />
        <Skeleton width="52%" height={32} />
        <Skeleton width="38%" height={14} />
      </div>
      <div className="editor-layout">
        <aside className="question-outline">
          <div className="skeleton-row" style={{ marginBottom: 12 }}>
            <Skeleton width={76} height={12} />
            <Skeleton width={28} height={20} radius={99} />
          </div>
          <div className="skeleton-stack" style={{ gap: 8 }}>
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} width="100%" height={34} radius={8} />
            ))}
          </div>
        </aside>
        <div className="question-canvas">
          {Array.from({ length: 2 }).map((_, i) => (
            <div className="question-card skeleton-stack" style={{ gap: 14 }} key={i}>
              <div className="skeleton-row">
                <Skeleton width={30} height={30} radius={8} />
                <Skeleton width="55%" height={18} />
              </div>
              <Skeleton width="100%" height={68} radius={8} />
              <Skeleton width="100%" height={42} radius={8} />
              <Skeleton width="100%" height={42} radius={8} />
            </div>
          ))}
        </div>
        <aside className="settings-panel skeleton-stack" style={{ gap: 14 }}>
          <Skeleton width={130} height={16} />
          <Skeleton width="100%" height={42} radius={8} />
          <Skeleton width="100%" height={42} radius={8} />
          <Skeleton width="100%" height={42} radius={8} />
        </aside>
      </div>
    </div>
  );
}

export function SubmissionModalSkeleton() {
  const { t } = usePreferences();
  return (
    <div role="status" aria-busy="true" aria-label={t("Memuat jawaban murid...", "Loading student answers...")}>
      <SlowLoadingBanner />
      {Array.from({ length: 3 }).map((_, i) => (
        <div className="review-item skeleton-stack" style={{ gap: 12 }} key={i}>
          <div className="skeleton-row">
            <Skeleton width={30} height={30} radius={8} />
            <Skeleton width={160} height={14} />
            <Skeleton width={96} height={22} radius={999} style={{ marginLeft: "auto" }} />
          </div>
          <Skeleton width="86%" height={16} />
          <Skeleton width="100%" height={40} radius={8} />
          <Skeleton width="100%" height={40} radius={8} />
        </div>
      ))}
    </div>
  );
}

export function FormPanelSkeleton({ rows = 3 }: { rows?: number }) {
  const { t } = usePreferences();
  return (
    <div className="panel skeleton-stack" style={{ gap: 16 }} role="status" aria-busy="true" aria-label={t("Memuat pengaturan...", "Loading settings...")}>
      <SlowLoadingBanner />
      <Skeleton width={180} height={18} />
      {Array.from({ length: rows }).map((_, i) => (
        <div className="skeleton-stack" style={{ gap: 8 }} key={i}>
          <Skeleton width={120} height={13} />
          <Skeleton width="100%" height={42} radius={8} />
        </div>
      ))}
    </div>
  );
}

export function StudentExamSkeleton() {
  const { t } = usePreferences();
  return (
    <div className="student-card skeleton-stack" style={{ gap: 16 }} role="status" aria-busy="true" aria-label={t("Memuat ulangan...", "Loading exam...")}>
      <SlowLoadingBanner />
      <Skeleton width="100%" height={140} radius={10} />
      <Skeleton width="64%" height={26} />
      <Skeleton width="88%" height={14} />
      <Skeleton width="72%" height={14} />
      <Skeleton width="100%" height={44} radius={8} />
      <Skeleton width={160} height={44} radius={8} />
    </div>
  );
}

export function TemplateCatalogSkeleton({ detail = false }: { detail?: boolean }) {
  const { t } = usePreferences();
  if (detail) {
    return (
      <div className="template-detail-layout" role="status" aria-busy="true" aria-label={t("Memuat detail template...", "Loading template details...")}>
        <SlowLoadingBanner />
        <div className="template-detail-main">
          <div className="panel skeleton-stack" style={{ gap: 14 }}>
            <Skeleton width={160} height={14} />
            <Skeleton width="66%" height={30} />
            <Skeleton width={180} height={22} />
            <Skeleton width="88%" height={14} />
            <div className="skeleton-row" style={{ gap: 8 }}>
              <Skeleton width={160} height={38} radius={8} />
              <Skeleton width={110} height={38} radius={8} />
            </div>
          </div>
        </div>
        <aside className="template-detail-aside">
          <div className="panel skeleton-stack" style={{ gap: 12 }}>
            <Skeleton width="50%" height={18} />
            <Skeleton width="100%" height={14} />
            <Skeleton width="100%" height={14} />
            <Skeleton width="100%" height={14} />
          </div>
        </aside>
      </div>
    );
  }
  return (
    <div role="status" aria-busy="true" aria-label={t("Memuat katalog template...", "Loading template catalog...")}>
      <SlowLoadingBanner />
      <div className="template-grid">
        {Array.from({ length: 6 }).map((_, i) => (
          <div className="template-card" key={i}>
            <div className="template-card-main" style={{ cursor: "default" }}>
              <div className="skeleton-stack" style={{ gap: 10 }}>
                <Skeleton width="54%" height={14} />
                <Skeleton width="78%" height={18} />
                <Skeleton width="94%" height={13} />
                <Skeleton width="68%" height={13} />
                <Skeleton width="40%" height={18} />
              </div>
              <Skeleton width={14} height={14} />
            </div>
            <div className="template-card-actions">
              <Skeleton width={96} height={32} radius={8} />
              <Skeleton width={88} height={32} radius={8} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function ChatSkeleton({ label }: { label?: string }) {
  const { t } = usePreferences();
  return (
    <div
      className="chat-shell-wrap"
      role="status"
      aria-busy="true"
      aria-label={label ?? t("Memuat percakapan...", "Loading conversations...")}
    >
      <div className="chat-layout">
        <aside className="chat-list-pane">
          <div className="chat-list-controls">
            <div className="chat-list-actions-row">
              <Skeleton width={40} height={40} radius={8} className="chat-mobile-nav-btn" />
              <div className="chat-list-actions">
                <Skeleton width="100%" height={34} radius={8} />
                <Skeleton width="100%" height={34} radius={8} />
              </div>
            </div>
            <Skeleton width="100%" height={36} radius={8} />
            <div className="chat-filter-pills">
              <Skeleton width={64} height={34} radius={99} />
              <Skeleton width={96} height={34} radius={99} />
              <Skeleton width={60} height={34} radius={99} />
            </div>
          </div>
          <div className="chat-list-scroll">
            {Array.from({ length: 6 }).map((_, i) => (
              <div className="chat-thread-item" key={i} style={{ cursor: "default" }}>
                <Skeleton width={40} height={40} radius={999} />
                <div className="chat-thread-main">
                  <div className="chat-thread-top">
                    <Skeleton width={`${44 + (i % 3) * 14}%`} height={14} />
                    <Skeleton width={34} height={11} />
                  </div>
                  <Skeleton width={`${58 + (i % 2) * 18}%`} height={12} />
                </div>
              </div>
            ))}
          </div>
        </aside>

        <div className="chat-resize-handle" aria-hidden="true" />

        <section className="chat-room-pane">
          <header className="chat-room-header">
            <Skeleton width={38} height={38} radius={999} />
            <div className="skeleton-stack" style={{ flex: 1, gap: 6 }}>
              <Skeleton width={160} height={15} />
              <Skeleton width={110} height={12} />
            </div>
            <Skeleton width={34} height={34} radius={8} />
          </header>
          <div className="chat-messages-scroll" style={{ gap: 12 }}>
            <SlowLoadingBanner label={label} />
            <div style={{ display: "flex", justifyContent: "flex-start" }}>
              <Skeleton width="46%" height={48} radius={8} />
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <Skeleton width="38%" height={42} radius={8} />
            </div>
            <div style={{ display: "flex", justifyContent: "flex-start" }}>
              <Skeleton width="54%" height={64} radius={8} />
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <Skeleton width="44%" height={46} radius={8} />
            </div>
          </div>
          <div className="chat-composer-wrap">
            <div className="chat-composer-row">
              <Skeleton width="100%" height={42} radius={22} />
              <Skeleton width={42} height={42} radius={999} />
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

export function ProSettingsSkeleton({ tab = "branding" }: { tab?: "branding" | "school" }) {
  const { t } = usePreferences();
  if (tab === "school") {
    return (
      <div className="settings-stack" role="status" aria-busy="true" aria-label={t("Memuat paket sekolah...", "Loading school plan...")}>
        <SlowLoadingBanner />
        <section className="panel skeleton-stack" style={{ gap: 16 }}>
          <div className="skeleton-stack" style={{ gap: 8 }}>
            <Skeleton width="46%" height={20} />
            <Skeleton width="72%" height={13} />
          </div>
          <div className="school-tier-grid">
            {Array.from({ length: 3 }).map((_, i) => (
              <div className="school-tier-card" key={i}>
                <Skeleton width="55%" height={15} />
                <Skeleton width="40%" height={22} />
                <Skeleton width="88%" height={12} />
              </div>
            ))}
          </div>
          <div className="skeleton-row" style={{ gap: 10 }}>
            <Skeleton width={170} height={38} radius={8} />
            <Skeleton width={150} height={38} radius={8} />
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="pro-layout" role="status" aria-busy="true" aria-label={t("Memuat fitur PRO...", "Loading PRO features...")}>
      <section className="panel skeleton-stack" style={{ gap: 16 }}>
        <SlowLoadingBanner />
        <div className="skeleton-stack" style={{ gap: 6 }}>
          <Skeleton width={160} height={18} />
          <Skeleton width="68%" height={13} />
        </div>
        <div className="skeleton-stack" style={{ gap: 8 }}>
          <Skeleton width={110} height={13} />
          <Skeleton width="100%" height={42} radius={8} />
        </div>
        <div className="skeleton-row" style={{ gap: 12 }}>
          <Skeleton width={56} height={56} radius={10} />
          <Skeleton width={120} height={34} radius={8} />
        </div>
        <div className="skeleton-row" style={{ gap: 8 }}>
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} width={28} height={28} radius={999} />
          ))}
        </div>
        <Skeleton width={150} height={40} radius={8} />
      </section>
      <section className="panel skeleton-stack" style={{ gap: 14 }}>
        <Skeleton width={120} height={18} />
        <Skeleton width="100%" height={220} radius={12} />
      </section>
    </div>
  );
}

export function SettingsSkeleton() {
  const { t } = usePreferences();
  return (
    <div className="settings-stack" role="status" aria-busy="true" aria-label={t("Memuat pengaturan...", "Loading settings...")}>
      <SlowLoadingBanner />
      <section className="panel skeleton-stack" style={{ gap: 18 }}>
        <div className="skeleton-row">
          <div className="skeleton-stack" style={{ flex: 1, gap: 6 }}>
            <Skeleton width={180} height={18} />
            <Skeleton width="54%" height={13} />
          </div>
          <Skeleton width={82} height={32} radius={8} />
        </div>
        <div className="theme-options">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} width="100%" height={56} radius={8} />
          ))}
        </div>
        <div className="skeleton-stack" style={{ gap: 10 }}>
          <Skeleton width={100} height={13} />
          <div className="skeleton-row" style={{ gap: 10 }}>
            <Skeleton width={46} height={38} radius={8} />
            <Skeleton width={110} height={38} radius={8} />
          </div>
          <div className="skeleton-row" style={{ gap: 8 }}>
            {Array.from({ length: 7 }).map((_, i) => (
              <Skeleton key={i} width={28} height={28} radius={999} />
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}

export function CheckoutSkeleton() {
  const { t } = usePreferences();
  return (
    <div className="checkout-grid" role="status" aria-busy="true" aria-label={t("Memuat checkout...", "Loading checkout...")}>
      <div className="checkout-left">
        <SlowLoadingBanner />
        <div className="checkout-section">
          <Skeleton width={120} height={18} />
          <Skeleton width="100%" height={42} radius={10} />
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} width="100%" height={68} radius={12} />
          ))}
        </div>
        <div className="checkout-section">
          <Skeleton width={110} height={18} />
          <div className="pay-method-grid">
            <Skeleton width="100%" height={70} radius={12} />
            <Skeleton width="100%" height={70} radius={12} />
          </div>
        </div>
        <div className="checkout-section">
          <Skeleton width={140} height={18} />
          <Skeleton width="100%" height={58} radius={12} />
          <Skeleton width="100%" height={58} radius={12} />
        </div>
      </div>
      <aside className="checkout-right">
        <div className="checkout-summary-card">
          <Skeleton width="58%" height={24} />
          <div className="skeleton-stack" style={{ gap: 10 }}>
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} width={`${76 + (i % 2) * 14}%`} height={14} />
            ))}
          </div>
          <div className="skeleton-stack" style={{ gap: 8, paddingTop: 12, borderTop: "1px solid var(--line)" }}>
            <Skeleton width="100%" height={14} />
            <Skeleton width="100%" height={14} />
            <Skeleton width="100%" height={18} />
          </div>
          <Skeleton width="100%" height={46} radius={999} />
        </div>
      </aside>
    </div>
  );
}
