import { lazy, Suspense, useEffect } from "react";
import {
  ChatSkeleton,
  DashboardHomeSkeleton,
  EditorSkeleton,
  ExamListSkeleton,
  PageSkeleton,
  ProSettingsSkeleton,
  ResultsSkeleton,
  SettingsSkeleton,
} from "../../components/Skeleton";
import { useAuth } from "../../lib/auth";
import { useTitle } from "../../lib/hooks";
import { usePreferences } from "../../lib/preferences";
import { navigate, useLocation } from "../../lib/router";
import { Shell } from "./shell";

const Editor = lazy(() => import("./Editor"));
const ExamList = lazy(() => import("./ExamList"));
const Home = lazy(() => import("./Home"));
const NotFound = lazy(() => import("../NotFound"));
const ProSettings = lazy(() => import("./ProSettings"));
const Results = lazy(() => import("./Results"));
const Settings = lazy(() => import("./Settings"));
const Chat = lazy(() => import("./Chat"));
const AiPage = lazy(() => import("./AiPage"));
const TemplateCatalogView = lazy(() => import("../TemplateCatalog").then((mod) => ({ default: mod.TemplateCatalogView })));

function DashboardPageFallback({ section, hasId }: { section?: string; hasId: boolean }) {
  const { t } = usePreferences();
  if (section === "chat") return <ChatSkeleton />;
  if (!section) {
    return (
      <div className="page-content">
        <DashboardHomeSkeleton />
      </div>
    );
  }
  if (section === "ulangan") {
    return <div className="page-content">{hasId ? <EditorSkeleton /> : <ExamListSkeleton />}</div>;
  }
  if (section === "hasil") {
    return <div className="page-content">{hasId ? <ResultsSkeleton /> : <ExamListSkeleton />}</div>;
  }
  if (section === "template") {
    return (
      <div className="page-content">
        <PageSkeleton label={t("Memuat template...", "Loading templates...")} />
      </div>
    );
  }
  if (section === "pro") {
    return (
      <div className="page-content">
        <ProSettingsSkeleton />
      </div>
    );
  }
  if (section === "pengaturan") {
    return (
      <div className="page-content">
        <SettingsSkeleton />
      </div>
    );
  }
  return <PageSkeleton label={t("Memuat halaman...", "Loading page...")} />;
}

export default function DashboardApp({ segments }: { segments: string[] }) {
  const { t } = usePreferences();
  useTitle(
    "Dashboard - Ulanganku",
    true,
    t(
      "Dashboard guru Ulanganku untuk membuat ulangan online, mengelola soal, memantau pengerjaan, dan melihat hasil siswa.",
      "Ulanganku teacher dashboard to create online exams, manage questions, monitor progress, and review student results.",
    ),
  );
  const { user, loading, logout } = useAuth();
  const { pathname, search } = useLocation();

  useEffect(() => {
    if (!loading && !user) navigate(`/login?next=${encodeURIComponent(pathname + search)}`, { replace: true });
  }, [loading, user, pathname, search]);

  if (loading || !user) {
    return <PageSkeleton fullScreen label={t("Memuat dashboard...", "Loading dashboard...")} />;
  }

  const [section, id, extra] = segments;
  let page;
  if (!section) page = <Home name={user.name} />;
  else if (section === "ulangan" && !extra) page = id ? <Editor key={id} id={id} /> : <ExamList mode="exams" />;
  else if (section === "hasil" && !extra) page = id ? <Results key={id} id={id} /> : <ExamList mode="results" />;
  else if (section === "template" && !extra) page = <TemplateCatalogView slug={id} embedded />;
  else if (section === "ai" && !id) page = <AiPage />;
  else if (section === "chat" && !extra) page = <Chat conversationId={id} />;
  else if (section === "pro" && !id) page = <ProSettings />;
  else if (section === "pengaturan" && !id) page = <Settings />;
  else page = <NotFound />;

  return (
    <Shell user={user} onLogout={logout}>
      <Suspense fallback={<DashboardPageFallback section={section} hasId={Boolean(id)} />}>{page}</Suspense>
    </Shell>
  );
}
