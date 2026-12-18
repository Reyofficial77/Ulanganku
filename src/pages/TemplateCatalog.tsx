import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Brand, Icon } from "../components/Icon";
import { PageSkeleton, TemplateCatalogSkeleton } from "../components/Skeleton";
import { Avatar, EmptyState, Modal } from "../components/ui";
import { api, type Template } from "../lib/api";
import { useAuth } from "../lib/auth";
import { copyText, useTitle } from "../lib/hooks";
import { resolveTheme, usePreferences } from "../lib/preferences";
import { getFormatLabel } from "../lib/questions";
import { Link, navigate } from "../lib/router";
import { Shell, Topbar, useShell } from "./dashboard/shell";

const CURRICULA = [
  "Kurikulum Merdeka",
  "Kurikulum 2013",
  "Cambridge International",
  "International Baccalaureate (IB)",
  "US Common Core & NGSS",
  "UK National Curriculum",
  "Singapore MOE",
];

const EDUCATION_LEVELS = [
  "SD / MI",
  "SMP / MTs",
  "SMA / MA",
  "SMK / MAK",
  "Primary",
  "Lower Secondary",
  "Upper Secondary (IGCSE)",
  "Advanced (AS & A Level)",
  "IB MYP",
  "IB DP",
  "Elementary School",
  "Middle School",
  "High School",
  "Key Stage 2",
  "Key Stage 3",
  "Key Stage 4 (GCSE)",
  "Primary (PSLE)",
  "Secondary (O-Level)",
];

const SUBJECTS = [
  "Matematika",
  "Matematika Tingkat Lanjut",
  "Matematika Peminatan",
  "Bahasa Indonesia",
  "Bahasa Inggris",
  "IPAS",
  "IPA",
  "IPS",
  "Pendidikan Pancasila",
  "PPKn",
  "Pendidikan Agama dan Budi Pekerti",
  "Biologi",
  "Fisika",
  "Kimia",
  "Ekonomi",
  "Sosiologi",
  "Sejarah",
  "Geografi",
  "Informatika",
  "K3LH & Dasar Kejuruan",
  "Akuntansi & Keuangan Lembaga",
  "TKJ / RPL & Kewirausahaan",
  "Mathematics",
  "Science",
  "Sciences",
  "Biology",
  "Chemistry",
  "Physics",
  "Computer Science",
  "Computing",
  "Economics",
  "English Language Arts",
];

const TYPES = [
  "multiple_choice",
  "multiple_select",
  "true_false",
  "short_answer",
  "fill_blank",
  "essay",
  "matching",
  "ordering",
  "numeric",
] as const;

type CatalogTab = "all" | "builtin" | "community" | "mine";

type TemplateFormState = {
  name: string;
  slug: string;
  description: string;
  curriculum: string;
  educationLevel: string;
  subject: string;
  gradeLevel: string;
  category: string;
  questionCount: string;
  durationMin: string;
  difficulty: string;
  instructions: string;
  visibility: "public" | "private";
  status: "draft" | "published";
  questionTypes: string[];
};

const emptyForm = (): TemplateFormState => ({
  name: "",
  slug: "",
  description: "",
  curriculum: "Kurikulum Merdeka",
  educationLevel: "SMP / MTs",
  subject: "Matematika",
  gradeLevel: "Kelas 8 (Fase D)",
  category: "Latihan",
  questionCount: "20",
  durationMin: "45",
  difficulty: "Menengah",
  instructions: "Baca setiap soal dengan teliti sebelum menjawab.",
  visibility: "private",
  status: "draft",
  questionTypes: ["multiple_choice"],
});

const toForm = (template: Template): TemplateFormState => ({
  name: template.name,
  slug: template.slug,
  description: template.description,
  curriculum: template.curriculum,
  educationLevel: template.educationLevel,
  subject: template.subject,
  gradeLevel: template.gradeLevel,
  category: template.category,
  questionCount: String(template.questionCount),
  durationMin: String(template.durationMin),
  difficulty: template.difficulty,
  instructions: template.instructions,
  visibility: template.visibility,
  status: template.status,
  questionTypes: template.questionConfig.questionTypes?.length
    ? template.questionConfig.questionTypes
    : Object.keys(template.questionConfig.distribution ?? { multiple_choice: 1 }),
});

const toSlug = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);

function getDistribution(types: string[], rawCount: string) {
  const count = Math.max(1, Math.min(200, Number(rawCount) || 1));
  const active = types.length ? types : ["multiple_choice"];
  const distribution: Record<string, number> = {};
  active.forEach((type, index) => {
    distribution[type] = Math.floor(count / active.length) + (index < count % active.length ? 1 : 0);
  });
  return distribution;
}

export default function TemplateCatalog({ slug }: { slug?: string }) {
  const { t } = usePreferences();
  const { user, loading: authLoading, logout } = useAuth();

  if (authLoading) {
    return <PageSkeleton fullScreen label={t("Memuat halaman template...", "Loading templates...")} />;
  }

  if (user) {
    return (
      <Shell user={user} onLogout={logout}>
        <TemplateCatalogView slug={slug} embedded />
      </Shell>
    );
  }

  return <TemplateCatalogView slug={slug} embedded={false} />;
}

export function TemplateCatalogView({ slug, embedded = false }: { slug?: string; embedded?: boolean }) {
  const { prefs, setTheme, t } = usePreferences();
  const { user } = useAuth();
  const shell = useShell();
  const [templates, setTemplates] = useState<Template[]>([]);
  const [detail, setDetail] = useState<Template | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<CatalogTab>("all");
  const [query, setQuery] = useState("");
  const [curriculum, setCurriculum] = useState("");
  const [educationLevel, setEducationLevel] = useState("");
  const [grade, setGrade] = useState("");
  const [subject, setSubject] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Template | null>(null);
  const [form, setForm] = useState<TemplateFormState>(emptyForm);
  const [slugTouched, setSlugTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<Template | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const activeTheme = resolveTheme(prefs.theme);
  const basePath = embedded ? "/dashboard/template" : "/template";

  useTitle(
    detail
      ? `${detail.name} - ${t("Template Ulanganku", "Ulanganku Templates")}`
      : `${t("Template Soal", "Exam Templates")} - Ulanganku`,
    true,
  );

  const showMessage = useCallback(
    (msg: string) => {
      if (embedded) shell.notify(msg);
      else setNotice(msg);
    },
    [embedded, shell],
  );

  const loadList = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await api<{ templates: Template[] }>("/templates");
      setTemplates(result.templates);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadDetail = useCallback(async () => {
    if (!slug) {
      setDetail(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const result = await api<{ template: Template }>(`/templates/${encodeURIComponent(slug)}`);
      setDetail(result.template);
    } catch (err) {
      setDetail(null);
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    if (slug) void loadDetail();
    else void loadList();
  }, [slug, loadDetail, loadList]);

  const curriculumOptions = useMemo(() => {
    const present = new Set(templates.map((item) => item.curriculum).filter(Boolean));
    return [...CURRICULA.filter((c) => present.has(c)), ...[...present].filter((c) => !CURRICULA.includes(c)).sort()];
  }, [templates]);

  const levelOptions = useMemo(() => {
    const scoped = curriculum ? templates.filter((item) => item.curriculum === curriculum) : templates;
    const present = new Set(scoped.map((item) => item.educationLevel).filter(Boolean));
    return [
      ...EDUCATION_LEVELS.filter((lvl) => present.has(lvl)),
      ...[...present].filter((lvl) => !EDUCATION_LEVELS.includes(lvl)).sort(),
    ];
  }, [templates, curriculum]);

  const gradeOptions = useMemo(() => {
    const scoped = templates.filter(
      (item) => (!curriculum || item.curriculum === curriculum) && (!educationLevel || item.educationLevel === educationLevel),
    );
    return [...new Set(scoped.map((item) => item.gradeLevel).filter(Boolean))].sort();
  }, [templates, curriculum, educationLevel]);

  const subjectOptions = useMemo(() => {
    const scoped = templates.filter(
      (item) =>
        (!curriculum || item.curriculum === curriculum) &&
        (!educationLevel || item.educationLevel === educationLevel) &&
        (!grade || item.gradeLevel === grade),
    );
    return [...new Set(scoped.map((item) => item.subject).filter(Boolean))].sort();
  }, [templates, curriculum, educationLevel, grade]);

  const taxonomyFiltered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return templates.filter((item) => {
      if (curriculum && item.curriculum !== curriculum) return false;
      if (educationLevel && item.educationLevel !== educationLevel) return false;
      if (grade && item.gradeLevel !== grade) return false;
      if (subject && item.subject !== subject) return false;
      if (!q) return true;
      return `${item.name} ${item.description} ${item.subject} ${item.curriculum} ${item.educationLevel} ${item.gradeLevel} ${item.creatorName ?? ""}`
        .toLowerCase()
        .includes(q);
    });
  }, [templates, curriculum, educationLevel, grade, subject, query]);

  const tabCounts = useMemo(
    () => ({
      all: taxonomyFiltered.length,
      builtin: taxonomyFiltered.filter((item) => item.isBuiltin).length,
      community: taxonomyFiltered.filter((item) => !item.isBuiltin && item.visibility === "public" && item.status === "published").length,
      mine: user ? taxonomyFiltered.filter((item) => item.ownerId === user.id && !item.isBuiltin).length : 0,
    }),
    [taxonomyFiltered, user],
  );

  const visibleTemplates = useMemo(() => {
    if (tab === "builtin") return taxonomyFiltered.filter((item) => item.isBuiltin);
    if (tab === "community") {
      return taxonomyFiltered.filter((item) => !item.isBuiltin && item.visibility === "public" && item.status === "published");
    }
    if (tab === "mine" && user) return taxonomyFiltered.filter((item) => item.ownerId === user.id && !item.isBuiltin);
    return taxonomyFiltered;
  }, [taxonomyFiltered, tab, user]);

  const hasActiveFilters = Boolean(query.trim() || curriculum || educationLevel || grade || subject || tab !== "all");

  function resetFilters() {
    setQuery("");
    setCurriculum("");
    setEducationLevel("");
    setGrade("");
    setSubject("");
    setTab("all");
  }

  function handleCurriculumChange(value: string) {
    setCurriculum(value);
    setEducationLevel("");
    setGrade("");
    setSubject("");
  }

  function handleLevelChange(value: string) {
    setEducationLevel(value);
    setGrade("");
    setSubject("");
  }

  function handleGradeChange(value: string) {
    setGrade(value);
    setSubject("");
  }

  function openCreate() {
    setEditing(null);
    setForm(emptyForm());
    setSlugTouched(false);
    setFormOpen(true);
  }

  function openEdit(template: Template) {
    setEditing(template);
    setForm(toForm(template));
    setSlugTouched(true);
    setFormOpen(true);
  }

  function changeForm(key: keyof TemplateFormState, value: string | string[]) {
    setForm((previous) => {
      const next = { ...previous, [key]: value } as TemplateFormState;
      if (key === "name" && !slugTouched && typeof value === "string") next.slug = toSlug(value);
      return next;
    });
  }

  async function saveTemplate(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setNotice(null);
    try {
      const distribution = getDistribution(form.questionTypes, form.questionCount);
      const body = {
        name: form.name,
        slug: form.slug || toSlug(form.name),
        description: form.description,
        curriculum: form.curriculum,
        educationLevel: form.educationLevel,
        subject: form.subject,
        gradeLevel: form.gradeLevel,
        category: form.category,
        questionCount: Number(form.questionCount),
        durationMin: Number(form.durationMin),
        difficulty: form.difficulty,
        instructions: form.instructions,
        visibility: form.visibility,
        status: form.status,
        questionConfig: { distribution, questionTypes: Object.keys(distribution) },
        ...(editing ? {} : { reusableQuestions: [] }),
      };
      let savedSlug = editing?.slug;
      if (editing) {
        const result = await api<{ template: Template }>(`/templates/${editing.id}`, { method: "PUT", body });
        savedSlug = result.template.slug;
      } else {
        await api("/templates", { method: "POST", body });
      }
      setFormOpen(false);
      showMessage(editing ? t("Template berhasil diperbarui.", "Template updated.") : t("Template berhasil dibuat.", "Template created."));
      await loadList();
      if (slug && editing?.slug === slug) {
        if (savedSlug && savedSlug !== slug) navigate(`${basePath}/${savedSlug}`);
        else await loadDetail();
      }
    } catch (err) {
      showMessage((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function useTemplate(template: Template) {
    if (!user) {
      navigate(`/login?next=${encodeURIComponent(`/template/${template.slug}`)}`);
      return;
    }
    setActionBusy(template.id);
    setNotice(null);
    try {
      const result = await api<{ exam: { id: string; title: string; questionCount: number } }>(`/templates/${template.id}/use`, {
        method: "POST",
        body: {},
      });
      navigate(`/dashboard/ulangan/${result.exam.id}`);
    } catch (err) {
      showMessage((err as Error).message);
    } finally {
      setActionBusy(null);
    }
  }

  async function confirmDeleteTemplate() {
    if (!toDelete) return;
    const deletedSlug = toDelete.slug;
    setDeleting(true);
    setActionBusy(toDelete.id);
    setNotice(null);
    try {
      await api(`/templates/${toDelete.id}`, { method: "DELETE" });
      setToDelete(null);
      showMessage(t("Template dihapus.", "Template deleted."));
      if (slug && slug === deletedSlug) {
        navigate(basePath);
      } else {
        await loadList();
      }
    } catch (err) {
      showMessage((err as Error).message);
    } finally {
      setDeleting(false);
      setActionBusy(null);
    }
  }

  async function runTemplateAction(template: Template, action: "duplicate" | "publish" | "visibility" | "copy") {
    if (action === "duplicate" && !user) {
      navigate(`/login?next=${encodeURIComponent(`/template/${template.slug}`)}`);
      return;
    }
    setActionBusy(template.id);
    setNotice(null);
    try {
      if (action === "duplicate") {
        await api(`/templates/${template.id}/duplicate`, { method: "POST", body: {} });
        showMessage(t("Template berhasil diduplikasi sebagai draf privat.", "Template duplicated as a private draft."));
      } else if (action === "publish") {
        await api(`/templates/${template.id}`, {
          method: "PUT",
          body: { status: template.status === "published" ? "draft" : "published" },
        });
        showMessage(
          template.status === "published"
            ? t("Template dijadikan draf.", "Template set to draft.")
            : t("Template diterbitkan.", "Template published."),
        );
      } else if (action === "visibility") {
        await api(`/templates/${template.id}`, {
          method: "PUT",
          body: { visibility: template.visibility === "public" ? "private" : "public" },
        });
        showMessage(
          template.visibility === "public"
            ? t("Template sekarang privat.", "Template is now private.")
            : t("Template sekarang publik.", "Template is now public."),
        );
      } else {
        const ok = await copyText(`${window.location.origin}/template/${template.slug}`);
        showMessage(ok ? t("URL template disalin.", "Template URL copied.") : t("Gagal menyalin URL template.", "Failed to copy template URL."));
      }
      if (action !== "copy") {
        await loadList();
        if (slug === template.slug) await loadDetail();
      }
    } catch (err) {
      showMessage((err as Error).message);
    } finally {
      setActionBusy(null);
    }
  }

  const resolveCreator = (item: Template) => {
    if (item.isBuiltin) {
      return {
        name: t("Tim Ulanganku", "Ulanganku Team"),
        picture: null,
        isOfficial: true,
      };
    }
    const fallbackSelf = user && item.ownerId === user.id ? user.name : null;
    const pictureSelf = user && item.ownerId === user.id ? user.picture : null;
    return {
      name: item.creatorName || fallbackSelf || t("Guru Ulanganku", "Ulanganku Teacher"),
      picture: item.creatorPicture ?? pictureSelf,
      isOfficial: false,
    };
  };

  const publicHeader = !embedded && (
    <header className="l-nav">
      <div className="l-container l-nav-inner">
        <Link to="/" aria-label={t("Beranda Ulanganku", "Ulanganku home")}>
          <Brand />
        </Link>
        <nav className="l-nav-links" aria-label={t("Navigasi template", "Template navigation")}>
          <Link to="/">{t("Beranda", "Home")}</Link>
          <Link to="/template">{t("Template soal", "Templates")}</Link>
        </nav>
        <div className="l-nav-actions">
          <button
            type="button"
            className="l-theme-btn"
            aria-label={activeTheme === "dark" ? t("Ganti ke tema terang", "Switch to light theme") : t("Ganti ke tema gelap", "Switch to dark theme")}
            aria-pressed={activeTheme === "dark"}
            onClick={() => setTheme(activeTheme === "dark" ? "light" : "dark")}
          >
            <Icon name={activeTheme === "dark" ? "sun" : "moon"} size={17} />
          </button>
          <Link to={slug ? `/login?next=${encodeURIComponent(`/template/${slug}`)}` : "/login"} className="btn btn-primary">
            {t("Masuk", "Sign in")}
          </Link>
        </div>
      </div>
    </header>
  );

  if (slug) {
    const creator = detail ? resolveCreator(detail) : null;
    const detailBody = (
      <div className={embedded ? "page-content" : "l-container template-public-body"}>
        {!embedded && notice && (
          <div className="notice" role="status">
            <Icon name="check" size={16} />
            <span>{notice}</span>
          </div>
        )}

        {loading ? (
          <TemplateCatalogSkeleton detail />
        ) : error ? (
          <section className="panel">
            <EmptyState
              icon="file"
              title={t("Template tidak tersedia", "Template unavailable")}
              text={error}
              action={
                <Link to={basePath} className="btn btn-outline">
                  {t("Kembali ke katalog", "Back to catalog")}
                </Link>
              }
            />
          </section>
        ) : detail && creator ? (
          <div className="template-detail-layout">
            <div className="template-detail-main">
              <section className="panel template-detail-hero">
                <div className="template-card-meta">
                  {detail.curriculum && <span className="template-meta-tag">{detail.curriculum}</span>}
                  {detail.educationLevel && <span className="template-meta-tag">{detail.educationLevel}</span>}
                  {detail.isBuiltin ? (
                    <em className="badge badge-working">{t("Bawaan", "Built-in")}</em>
                  ) : (
                    <em className={`badge ${detail.status === "published" ? "badge-published" : ""}`}>
                      {detail.status === "published" ? t("Terbit", "Published") : t("Draf", "Draft")}
                    </em>
                  )}
                  <em className="badge">{detail.visibility === "public" ? t("Publik", "Public") : t("Privat", "Private")}</em>
                </div>

                <h1>{detail.name}</h1>

                <div className="template-detail-creator">
                  {creator.isOfficial ? (
                    <span className="template-creator-official" aria-hidden="true">
                      <Icon name="shield" size={15} />
                    </span>
                  ) : (
                    <Avatar name={creator.name} picture={creator.picture} size={26} />
                  )}
                  <span>
                    {t("Dibuat oleh", "Created by")} <strong>{creator.name}</strong>
                  </span>
                </div>

                <p>{detail.description || t("Template ulangan yang dapat disesuaikan sebelum dibagikan ke siswa.", "Customizable exam template you can adapt before sharing with students.")}</p>

                <div className="template-tags">
                  <span>{detail.subject}</span>
                  {detail.gradeLevel && <span>{detail.gradeLevel}</span>}
                  <span>{detail.difficulty}</span>
                  <span>{detail.category}</span>
                </div>

                <div className="template-actions">
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => void useTemplate(detail)}
                    disabled={actionBusy === detail.id}
                  >
                    <Icon name="plus" size={16} />
                    {actionBusy === detail.id ? t("Menyiapkan ulangan...", "Preparing exam...") : t("Gunakan template ini", "Use this template")}
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => void runTemplateAction(detail, "duplicate")}
                    disabled={actionBusy === detail.id}
                  >
                    <Icon name="copy" size={15} /> {t("Duplikat", "Duplicate")}
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => void runTemplateAction(detail, "copy")}
                    disabled={actionBusy === detail.id}
                  >
                    <Icon name="link" size={15} /> {t("Salin URL", "Copy URL")}
                  </button>
                </div>
              </section>

              <section className="panel">
                <div className="panel-heading">
                  <div>
                    <h2>{t("Pratinjau isi soal", "Question preview")}</h2>
                    <p>
                      {detail.sampleQuestions?.length
                        ? t(
                            `Menampilkan ${detail.sampleQuestions.length} soal siap pakai yang langsung masuk ke editor saat template digunakan.`,
                            `Showing ${detail.sampleQuestions.length} ready-to-use questions loaded directly into your editor.`,
                          )
                        : t(
                            `Template ini menyiapkan kerangka ${detail.questionCount} soal kosong sesuai distribusi format.`,
                            `This template generates a starter structure of ${detail.questionCount} blank questions matching its format distribution.`,
                          )}
                    </p>
                  </div>
                </div>
                {detail.sampleQuestions && detail.sampleQuestions.length > 0 ? (
                  <ol className="template-sample-list">
                    {detail.sampleQuestions.map((sample, index) => (
                      <li key={index} className="template-sample-item">
                        <div className="template-sample-head">
                          <span className="template-sample-num">{index + 1}</span>
                          <span className="badge">
                            {TYPES.includes(sample.format as (typeof TYPES)[number])
                              ? getFormatLabel(sample.format as (typeof TYPES)[number])
                              : sample.format}
                          </span>
                        </div>
                        {sample.story && <blockquote className="template-sample-story">{sample.story}</blockquote>}
                        <p className="template-sample-text">{sample.text || t("(Pertanyaan kosong)", "(Blank question)")}</p>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="panel-empty">
                    {t(
                      "Template ini berisi konfigurasi struktur soal. Klik Gunakan template ini untuk mulai mengisi butir soal di editor.",
                      "This template stores question structure defaults. Click Use this template to start authoring questions in the editor.",
                    )}
                  </p>
                )}
              </section>

              {detail.instructions && (
                <section className="panel">
                  <div className="panel-heading">
                    <h2>{t("Petunjuk siswa", "Student instructions")}</h2>
                  </div>
                  <p className="template-instructions-text">{detail.instructions}</p>
                </section>
              )}
            </div>

            <aside className="template-detail-aside">
              <section className="panel">
                <div className="panel-heading">
                  <h2>{t("Spesifikasi template", "Template specifications")}</h2>
                </div>
                <div className="template-config-list">
                  <div>
                    <span>{t("Kurikulum", "Curriculum")}</span>
                    <strong>{detail.curriculum || t("Umum", "General")}</strong>
                  </div>
                  <div>
                    <span>{t("Jenjang", "Level")}</span>
                    <strong>{detail.educationLevel || t("Fleksibel", "Flexible")}</strong>
                  </div>
                  <div>
                    <span>{t("Kelas", "Grade")}</span>
                    <strong>{detail.gradeLevel || t("Belum ditentukan", "Not specified")}</strong>
                  </div>
                  <div>
                    <span>{t("Mata pelajaran", "Subject")}</span>
                    <strong>{detail.subject}</strong>
                  </div>
                  <div>
                    <span>{t("Kesulitan", "Difficulty")}</span>
                    <strong>{detail.difficulty}</strong>
                  </div>
                  <div>
                    <span>{t("Jumlah soal", "Questions")}</span>
                    <strong>{detail.questionCount}</strong>
                  </div>
                  <div>
                    <span>{t("Durasi", "Duration")}</span>
                    <strong>
                      {detail.durationMin} {t("menit", "min")}
                    </strong>
                  </div>
                  <div>
                    <span>{t("Kreator", "Creator")}</span>
                    <strong>{creator.name}</strong>
                  </div>
                </div>
                <h3 className="template-subhead">{t("Tipe soal yang digunakan", "Included question types")}</h3>
                <div className="template-tags">
                  {(detail.questionConfig.questionTypes ?? Object.keys(detail.questionConfig.distribution ?? {})).map((type) => (
                    <span key={type}>
                      {TYPES.includes(type as (typeof TYPES)[number]) ? getFormatLabel(type as (typeof TYPES)[number]) : type}
                    </span>
                  ))}
                </div>
              </section>

              {user && detail.ownerId === user.id && !detail.isBuiltin && (
                <section className="panel">
                  <div className="panel-heading">
                    <h2>{t("Kelola template", "Manage template")}</h2>
                  </div>
                  <div className="template-actions">
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => openEdit(detail)}>
                      <Icon name="edit" size={14} /> {t("Edit", "Edit")}
                    </button>
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => void runTemplateAction(detail, "publish")}>
                      {detail.status === "published" ? t("Jadikan draf", "Set draft") : t("Terbitkan", "Publish")}
                    </button>
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => void runTemplateAction(detail, "visibility")}>
                      {detail.visibility === "public" ? t("Jadikan privat", "Make private") : t("Jadikan publik", "Make public")}
                    </button>
                    <button type="button" className="btn btn-danger btn-sm" onClick={() => setToDelete(detail)}>
                      <Icon name="trash" size={14} /> {t("Hapus", "Delete")}
                    </button>
                  </div>
                </section>
              )}
            </aside>
          </div>
        ) : null}
      </div>
    );

    return (
      <>
        {embedded ? (
          <Topbar
            title={
              <div className="breadcrumb">
                <Link to={basePath}>{t("Template soal", "Templates")}</Link>
                <span aria-hidden="true">
                  <Icon name="chevron" size={14} />
                </span>
                <strong>{detail?.name ?? t("Detail template", "Template detail")}</strong>
              </div>
            }
          >
            {detail && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void useTemplate(detail)}
                disabled={actionBusy === detail.id}
              >
                <Icon name="plus" size={16} />
                {actionBusy === detail.id ? t("Menyiapkan...", "Preparing...") : t("Gunakan template", "Use template")}
              </button>
            )}
          </Topbar>
        ) : (
          publicHeader
        )}

        {embedded ? detailBody : <main className="template-public-shell">{detailBody}</main>}

        {formOpen && (
          <TemplateFormModal
            form={form}
            editing={editing}
            saving={saving}
            slugTouched={slugTouched}
            onSlugEdited={() => setSlugTouched(true)}
            onChange={changeForm}
            onClose={() => setFormOpen(false)}
            onSubmit={saveTemplate}
          />
        )}
        {toDelete && (
          <DeleteTemplateModal
            template={toDelete}
            deleting={deleting}
            onClose={() => !deleting && setToDelete(null)}
            onConfirm={() => void confirmDeleteTemplate()}
          />
        )}
      </>
    );
  }

  const tabs: { key: CatalogTab; label: string; count: number }[] = [
    { key: "all", label: t("Semua", "All"), count: tabCounts.all },
    { key: "builtin", label: t("Bawaan", "Built-in"), count: tabCounts.builtin },
    { key: "community", label: t("Komunitas", "Community"), count: tabCounts.community },
    ...(user ? [{ key: "mine" as CatalogTab, label: t("Template saya", "My templates"), count: tabCounts.mine }] : []),
  ];

  const listBody = (
    <div className={embedded ? "page-content" : "l-container template-public-body"}>
      <section className="welcome-row">
        <div>
          <span className="eyebrow">{t("BANK TEMPLATE KURIKULUM", "CURRICULUM TEMPLATE LIBRARY")}</span>
          <h1>{t("Template soal siap pakai", "Ready-to-use exam templates")}</h1>
          <p>
            {t(
              "Pilih struktur dan butir soal terverifikasi sesuai kurikulum, jenjang, kelas, dan mata pelajaran, lalu sesuaikan di editor.",
              "Choose verified exam templates by curriculum, level, grade, and subject, then customize in the editor.",
            )}
          </p>
        </div>
        <div className="chip">
          <Icon name="book" size={15} />
          {loading
            ? t("Memuat katalog...", "Loading catalog...")
            : t(`${templates.length} template · ${curriculumOptions.length} kurikulum`, `${templates.length} templates · ${curriculumOptions.length} curricula`)}
        </div>
      </section>

      {!embedded && notice && (
        <div className="notice" role="status">
          <Icon name="check" size={16} />
          <span>{notice}</span>
        </div>
      )}

      {!embedded && user === null && (
        <div className="notice">
          <Icon name="users" size={16} />
          <span style={{ flex: 1 }}>
            {t(
              "Masuk dengan akun Google untuk langsung memakai template menjadi ulangan, membuat template baru, atau menerbitkan template komunitas.",
              "Sign in with Google to turn any template into an exam, create custom templates, or publish to the community.",
            )}
          </span>
          <Link to="/login?next=%2Fdashboard%2Ftemplate" className="btn btn-outline btn-sm">
            {t("Masuk ke dashboard", "Sign in to dashboard")}
          </Link>
        </div>
      )}

      <section className="panel">
        <div className="list-toolbar">
          <div className="tabs" role="tablist" aria-label={t("Kategori template", "Template categories")}>
            {tabs.map((item) => (
              <button
                key={item.key}
                type="button"
                role="tab"
                aria-selected={tab === item.key}
                className={tab === item.key ? "tab tab-on" : "tab"}
                onClick={() => setTab(item.key)}
              >
                {item.label} <span>{item.count}</span>
              </button>
            ))}
          </div>

          <label className="search-field template-search-field">
            <Icon name="search" size={16} />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t("Cari judul, mapel, kurikulum, kreator...", "Search title, subject, curriculum, creator...")}
              aria-label={t("Cari template", "Search templates")}
            />
          </label>
        </div>

        <div className="template-taxonomy-bar">
          <label className="template-filter-select">
            <span>{t("Kurikulum", "Curriculum")}</span>
            <select value={curriculum} onChange={(event) => handleCurriculumChange(event.target.value)}>
              <option value="">{t("Semua kurikulum", "All curricula")}</option>
              {curriculumOptions.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>

          <label className="template-filter-select">
            <span>{t("Jenjang", "Education level")}</span>
            <select value={educationLevel} onChange={(event) => handleLevelChange(event.target.value)}>
              <option value="">{t("Semua jenjang", "All levels")}</option>
              {levelOptions.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>

          <label className="template-filter-select">
            <span>{t("Kelas / Stage", "Grade / Stage")}</span>
            <select value={grade} onChange={(event) => handleGradeChange(event.target.value)}>
              <option value="">{t("Semua kelas", "All grades")}</option>
              {gradeOptions.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>

          <label className="template-filter-select">
            <span>{t("Mata pelajaran", "Subject")}</span>
            <select value={subject} onChange={(event) => setSubject(event.target.value)}>
              <option value="">{t("Semua mata pelajaran", "All subjects")}</option>
              {subjectOptions.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>

          {hasActiveFilters && (
            <button type="button" className="btn btn-outline btn-sm template-reset-btn" onClick={resetFilters}>
              <Icon name="rotate-ccw" size={14} /> {t("Reset filter", "Reset filters")}
            </button>
          )}
        </div>

        {loading ? (
          <TemplateCatalogSkeleton />
        ) : error ? (
          <EmptyState
            icon="file"
            title={t("Template gagal dimuat", "Failed to load templates")}
            text={error}
            action={
              <button type="button" className="btn btn-outline" onClick={() => void loadList()}>
                <Icon name="refresh" size={15} /> {t("Coba lagi", "Try again")}
              </button>
            }
          />
        ) : visibleTemplates.length === 0 ? (
          <EmptyState
            icon="search"
            title={t("Template tidak ditemukan", "No templates found")}
            text={
              tab === "mine"
                ? t("Kamu belum memiliki template pribadi pada filter ini. Buat template baru atau duplikat template bawaan.", "You have no personal templates matching this filter. Create one or duplicate a built-in template.")
                : t("Coba ubah kata kunci atau filter kurikulum, jenjang, kelas, dan mata pelajaran.", "Try changing your search keywords or curriculum, level, grade, and subject filters.")
            }
            action={
              hasActiveFilters ? (
                <button type="button" className="btn btn-outline" onClick={resetFilters}>
                  {t("Tampilkan semua template", "Show all templates")}
                </button>
              ) : user ? (
                <button type="button" className="btn btn-primary" onClick={openCreate}>
                  <Icon name="plus" size={15} /> {t("Buat template", "Create template")}
                </button>
              ) : undefined
            }
          />
        ) : (
          <div className="template-grid">
            {visibleTemplates.map((template) => {
              const creator = resolveCreator(template);
              const canManage = Boolean(user && template.ownerId === user.id && !template.isBuiltin);
              return (
                <TemplateCard
                  key={template.id}
                  template={template}
                  creator={creator}
                  busy={actionBusy === template.id}
                  onOpen={() => navigate(`${basePath}/${template.slug}`)}
                  onUse={() => void useTemplate(template)}
                  onEdit={() => openEdit(template)}
                  onDuplicate={() => void runTemplateAction(template, "duplicate")}
                  onDelete={() => setToDelete(template)}
                  onPublish={() => void runTemplateAction(template, "publish")}
                  onVisibility={() => void runTemplateAction(template, "visibility")}
                  onCopy={() => void runTemplateAction(template, "copy")}
                  canManage={canManage}
                />
              );
            })}
          </div>
        )}
      </section>
    </div>
  );

  return (
    <>
      {embedded ? (
        <Topbar title={t("Template soal", "Templates")}>
          <button type="button" className="btn btn-primary" onClick={openCreate}>
            <Icon name="plus" size={16} /> {t("Buat template", "Create template")}
          </button>
        </Topbar>
      ) : (
        publicHeader
      )}

      {embedded ? listBody : <main className="template-public-shell">{listBody}</main>}

      {formOpen && (
        <TemplateFormModal
          form={form}
          editing={editing}
          saving={saving}
          slugTouched={slugTouched}
          onSlugEdited={() => setSlugTouched(true)}
          onChange={changeForm}
          onClose={() => setFormOpen(false)}
          onSubmit={saveTemplate}
        />
      )}
      {toDelete && (
        <DeleteTemplateModal
          template={toDelete}
          deleting={deleting}
          onClose={() => !deleting && setToDelete(null)}
          onConfirm={() => void confirmDeleteTemplate()}
        />
      )}
    </>
  );
}

function TemplateCard({
  template,
  creator,
  busy,
  onOpen,
  onUse,
  onEdit,
  onDuplicate,
  onDelete,
  onPublish,
  onVisibility,
  onCopy,
  canManage,
}: {
  template: Template;
  creator: { name: string; picture: string | null; isOfficial: boolean };
  busy: boolean;
  onOpen: () => void;
  onUse: () => void;
  onEdit: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onPublish: () => void;
  onVisibility: () => void;
  onCopy: () => void;
  canManage: boolean;
}) {
  const { t } = usePreferences();

  return (
    <article className="template-card">
      <button type="button" className="template-card-main" onClick={onOpen}>
        <div className="template-card-copy">
          <div className="template-card-meta">
            {template.curriculum && <span className="template-meta-tag">{template.curriculum}</span>}
            {template.educationLevel && <span className="template-meta-tag">{template.educationLevel}</span>}
            {template.isBuiltin ? (
              <em className="badge badge-working">{t("Bawaan", "Built-in")}</em>
            ) : (
              <em className={`badge ${template.status === "published" ? "badge-published" : ""}`}>
                {template.status === "published" ? t("Terbit", "Published") : t("Draf", "Draft")}
              </em>
            )}
          </div>

          <h3>{template.name}</h3>
          <p>{template.description || t("Template ulangan yang dapat disesuaikan.", "Customizable exam template.")}</p>

          <div className="template-tags">
            <span>{template.subject}</span>
            {template.gradeLevel && <span>{template.gradeLevel}</span>}
            <span>
              {template.questionCount} {t("soal", "questions")}
            </span>
            <span>
              {template.durationMin} {t("menit", "min")}
            </span>
          </div>

          <div className="template-creator">
            {creator.isOfficial ? (
              <span className="template-creator-official" aria-hidden="true">
                <Icon name="shield" size={13} />
              </span>
            ) : (
              <Avatar name={creator.name} picture={creator.picture} size={20} />
            )}
            <span>
              {t("Oleh", "By")} <strong>{creator.name}</strong>
            </span>
          </div>
        </div>
        <span className="template-card-chevron" aria-hidden="true">
          <Icon name="chevron" size={16} />
        </span>
      </button>

      <div className="template-card-actions">
        <div className="template-card-primary-actions">
          <button type="button" className="btn btn-primary btn-sm" onClick={onUse} disabled={busy}>
            <Icon name="plus" size={14} /> {busy ? t("Menyiapkan...", "Preparing...") : t("Gunakan", "Use")}
          </button>
          <button type="button" className="btn btn-outline btn-sm" onClick={onDuplicate} disabled={busy}>
            {t("Duplikat", "Duplicate")}
          </button>
        </div>

        {canManage && (
          <div className="row-actions">
            <button
              type="button"
              className="icon-button"
              onClick={onEdit}
              disabled={busy}
              aria-label={`${t("Edit template", "Edit template")} ${template.name}`}
              title={t("Edit", "Edit")}
            >
              <Icon name="edit" size={15} />
            </button>
            <button
              type="button"
              className="icon-button"
              onClick={onPublish}
              disabled={busy}
              aria-label={template.status === "published" ? t("Jadikan draf", "Set draft") : t("Terbitkan", "Publish")}
              title={template.status === "published" ? t("Jadikan draf", "Set draft") : t("Terbitkan", "Publish")}
            >
              <Icon name={template.status === "published" ? "rotate-ccw" : "check"} size={15} />
            </button>
            <button
              type="button"
              className="icon-button"
              onClick={onVisibility}
              disabled={busy}
              aria-label={template.visibility === "public" ? t("Jadikan privat", "Make private") : t("Jadikan publik", "Make public")}
              title={template.visibility === "public" ? t("Privat", "Private") : t("Publik", "Public")}
            >
              <Icon name={template.visibility === "public" ? "globe" : "lock"} size={15} />
            </button>
            <button
              type="button"
              className="icon-button"
              onClick={onCopy}
              disabled={busy}
              aria-label={`${t("Salin URL", "Copy URL")} ${template.name}`}
              title={t("Salin URL", "Copy URL")}
            >
              <Icon name="copy" size={15} />
            </button>
            <button
              type="button"
              className="icon-button icon-danger"
              onClick={onDelete}
              disabled={busy}
              aria-label={`${t("Hapus template", "Delete template")} ${template.name}`}
              title={t("Hapus", "Delete")}
            >
              <Icon name="trash" size={15} />
            </button>
          </div>
        )}
      </div>
    </article>
  );
}

function DeleteTemplateModal({
  template,
  deleting,
  onClose,
  onConfirm,
}: {
  template: Template;
  deleting: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const { t } = usePreferences();
  return (
    <Modal
      icon="trash"
      title={t("Hapus template?", "Delete template?")}
      description={t("Tindakan ini tidak bisa dibatalkan.", "This action cannot be undone.")}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-outline" onClick={onClose} disabled={deleting}>
            {t("Batal", "Cancel")}
          </button>
          <button type="button" className="btn btn-danger" onClick={onConfirm} disabled={deleting}>
            {deleting ? t("Menghapus...", "Deleting...") : t("Ya, hapus", "Yes, delete")}
          </button>
        </>
      }
    >
      <p className="modal-text">
        {t("Template ", "Template ")}
        <b>{template.name}</b>
        {t(
          " akan dihapus permanen. Ulangan yang sudah dibuat dari template ini tidak ikut terhapus.",
          " will be permanently deleted. Exams already created from this template will remain intact.",
        )}
      </p>
    </Modal>
  );
}

function TemplateFormModal({
  form,
  editing,
  saving,
  slugTouched,
  onSlugEdited,
  onChange,
  onClose,
  onSubmit,
}: {
  form: TemplateFormState;
  editing: Template | null;
  saving: boolean;
  slugTouched: boolean;
  onSlugEdited: () => void;
  onChange: (key: keyof TemplateFormState, value: string | string[]) => void;
  onClose: () => void;
  onSubmit: (event: FormEvent) => void;
}) {
  const { t } = usePreferences();
  return (
    <Modal
      icon="file"
      title={editing ? t("Edit template", "Edit template") : t("Buat template", "Create template")}
      description={t(
        "Atur kurikulum, jenjang, dan konfigurasi awal. Template tetap dapat disesuaikan di editor setelah digunakan.",
        "Set curriculum, level, and initial defaults. Templates can still be adjusted in the editor after use.",
      )}
      onClose={() => !saving && onClose()}
      wide
      footer={
        <>
          <button type="button" className="btn btn-outline" onClick={onClose} disabled={saving}>
            {t("Batal", "Cancel")}
          </button>
          <button className="btn btn-primary" form="template-form" type="submit" disabled={saving}>
            {saving ? t("Menyimpan...", "Saving...") : t("Simpan template", "Save template")}
          </button>
        </>
      }
    >
      <form id="template-form" className="template-form" onSubmit={onSubmit}>
        <label className="field">
          <span>{t("Nama template *", "Template name *")}</span>
          <input
            required
            minLength={3}
            maxLength={100}
            value={form.name}
            onChange={(event) => onChange("name", event.target.value)}
            placeholder={t("Contoh: Matematika SMP Kelas 8: Persamaan Linear", "Example: Grade 8 Math: Linear Equations")}
          />
        </label>

        <label className="field">
          <span>{t("Slug URL *", "URL slug *")}</span>
          <input
            required
            minLength={3}
            maxLength={64}
            pattern="[a-z0-9]+(-[a-z0-9]+)*"
            value={form.slug}
            onChange={(event) => {
              onSlugEdited();
              onChange("slug", toSlug(event.target.value));
            }}
            placeholder="matematika-kelas-8-persamaan-linear"
          />
          <small>
            URL: {window.location.origin}/template/{form.slug || toSlug(form.name) || "template-name"}.{" "}
            {slugTouched
              ? t("Slug dapat diubah selama belum dipakai template lain.", "Slug can be changed if not used by another template.")
              : t("Slug dibuat otomatis dari nama.", "Slug is generated automatically from the name.")}
          </small>
        </label>

        <label className="field">
          <span>{t("Deskripsi", "Description")}</span>
          <textarea
            rows={2}
            maxLength={1200}
            value={form.description}
            onChange={(event) => onChange("description", event.target.value)}
            placeholder={t("Ringkasan materi pokok dan tujuan template", "Summary of covered topics and purpose")}
          />
        </label>

        <div className="template-form-grid">
          <label className="field">
            <span>{t("Kurikulum", "Curriculum")}</span>
            <input
              list="template-curriculum-options"
              maxLength={80}
              value={form.curriculum}
              onChange={(event) => onChange("curriculum", event.target.value)}
              placeholder="Kurikulum Merdeka"
            />
            <datalist id="template-curriculum-options">
              {CURRICULA.map((item) => (
                <option key={item} value={item} />
              ))}
            </datalist>
          </label>

          <label className="field">
            <span>{t("Jenjang", "Education level")}</span>
            <input
              list="template-level-options"
              maxLength={60}
              value={form.educationLevel}
              onChange={(event) => onChange("educationLevel", event.target.value)}
              placeholder="SMP / MTs"
            />
            <datalist id="template-level-options">
              {EDUCATION_LEVELS.map((item) => (
                <option key={item} value={item} />
              ))}
            </datalist>
          </label>

          <label className="field">
            <span>{t("Mata pelajaran *", "Subject *")}</span>
            <input
              list="template-subject-options"
              required
              maxLength={60}
              value={form.subject}
              onChange={(event) => onChange("subject", event.target.value)}
            />
            <datalist id="template-subject-options">
              {SUBJECTS.map((item) => (
                <option key={item} value={item} />
              ))}
            </datalist>
          </label>

          <label className="field">
            <span>{t("Kelas / Stage", "Grade / Stage")}</span>
            <input
              maxLength={80}
              value={form.gradeLevel}
              onChange={(event) => onChange("gradeLevel", event.target.value)}
              placeholder={t("Kelas 8 (Fase D)", "Grade 8")}
            />
          </label>

          <label className="field">
            <span>{t("Kategori", "Category")}</span>
            <input
              maxLength={60}
              value={form.category}
              onChange={(event) => onChange("category", event.target.value)}
              placeholder={t("Ulangan bab", "Chapter quiz")}
            />
          </label>

          <label className="field">
            <span>{t("Kesulitan", "Difficulty")}</span>
            <select value={form.difficulty} onChange={(event) => onChange("difficulty", event.target.value)}>
              <option value="Mudah">{t("Mudah", "Easy")}</option>
              <option value="Menengah">{t("Menengah", "Medium")}</option>
              <option value="Sulit">{t("Sulit", "Hard")}</option>
              <option value="Campuran">{t("Campuran", "Mixed")}</option>
            </select>
          </label>

          <label className="field">
            <span>{t("Jumlah soal (1-200)", "Questions (1-200)")}</span>
            <input
              type="number"
              required
              min={1}
              max={200}
              value={form.questionCount}
              onChange={(event) => onChange("questionCount", event.target.value)}
            />
          </label>

          <label className="field">
            <span>{t("Durasi (menit)", "Duration (min)")}</span>
            <input
              type="number"
              required
              min={1}
              max={600}
              value={form.durationMin}
              onChange={(event) => onChange("durationMin", event.target.value)}
            />
          </label>
        </div>

        <fieldset className="template-type-field">
          <legend>{t("Tipe soal yang disarankan", "Suggested question types")}</legend>
          <div className="template-type-grid">
            {TYPES.map((type) => (
              <label key={type}>
                <input
                  type="checkbox"
                  checked={form.questionTypes.includes(type)}
                  onChange={(event) =>
                    onChange(
                      "questionTypes",
                      event.target.checked ? [...form.questionTypes, type] : form.questionTypes.filter((item) => item !== type),
                    )
                  }
                />
                {getFormatLabel(type)}
              </label>
            ))}
          </div>
        </fieldset>

        <label className="field">
          <span>{t("Petunjuk pengerjaan", "Student instructions")}</span>
          <textarea
            rows={2}
            maxLength={2000}
            value={form.instructions}
            onChange={(event) => onChange("instructions", event.target.value)}
          />
        </label>

        <div className="template-form-grid">
          <label className="field">
            <span>{t("Visibilitas", "Visibility")}</span>
            <select value={form.visibility} onChange={(event) => onChange("visibility", event.target.value)}>
              <option value="private">{t("Privat: hanya saya", "Private: only me")}</option>
              <option value="public">{t("Publik", "Public")}</option>
            </select>
          </label>

          <label className="field">
            <span>{t("Status", "Status")}</span>
            <select value={form.status} onChange={(event) => onChange("status", event.target.value)}>
              <option value="draft">{t("Draf", "Draft")}</option>
              <option value="published">{t("Terbit", "Published")}</option>
            </select>
          </label>
        </div>
      </form>
    </Modal>
  );
}
