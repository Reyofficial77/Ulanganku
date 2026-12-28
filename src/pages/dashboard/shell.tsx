import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type TouchEvent as ReactTouchEvent,
} from "react";
import { Avatar, Modal } from "../../components/ui";
import { Brand, Icon } from "../../components/Icon";
import { api, type Exam, type User } from "../../lib/api";
import { usePreferences } from "../../lib/preferences";
import { Link, navigate, useLocation } from "../../lib/router";
import DashboardNotices from "../../components/DashboardNotices";
import ProCard from "./ProCard";

const SIDEBAR_WIDTH_KEY = "ulanganku_dashboard_sidebar_width";
const SIDEBAR_HIDDEN_KEY = "ulanganku_dashboard_sidebar_hidden";
const DEFAULT_SIDEBAR_WIDTH = 248;
const MIN_SIDEBAR_WIDTH = 208;
const MAX_SIDEBAR_WIDTH = 360;
const MIN_WORKSPACE_WIDTH = 520;
const HIDE_SIDEBAR_THRESHOLD = 140;
const REOPEN_SIDEBAR_THRESHOLD = 164;
const MOBILE_MEDIA_QUERY = "(max-width: 960px)";

function getMaxSidebarWidth(viewportWidth?: number): number {
  const vw = viewportWidth ?? (typeof window !== "undefined" ? window.innerWidth : 0);
  if (!vw || vw <= 0) return MAX_SIDEBAR_WIDTH;
  return Math.max(
    MIN_SIDEBAR_WIDTH,
    Math.min(MAX_SIDEBAR_WIDTH, Math.floor(Math.min(vw * 0.35, vw - MIN_WORKSPACE_WIDTH))),
  );
}

function clampSidebarWidth(width: number, maxWidth = MAX_SIDEBAR_WIDTH): number {
  return Math.max(MIN_SIDEBAR_WIDTH, Math.min(maxWidth, Math.round(width)));
}

function readInitialSidebarWidth(): number {
  try {
    const raw = Number(localStorage.getItem(SIDEBAR_WIDTH_KEY));
    if (Number.isFinite(raw) && raw >= MIN_SIDEBAR_WIDTH && raw <= MAX_SIDEBAR_WIDTH) {
      return Math.round(raw);
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_SIDEBAR_WIDTH;
}

function readInitialSidebarHidden(): boolean {
  try {
    return localStorage.getItem(SIDEBAR_HIDDEN_KEY) === "1";
  } catch {
    return false;
  }
}

function persistSidebarWidth(width: number) {
  try {
    localStorage.setItem(SIDEBAR_WIDTH_KEY, String(width));
  } catch {
    // ignore storage errors
  }
}

function persistSidebarHidden(hidden: boolean) {
  try {
    localStorage.setItem(SIDEBAR_HIDDEN_KEY, hidden ? "1" : "0");
  } catch {
    // ignore storage errors
  }
}

type ShellContext = {
  menuOpen: boolean;
  sidebarHidden: boolean;
  menuExpanded: boolean;
  openMenu: () => void;
  createExam: () => Promise<void>;
  creating: boolean;
  notify: (message: string) => void;
};

const Ctx = createContext<ShellContext>({
  menuOpen: false,
  sidebarHidden: false,
  menuExpanded: false,
  openMenu: () => {},
  createExam: async () => {},
  creating: false,
  notify: () => {},
});

export const useShell = () => useContext(Ctx);

export function Topbar({ title, children }: { title: ReactNode; children?: ReactNode }) {
  const { menuExpanded, openMenu } = useShell();
  const { t } = usePreferences();
  return (
    <header className="topbar">
      <button
        type="button"
        className="mobile-menu"
        aria-label={menuExpanded ? t("Tutup menu navigasi", "Close navigation menu") : t("Buka menu navigasi", "Open navigation menu")}
        aria-expanded={menuExpanded}
        aria-controls="dashboard-sidebar"
        onClick={openMenu}
      >
        <Icon name="menu" size={20} />
      </button>
      <div className="topbar-title">{title}</div>
      <div className="topbar-actions">{children}</div>
    </header>
  );
}

export function Shell({ user, onLogout, children }: { user: User; onLogout: () => void | Promise<void>; children: ReactNode }) {
  const { pathname } = useLocation();
  const { prefs, setLanguage, t } = usePreferences();
  const [menuOpen, setMenuOpen] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState<number>(readInitialSidebarWidth);
  const [maxSidebarWidth, setMaxSidebarWidth] = useState<number>(() => getMaxSidebarWidth());
  const [sidebarHidden, setSidebarHidden] = useState<boolean>(readInitialSidebarHidden);
  const [resizingSidebar, setResizingSidebar] = useState(false);
  const [collapseHint, setCollapseHint] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(() =>
    typeof window !== "undefined" ? window.matchMedia(MOBILE_MEDIA_QUERY).matches : false,
  );
  const [mobileDragX, setMobileDragX] = useState<number | null>(null);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const toastTimer = useRef<number>(0);
  const accountWrapRef = useRef<HTMLDivElement>(null);
  const sidebarRef = useRef<HTMLElement>(null);
  const sidebarCloseRef = useRef<HTMLButtonElement>(null);
  const menuReturnFocusRef = useRef<HTMLElement | null>(null);
  const resizeCleanupRef = useRef<(() => void) | null>(null);
  const mobileDragXRef = useRef<number | null>(null);
  const mobileSwipeRef = useRef<{
    startX: number;
    startY: number;
    startTime: number;
    locked: "x" | "y" | null;
    width: number;
  } | null>(null);
  const isChatRoute = pathname.startsWith("/dashboard/chat");

  useEffect(() => {
    const mql = window.matchMedia(MOBILE_MEDIA_QUERY);
    const syncLayout = () => {
      const mobile = mql.matches;
      setIsMobileViewport(mobile);
      if (!mobile) {
        mobileDragXRef.current = null;
        setMobileDragX(null);
        mobileSwipeRef.current = null;
      }
      const nextMax = getMaxSidebarWidth(window.innerWidth);
      setMaxSidebarWidth(nextMax);
      setSidebarWidth((prev) => clampSidebarWidth(prev, nextMax));
    };
    syncLayout();
    mql.addEventListener("change", syncLayout);
    window.addEventListener("resize", syncLayout);
    return () => {
      mql.removeEventListener("change", syncLayout);
      window.removeEventListener("resize", syncLayout);
      resizeCleanupRef.current?.();
      resizeCleanupRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!menuOpen) {
      mobileDragXRef.current = null;
      setMobileDragX(null);
      mobileSwipeRef.current = null;
    }
  }, [menuOpen]);

  useEffect(() => {
    setMenuOpen(false);
    setAccountMenuOpen(false);
    setLangMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!menuOpen) return;
    const isMobileViewport = window.matchMedia("(max-width: 960px)").matches;
    if (isMobileViewport) {
      menuReturnFocusRef.current = document.activeElement as HTMLElement | null;
      window.requestAnimationFrame(() => sidebarCloseRef.current?.focus());
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    const prevOverflow = document.body.style.overflow;
    if (isMobileViewport) {
      document.body.style.overflow = "hidden";
    }
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", onKeyDown);
      if (isMobileViewport) {
        menuReturnFocusRef.current?.focus?.();
        menuReturnFocusRef.current = null;
      }
    };
  }, [menuOpen]);

  useEffect(() => {
    if (!accountMenuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (accountWrapRef.current?.contains(event.target as Node)) return;
      setAccountMenuOpen(false);
      setLangMenuOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setAccountMenuOpen(false);
        setLangMenuOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [accountMenuOpen]);

  const notify = useCallback((message: string) => {
    setToast(message);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3500);
  }, []);

  useEffect(() => {
    let active = true;
    const loadUnread = async () => {
      if (document.visibilityState !== "visible" && active) return;
      try {
        const res = await api<{ unreadTotal: number }>("/messaging/sync?summaryOnly=1");
        if (active) setUnreadChatCount(Number(res.unreadTotal || 0));
      } catch {
        // Abaikan jika gagal sementara.
      }
    };

    void loadUnread();
    const timer = isChatRoute ? 0 : window.setInterval(() => void loadUnread(), 15_000);

    const onUnreadEvent = (event: Event) => {
      const detail = (event as CustomEvent<{ unreadTotal?: number }>).detail;
      if (typeof detail?.unreadTotal === "number") {
        setUnreadChatCount(detail.unreadTotal);
      } else {
        void loadUnread();
      }
    };
    window.addEventListener("ulanganku:chat-unread", onUnreadEvent);

    let channel: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== "undefined") {
        channel = new BroadcastChannel("ulanganku:chat-sync");
        channel.onmessage = (msg) => {
          if (typeof msg.data?.unreadTotal === "number") {
            setUnreadChatCount(msg.data.unreadTotal);
          } else {
            void loadUnread();
          }
        };
      }
    } catch {
      channel = null;
    }

    return () => {
      active = false;
      if (timer) window.clearInterval(timer);
      window.removeEventListener("ulanganku:chat-unread", onUnreadEvent);
      try {
        channel?.close();
      } catch {
        // ignore
      }
    };
  }, [isChatRoute]);

  useEffect(() => {
    const onPageHide = () => {
      try {
        void fetch("/api/messaging/offline", {
          method: "POST",
          credentials: "same-origin",
          keepalive: true,
          headers: { "Content-Type": "application/json" },
          body: "{}",
        }).catch(() => {});
      } catch {
        // ignore
      }
    };
    window.addEventListener("pagehide", onPageHide);
    return () => window.removeEventListener("pagehide", onPageHide);
  }, []);

  const createExam = useCallback(async () => {
    setCreating(true);
    try {
      const { exam } = await api<{ exam: Exam }>("/exams", { method: "POST", body: {} });
      navigate(`/dashboard/ulangan/${exam.id}`);
    } catch (error) {
      notify((error as Error).message);
    } finally {
      setCreating(false);
    }
  }, [notify]);

  const effectiveSidebarWidth = clampSidebarWidth(sidebarWidth, maxSidebarWidth);
  const menuExpanded = isMobileViewport ? menuOpen : !sidebarHidden;

  const openMenu = useCallback(() => {
    if (window.matchMedia(MOBILE_MEDIA_QUERY).matches) {
      setMenuOpen((open) => !open);
      return;
    }
    setSidebarHidden((hidden) => {
      const next = !hidden;
      persistSidebarHidden(next);
      return next;
    });
  }, []);

  const handleSidebarResizeStart = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      if (e.button !== 0 || isMobileViewport) return;
      e.preventDefault();
      resizeCleanupRef.current?.();
      const handleEl = e.currentTarget;
      const pointerId = e.pointerId;
      try {
        handleEl.setPointerCapture?.(pointerId);
      } catch {
        // ignore pointer capture failures
      }

      const startX = e.clientX;
      const startedHidden = sidebarHidden;
      const startWidth = startedHidden ? 0 : effectiveSidebarWidth;
      let latestWidth = effectiveSidebarWidth;
      let latestHidden = startedHidden;
      let moved = false;
      setResizingSidebar(true);
      setCollapseHint(false);

      const onMove = (ev: PointerEvent) => {
        const liveMax = getMaxSidebarWidth(window.innerWidth);
        const rawWidth = startedHidden ? ev.clientX : startWidth + (ev.clientX - startX);
        if (Math.abs(ev.clientX - startX) >= 4) moved = true;

        if (!latestHidden) {
          if (rawWidth <= HIDE_SIDEBAR_THRESHOLD) {
            latestHidden = true;
            setSidebarHidden(true);
            setCollapseHint(false);
          } else if (rawWidth < MIN_SIDEBAR_WIDTH) {
            latestWidth = MIN_SIDEBAR_WIDTH;
            setSidebarWidth(MIN_SIDEBAR_WIDTH);
            setCollapseHint(true);
          } else {
            latestWidth = clampSidebarWidth(rawWidth, liveMax);
            setSidebarWidth(latestWidth);
            setCollapseHint(false);
          }
        } else {
          const reopenThreshold = startedHidden ? 120 : REOPEN_SIDEBAR_THRESHOLD;
          if (rawWidth >= reopenThreshold) {
            latestHidden = false;
            latestWidth = clampSidebarWidth(Math.max(rawWidth, MIN_SIDEBAR_WIDTH), liveMax);
            setSidebarHidden(false);
            setSidebarWidth(latestWidth);
            setCollapseHint(false);
          }
        }
      };

      const cleanup = (persist: boolean) => {
        setResizingSidebar(false);
        setCollapseHint(false);
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onCancel);
        window.removeEventListener("blur", onCancel);
        try {
          if (handleEl.hasPointerCapture?.(pointerId)) {
            handleEl.releasePointerCapture(pointerId);
          }
        } catch {
          // ignore
        }
        resizeCleanupRef.current = null;
        if (!persist) return;
        if (startedHidden && !moved) {
          const restored = clampSidebarWidth(sidebarWidth, getMaxSidebarWidth(window.innerWidth));
          setSidebarHidden(false);
          setSidebarWidth(restored);
          persistSidebarHidden(false);
          persistSidebarWidth(restored);
        } else {
          persistSidebarWidth(latestWidth);
          persistSidebarHidden(latestHidden);
        }
      };

      const onUp = () => cleanup(true);
      const onCancel = () => cleanup(false);

      resizeCleanupRef.current = () => cleanup(false);
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onCancel);
      window.addEventListener("blur", onCancel);
    },
    [isMobileViewport, sidebarHidden, effectiveSidebarWidth, sidebarWidth],
  );

  const handleMobileTouchStart = useCallback(
    (e: ReactTouchEvent<HTMLElement>) => {
      if (!menuOpen || !isMobileViewport || e.touches.length !== 1) {
        mobileSwipeRef.current = null;
        return;
      }
      if (e.target instanceof Element && e.target.closest("input, textarea, select")) {
        mobileSwipeRef.current = null;
        return;
      }
      const touch = e.touches[0];
      if (!touch) return;
      mobileSwipeRef.current = {
        startX: touch.clientX,
        startY: touch.clientY,
        startTime: Date.now(),
        locked: null,
        width: sidebarRef.current?.offsetWidth || 280,
      };
    },
    [menuOpen, isMobileViewport],
  );

  const handleMobileTouchMove = useCallback(
    (e: ReactTouchEvent<HTMLElement>) => {
      const swipe = mobileSwipeRef.current;
      if (!swipe || !menuOpen || !isMobileViewport || e.touches.length !== 1) return;
      const touch = e.touches[0];
      if (!touch) return;
      const dx = touch.clientX - swipe.startX;
      const dy = touch.clientY - swipe.startY;
      if (!swipe.locked) {
        if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
        if (Math.abs(dx) > Math.abs(dy) * 1.2 && dx < 0) {
          swipe.locked = "x";
        } else {
          swipe.locked = "y";
          return;
        }
      }
      if (swipe.locked === "x") {
        const clamped = Math.min(0, Math.max(-swipe.width, dx));
        mobileDragXRef.current = clamped;
        setMobileDragX(clamped);
      }
    },
    [menuOpen, isMobileViewport],
  );

  const handleMobileTouchEnd = useCallback((isCancel = false) => {
    const swipe = mobileSwipeRef.current;
    const dragged = mobileDragXRef.current;
    mobileSwipeRef.current = null;
    mobileDragXRef.current = null;
    setMobileDragX(null);
    if (!swipe || swipe.locked !== "x" || isCancel || dragged === null) return;
    const elapsed = Date.now() - swipe.startTime;
    const hideByDistance = dragged <= -Math.min(90, swipe.width * 0.3);
    const hideByVelocity = dragged <= -48 && elapsed < 260;
    if (hideByDistance || hideByVelocity) {
      setMenuOpen(false);
    }
  }, []);

  const value = useMemo(
    () => ({ menuOpen, sidebarHidden, menuExpanded, openMenu, createExam, creating, notify }),
    [menuOpen, sidebarHidden, menuExpanded, openMenu, createExam, creating, notify],
  );

  const nav = [
    { to: "/dashboard", label: t("Beranda", "Home"), icon: "home", match: (p: string) => p === "/dashboard" || p === "/dashboard/", badge: 0 },
    { to: "/dashboard/ulangan", label: t("Ulangan", "Exams"), icon: "file", match: (p: string) => p.startsWith("/dashboard/ulangan"), badge: 0 },
    { to: "/dashboard/template", label: t("Template soal", "Templates"), icon: "book", match: (p: string) => p === "/template" || p.startsWith("/template/") || p === "/dashboard/template" || p.startsWith("/dashboard/template/"), badge: 0 },
    { to: "/dashboard/hasil", label: t("Hasil & Analitik", "Results & Analytics"), icon: "chart", match: (p: string) => p.startsWith("/dashboard/hasil"), badge: 0 },
    { to: "/dashboard/chat", label: t("Chat", "Chat"), icon: "message", match: (p: string) => p.startsWith("/dashboard/chat"), badge: unreadChatCount },
    { to: "/dashboard/ai", label: "AI", icon: "sparkle", match: (p: string) => p.startsWith("/dashboard/ai"), badge: 0 },
    { to: "/dashboard/pro", label: t("Fitur PRO", "PRO Features"), icon: "sparkle", match: (p: string) => p.startsWith("/dashboard/pro"), badge: 0 },
  ] as const;

  const appShellClass = [
    "app-shell",
    sidebarHidden ? "app-shell-sidebar-hidden" : "",
    resizingSidebar ? "app-shell-resizing" : "",
  ]
    .filter(Boolean)
    .join(" ");

  const sidebarClass = [
    "sidebar",
    menuOpen ? "sidebar-open" : "",
    collapseHint ? "sidebar-collapse-hint" : "",
    mobileDragX !== null ? "sidebar-dragging-mobile" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <Ctx.Provider value={value}>
      <div className={appShellClass} style={{ "--sidebar-width": `${effectiveSidebarWidth}px` } as CSSProperties}>
        <aside
          ref={sidebarRef}
          id="dashboard-sidebar"
          className={sidebarClass}
          style={mobileDragX !== null ? { transform: `translateX(${mobileDragX}px)` } : undefined}
          aria-hidden={!isMobileViewport && sidebarHidden ? true : undefined}
          onTouchStart={handleMobileTouchStart}
          onTouchMove={handleMobileTouchMove}
          onTouchEnd={() => handleMobileTouchEnd(false)}
          onTouchCancel={() => handleMobileTouchEnd(true)}
        >
          <div className="sidebar-header">
            <Link to="/dashboard" className="sidebar-brand" aria-label={t("Beranda dashboard", "Dashboard home")}>
              <Brand />
            </Link>
            <button
              ref={sidebarCloseRef}
              type="button"
              className="icon-button sidebar-close"
              aria-label={t("Tutup menu", "Close menu")}
              onClick={() => setMenuOpen(false)}
            >
              <Icon name="close" size={18} />
            </button>
          </div>

          <button type="button" className="btn btn-primary btn-block create-button" onClick={createExam} disabled={creating}>
            <Icon name="plus" size={18} />
            {creating ? t("Membuat...", "Creating...") : t("Buat ulangan", "Create exam")}
          </button>

          <nav className="main-nav" aria-label={t("Navigasi utama", "Main navigation")}>
            {nav.map((item) => (
              <Link key={item.to} to={item.to} className={item.match(pathname) ? "active" : ""} aria-current={item.match(pathname) ? "page" : undefined}>
                <Icon name={item.icon} />
                <span className="nav-label">{item.label}</span>
                {item.badge > 0 && (
                  <span className="nav-badge" aria-label={t(`${item.badge} pesan belum dibaca`, `${item.badge} unread messages`)}>
                    {item.badge > 99 ? "99+" : item.badge}
                  </span>
                )}
              </Link>
            ))}
          </nav>

          <div className="sidebar-spacer" />

          <ProCard notify={notify} />

          <Link to="/" className="sidebar-link">
            <Icon name="external" size={17} /> <span className="nav-label">{t("Halaman utama", "Home page")}</span>
          </Link>

          <div className="account-menu-wrap" ref={accountWrapRef}>
            {accountMenuOpen && (
              <div className="account-dropdown" role="menu" aria-label={t("Menu akun", "Account menu")}>
                <button
                  type="button"
                  role="menuitem"
                  className="account-dropdown-item"
                  onClick={() => {
                    setAccountMenuOpen(false);
                    setLangMenuOpen(false);
                    navigate("/dashboard/pengaturan");
                  }}
                >
                  <Icon name="settings" size={16} />
                  <span>{t("Pengaturan", "Settings")}</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  aria-expanded={langMenuOpen}
                  className="account-dropdown-item"
                  onClick={() => setLangMenuOpen((open) => !open)}
                >
                  <Icon name="globe" size={16} />
                  <span>{t("Bahasa", "Language")}</span>
                  <small className="account-lang-pill">{prefs.language === "id" ? "ID" : "EN"}</small>
                </button>

                {langMenuOpen && (
                  <div className="account-lang-list" role="group" aria-label={t("Pilih bahasa", "Choose language")}>
                    <button
                      type="button"
                      className={`account-lang-option ${prefs.language === "id" ? "account-lang-option-on" : ""}`}
                      onClick={() => {
                        setLanguage("id");
                        setAccountMenuOpen(false);
                        setLangMenuOpen(false);
                        notify("Bahasa diubah ke Indonesia.");
                      }}
                    >
                      <span>Bahasa Indonesia</span>
                      {prefs.language === "id" && <Icon name="check" size={14} />}
                    </button>
                    <button
                      type="button"
                      className={`account-lang-option ${prefs.language === "en" ? "account-lang-option-on" : ""}`}
                      onClick={() => {
                        setLanguage("en");
                        setAccountMenuOpen(false);
                        setLangMenuOpen(false);
                        notify("Language switched to English.");
                      }}
                    >
                      <span>English</span>
                      {prefs.language === "en" && <Icon name="check" size={14} />}
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  role="menuitem"
                  className="account-dropdown-item"
                  onClick={() => {
                    setAccountMenuOpen(false);
                    setLangMenuOpen(false);
                    setHelpOpen(true);
                  }}
                >
                  <Icon name="help" size={16} />
                  <span>{t("Bantuan (Help)", "Help")}</span>
                </button>
              </div>
            )}

            <div className="account-card">
              <button
                type="button"
                className="account-trigger"
                aria-haspopup="menu"
                aria-expanded={accountMenuOpen}
                aria-label={`${t("Menu akun", "Account menu")} ${user.name}`}
                onClick={() => {
                  setAccountMenuOpen((open) => {
                    const next = !open;
                    if (!next) setLangMenuOpen(false);
                    return next;
                  });
                }}
              >
                <Avatar name={user.name} picture={user.picture} />
                <span className="account-text">
                  <strong title={user.name}>{user.name}</strong>
                  <span title={user.email}>{user.email}</span>
                </span>
              </button>
              <button
                type="button"
                className="icon-button"
                aria-label={t("Keluar", "Log out")}
                title={t("Keluar", "Log out")}
                onClick={() => {
                  setAccountMenuOpen(false);
                  void Promise.resolve(onLogout()).catch((error) => notify((error as Error)?.message || "Gagal keluar. Coba lagi."));
                }}
              >
                <Icon name="logout" size={17} />
              </button>
            </div>
          </div>
        </aside>

        <div
          className={`sidebar-resize-handle ${resizingSidebar ? "sidebar-resize-handle-dragging" : ""} ${collapseHint ? "sidebar-resize-handle-collapse" : ""}`}
          role="separator"
          aria-orientation="vertical"
          aria-controls="dashboard-sidebar"
          aria-label={t("Geser lebar sidebar atau tarik ke kiri untuk menyembunyikan", "Resize sidebar or drag left to hide")}
          aria-valuemin={0}
          aria-valuemax={maxSidebarWidth}
          aria-valuenow={sidebarHidden ? 0 : effectiveSidebarWidth}
          aria-valuetext={sidebarHidden ? t("Tersembunyi", "Hidden") : `${effectiveSidebarWidth}px`}
          tabIndex={0}
          onPointerDown={handleSidebarResizeStart}
          onDoubleClick={() => {
            if (isMobileViewport) return;
            const reset = clampSidebarWidth(DEFAULT_SIDEBAR_WIDTH, maxSidebarWidth);
            setSidebarHidden(false);
            setSidebarWidth(reset);
            persistSidebarHidden(false);
            persistSidebarWidth(reset);
          }}
          onKeyDown={(e) => {
            if (isMobileViewport) return;
            if (e.key === "ArrowLeft") {
              e.preventDefault();
              if (!sidebarHidden && effectiveSidebarWidth <= MIN_SIDEBAR_WIDTH) {
                setSidebarHidden(true);
                persistSidebarHidden(true);
              } else if (!sidebarHidden) {
                const next = clampSidebarWidth(effectiveSidebarWidth - 16, maxSidebarWidth);
                setSidebarWidth(next);
                persistSidebarWidth(next);
              }
            } else if (e.key === "ArrowRight") {
              e.preventDefault();
              if (sidebarHidden) {
                const next = clampSidebarWidth(sidebarWidth, maxSidebarWidth);
                setSidebarHidden(false);
                setSidebarWidth(next);
                persistSidebarHidden(false);
                persistSidebarWidth(next);
              } else {
                const next = clampSidebarWidth(effectiveSidebarWidth + 16, maxSidebarWidth);
                setSidebarWidth(next);
                persistSidebarWidth(next);
              }
            } else if (e.key === "Home") {
              e.preventDefault();
              setSidebarHidden(false);
              setSidebarWidth(MIN_SIDEBAR_WIDTH);
              persistSidebarHidden(false);
              persistSidebarWidth(MIN_SIDEBAR_WIDTH);
            } else if (e.key === "End") {
              e.preventDefault();
              setSidebarHidden(false);
              setSidebarWidth(maxSidebarWidth);
              persistSidebarHidden(false);
              persistSidebarWidth(maxSidebarWidth);
            } else if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              if (sidebarHidden) {
                const next = clampSidebarWidth(sidebarWidth, maxSidebarWidth);
                setSidebarHidden(false);
                setSidebarWidth(next);
                persistSidebarHidden(false);
                persistSidebarWidth(next);
              } else {
                const reset = clampSidebarWidth(DEFAULT_SIDEBAR_WIDTH, maxSidebarWidth);
                setSidebarWidth(reset);
                persistSidebarWidth(reset);
              }
            }
          }}
        />

        {menuOpen && <button type="button" className="sidebar-backdrop" aria-label={t("Tutup menu", "Close menu")} onClick={() => setMenuOpen(false)} />}

        <main className="workspace">{children}</main>

        {helpOpen && (
          <Modal
            icon="help"
            title={t("Bantuan Ulanganku", "Ulanganku Help")}
            description={t("Panduan singkat penggunaan fitur dashboard dan penilaian AI.", "Quick guide to dashboard features and AI grading.")}
            onClose={() => setHelpOpen(false)}
            footer={
              <button type="button" className="btn btn-primary" onClick={() => setHelpOpen(false)}>
                {t("Tutup", "Close")}
              </button>
            }
          >
            <div className="help-list">
              <div>
                <strong>{t("1. Membuat & membagikan ulangan", "1. Create & share exams")}</strong>
                <p>{t("Klik Buat ulangan atau gunakan Template soal, lengkapi pertanyaan, lalu klik Publish untuk mendapatkan tautan yang dibagikan ke murid.", "Click Create exam or use Templates, add questions, then Publish to get a shareable student link.")}</p>
              </div>
              <div>
                <strong>{t("2. Penilaian jawaban uraian otomatis", "2. Automatic essay grading")}</strong>
                <p>{t("Soal objektif dinilai otomatis oleh sistem, sedangkan jawaban singkat, isian, dan uraian dinilai oleh model gemini-3.5-flash-lite untuk semua ulangan lama maupun baru.", "Objective questions are graded automatically, while short-answer, fill-in-the-blank, and essay responses are graded by gemini-3.5-flash-lite across both existing and new exams.")}</p>
              </div>
              <div>
                <strong>{t("3. Pengaturan & Konfigurasi AI (PRO)", "3. Settings & AI Configuration (PRO)")}</strong>
                <p>{t("Buka menu Pengaturan dari kartu akun untuk mengubah tema, warna aksen, serta mengatur topik percakapan AI secara bebas bagi pengguna PRO.", "Open Settings from the account card to change theme, accent color, and configure custom AI chat topics for PRO users.")}</p>
              </div>
            </div>
          </Modal>
        )}

        {toast && (
          <div className="toast" role="status">
            {toast}
          </div>
        )}
        <DashboardNotices />
      </div>
    </Ctx.Provider>
  );
}
