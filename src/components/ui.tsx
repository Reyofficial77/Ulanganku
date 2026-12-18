import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { ExamStatus } from "../lib/api";
import { getStatusLabel } from "../lib/format";
import { usePreferences } from "../lib/preferences";
import { Icon } from "./Icon";

export function Modal({
  title,
  description,
  onClose,
  children,
  footer,
  icon = "link",
  wide = false,
  danger = false,
}: {
  title: string;
  description?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  icon?: "link" | "alert" | "trash" | "check" | "file" | "edit" | "image" | "help" | "settings" | "ban" | "message" | "users" | "lock" | "shield";
  wide?: boolean;
  danger?: boolean;
}) {
  const { t } = usePreferences();
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descId = useId();
  // Simpan onClose terbaru di ref agar efek di bawah tidak berjalan ulang
  // setiap kali parent re-render (mis. saat mengetik di input dalam modal).
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const FOCUSABLE_SELECTOR =
      'a[href], button:not(:disabled), input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

    const getFocusable = () =>
      Array.from(ref.current?.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR) ?? []).filter(
        (el) => el.offsetParent !== null || el === document.activeElement,
      );

    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = getFocusable();
      if (focusable.length === 0) {
        event.preventDefault();
        ref.current?.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const current = document.activeElement as HTMLElement | null;
      if (event.shiftKey) {
        if (!current || current === first || !ref.current?.contains(current)) {
          event.preventDefault();
          last.focus();
        }
      } else if (!current || current === last || !ref.current?.contains(current)) {
        event.preventDefault();
        first.focus();
      }
    };

    window.addEventListener("keydown", onKey);
    const initial = ref.current?.querySelector<HTMLElement>("input:not(:disabled):not([type='hidden']), textarea:not(:disabled), select:not(:disabled), button:not(:disabled)");
    if (initial) initial.focus();
    else ref.current?.focus();

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
      previous?.focus?.();
    };
  }, []);

  return (
    <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div
        className={wide ? "modal modal-wide" : "modal"}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descId : undefined}
        tabIndex={-1}
        ref={ref}
      >
        <div className="modal-header">
          <div className="modal-title">
            <div className={danger || icon === "ban" ? "modal-icon modal-icon-danger" : "modal-icon"}><Icon name={icon} size={18} /></div>
            <div>
              <h2 id={titleId}>{title}</h2>
              {description && <p id={descId}>{description}</p>}
            </div>
          </div>
          <button type="button" className="icon-button" aria-label={t("Tutup", "Close")} onClick={onClose}>
            <Icon name="close" size={18} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-footer">{footer}</div>}
      </div>
    </div>
  );
}

export function StatusBadge({ status }: { status: ExamStatus }) {
  usePreferences();
  return <em className={`badge badge-${status}`}>{getStatusLabel(status)}</em>;
}

export function Spinner({ label }: { label?: string }) {
  const { t } = usePreferences();
  return (
    <div className="spinner-wrap" role="status">
      <span className="spinner" aria-hidden="true" />
      {label ?? t("Memuat...", "Loading...")}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const { t } = usePreferences();
  return (
    <div className="empty-state">
      <div className="empty-icon empty-icon-danger"><Icon name="alert" size={22} /></div>
      <h3>{t("Terjadi masalah", "Something went wrong")}</h3>
      <p>{message}</p>
      {onRetry && (
        <button type="button" className="btn btn-outline" onClick={onRetry}>
          <Icon name="refresh" size={15} /> {t("Coba lagi", "Try again")}
        </button>
      )}
    </div>
  );
}

export function EmptyState({
  icon = "file",
  title,
  text,
  action,
}: {
  icon?: "file" | "users" | "chart" | "search" | "message" | "lock";
  title: string;
  text: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <div className="empty-icon"><Icon name={icon} size={22} /></div>
      <h3>{title}</h3>
      <p>{text}</p>
      {action}
    </div>
  );
}

export function Avatar({ name, picture, size = 36 }: { name: string; picture?: string | null; size?: number }) {
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [picture]);

  const label =
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join("") || "?";
  return picture && !imgError ? (
    <img
      className="avatar-img"
      src={picture}
      alt=""
      width={size}
      height={size}
      style={{ width: size, height: size }}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setImgError(true)}
    />
  ) : (
    <span className="avatar-fallback" aria-hidden="true" style={{ width: size, height: size, fontSize: size * 0.36 }}>
      {label}
    </span>
  );
}
