import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Avatar, Modal } from "../../components/ui";
import { Brand, Icon } from "../../components/Icon";
import { api, type Exam, type User } from "../../lib/api";
import { usePreferences } from "../../lib/preferences";
import { Link, navigate, useLocation } from "../../lib/router";
import DeferredChatbot from "../../components/DeferredChatbot";
import ProCard from "./ProCard";

type ShellContext = {
  menuOpen: boolean;
  openMenu: () => void;
  createExam: () => Promise<void>;
  creating: boolean;
  notify: (message: string) => void;
};

const Ctx = createContext<ShellContext>({
  menuOpen: false,
  openMenu: () => {},
  createExam: async () => {},
  creating: false,
  notify: () => {},
});

export const useShell = () => useContext(Ctx);

export function Topbar({ title, children }: { title: ReactNode; children?: ReactNode }) {
  const { menuOpen, openMenu } = useShell();
  const { t } = usePreferences();
  return (
    <header className="topbar">
      <button
        type="button"
        className="mobile-menu"
        aria-label={t("Buka menu navigasi", "Open navigation menu")}
        aria-expanded={menuOpen}
        aria-controls="dashboard-sidebar"
        onClick={openMenu}
      >
        <Icon name="menu" size={20} />
        <span className="mobile-menu-label">{t("Menu", "Menu")}</span>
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
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const toastTimer = useRef<number>(0);
  const accountWrapRef = useRef<HTMLDivElement>(null);
  const sidebarCloseRef = useRef<HTMLButtonElement>(null);
  const menuReturnFocusRef = useRef<HTMLElement | null>(null);
  const isChatRoute = pathname.startsWith("/dashboard/chat");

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

  const value = useMemo(
    () => ({ menuOpen, openMenu: () => setMenuOpen((open) => !open), createExam, creating, notify }),
    [menuOpen, createExam, creating, notify],
  );

  const nav = [
    { to: "/dashboard", label: t("Beranda", "Home"), icon: "home", match: (p: string) => p === "/dashboard" || p === "/dashboard/", badge: 0 },
    { to: "/dashboard/ulangan", label: t("Ulangan", "Exams"), icon: "file", match: (p: string) => p.startsWith("/dashboard/ulangan"), badge: 0 },
    { to: "/dashboard/template", label: t("Template soal", "Templates"), icon: "book", match: (p: string) => p === "/template" || p.startsWith("/template/") || p === "/dashboard/template" || p.startsWith("/dashboard/template/"), badge: 0 },
    { to: "/dashboard/hasil", label: t("Hasil & Analitik", "Results & Analytics"), icon: "chart", match: (p: string) => p.startsWith("/dashboard/hasil"), badge: 0 },
    { to: "/dashboard/chat", label: t("Chat", "Chat"), icon: "message", match: (p: string) => p.startsWith("/dashboard/chat"), badge: unreadChatCount },
    { to: "/dashboard/pro", label: t("Fitur PRO", "PRO Features"), icon: "sparkle", match: (p: string) => p.startsWith("/dashboard/pro"), badge: 0 },
  ] as const;

  return (
    <Ctx.Provider value={value}>
      <div className="app-shell">
        <aside id="dashboard-sidebar" className={`sidebar ${menuOpen ? "sidebar-open" : ""}`}>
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
            <Icon name="external" size={17} /> {t("Halaman utama", "Home page")}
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
        {!isChatRoute && <DeferredChatbot context="dashboard" />}
      </div>
    </Ctx.Provider>
  );
}
