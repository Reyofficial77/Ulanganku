import { lazy, Suspense, useEffect } from "react";
import { PageSkeleton } from "../../components/Skeleton";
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

function DashboardPageFallback() {
  const { t } = usePreferences();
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
  else if (section === "pro" && !id) page = <ProSettings />;
  else if (section === "pengaturan" && !id) page = <Settings />;
  else page = <NotFound />;

  return (
    <Shell user={user} onLogout={logout}>
      <Suspense fallback={<DashboardPageFallback />}>{page}</Suspense>
    </Shell>
  );
}
