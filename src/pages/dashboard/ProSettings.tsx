import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Brand, Icon } from "../../components/Icon";
import { ProSettingsSkeleton } from "../../components/Skeleton";
import { Avatar, ErrorState } from "../../components/ui";
import { api, type ProBranding, type SchoolPlanDashboard } from "../../lib/api";
import { formatDateShort } from "../../lib/format";
import { useApi, useTitle } from "../../lib/hooks";
import { computeBrandText, isAccentReadable, resolveTheme, usePreferences } from "../../lib/preferences";
import { navigate, useLocation } from "../../lib/router";
import { uploadImage } from "../../lib/questions";
import { Topbar, useShell } from "./shell";

type Data = { active: boolean; branding: ProBranding };
type ProTab = "branding" | "school";

const PRESETS = ["#1b78c8", "#0f766e", "#15803d", "#b45309", "#be123c", "#6d28d9", "#334155"];
const HEX = /^#[0-9a-f]{6}$/i;
const DEFAULT_ACCENT = "#1b78c8";

function parseProTab(search: string): ProTab {
  const qTab = (new URLSearchParams(search).get("tab") ?? "").toLowerCase();
  if (qTab === "school" || qTab === "sekolah") return "school";
  if (qTab === "branding" || qTab === "tampilan") return "branding";
  const hash = typeof window !== "undefined" ? window.location.hash.replace(/^#/, "").toLowerCase() : "";
  return hash === "school" || hash === "sekolah" ? "school" : "branding";
}

export default function ProSettings() {
  const { prefs, t } = usePreferences();
  const activeTheme = resolveTheme(prefs.theme);
  useTitle(`${t("Fitur PRO", "PRO Features")} - Ulanganku`, true);
  const { notify } = useShell();
  const { search } = useLocation();
  const [activeTab, setActiveTab] = useState<ProTab>(() => parseProTab(search));

  useEffect(() => {
    setActiveTab(parseProTab(search));
  }, [search]);

  function selectTab(nextTab: ProTab) {
    setActiveTab(nextTab);
    navigate(nextTab === "school" ? "/dashboard/pro?tab=school" : "/dashboard/pro", {
      replace: true,
      scroll: false,
    });
  }

  const { data, error, loading, reload } = useApi<Data>("/pro/branding");
  const {
    data: schoolData,
    setData: setSchoolData,
    error: schoolError,
    loading: schoolLoading,
    reload: reloadSchool,
  } = useApi<SchoolPlanDashboard>("/school/plan");

  const [accent, setAccent] = useState(DEFAULT_ACCENT);
  const [schoolName, setSchoolName] = useState("");
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const [planSchoolName, setPlanSchoolName] = useState("");
  const [inheritBranding, setInheritBranding] = useState(true);
  const [savingPlan, setSavingPlan] = useState(false);
  const [emailInput, setEmailInput] = useState("");
  const [addingMembers, setAddingMembers] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [confirmRevokeId, setConfirmRevokeId] = useState<string | null>(null);

  useEffect(() => {
    if (!data) return;
    setAccent(data.branding.accent ?? DEFAULT_ACCENT);
    setSchoolName(data.branding.schoolName);
    setLogoUrl(data.branding.logoUrl);
  }, [data]);

  useEffect(() => {
    if (!schoolData?.plan) return;
    setPlanSchoolName(schoolData.plan.schoolName);
    setInheritBranding(schoolData.plan.inheritBranding);
  }, [schoolData]);

  const active = Boolean(data?.active);
  const safeAccent = HEX.test(accent) ? accent : DEFAULT_ACCENT;
  const accentTooBright = HEX.test(accent) && !isAccentReadable(accent);

  async function pickLogo(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    try {
      setLogoUrl(await uploadImage(file, { preserveTransparency: true, maxDim: 512 }));
    } catch (err) {
      notify((err as Error).message);
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function save() {
    if (!HEX.test(accent)) return notify(t("Kode warna harus berformat #RRGGBB.", "Color code must use #RRGGBB format."));
    setSaving(true);
    try {
      await api("/pro/branding", { method: "PUT", body: { accent, schoolName, logoUrl } });
      notify(t("Tampilan PRO disimpan.", "PRO appearance saved."));
      reload();
    } catch (err) {
      notify((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function saveSchoolSettings() {
    setSavingPlan(true);
    try {
      const updated = await api<SchoolPlanDashboard>("/school/plan", {
        method: "PUT",
        body: { schoolName: planSchoolName, inheritBranding },
      });
      setSchoolData(updated);
      notify(t("Pengaturan paket sekolah disimpan.", "School plan settings saved."));
    } catch (err) {
      notify((err as Error).message);
    } finally {
      setSavingPlan(false);
    }
  }

  async function handleAddMembers(e: React.FormEvent) {
    e.preventDefault();
    if (!emailInput.trim()) return;
    setAddingMembers(true);
    try {
      const updated = await api<SchoolPlanDashboard>("/school/members", {
        method: "POST",
        body: { emails: emailInput },
      });
      setSchoolData(updated);
      setEmailInput("");
      notify(t("Akses PRO berhasil dibagikan ke email tersebut.", "PRO access shared to those emails."));
    } catch (err) {
      notify((err as Error).message);
    } finally {
      setAddingMembers(false);
    }
  }

  async function handleRemoveMember(memberId: string, email: string) {
    setRemovingId(memberId);
    try {
      const updated = await api<SchoolPlanDashboard>(`/school/members/${encodeURIComponent(memberId)}`, {
        method: "DELETE",
      });
      setSchoolData(updated);
      setConfirmRevokeId(null);
      notify(t(`Akses PRO untuk ${email} dicabut.`, `Revoked PRO access for ${email}.`));
    } catch (err) {
      notify((err as Error).message);
    } finally {
      setRemovingId(null);
    }
  }

  function upgrade(school = false) {
    navigate(school ? "/unlockpro?tier=school" : "/unlockpro");
  }

  const previewStyle = {
    "--brand": safeAccent,
    "--brand-text": computeBrandText(safeAccent, activeTheme),
    "--brand-fill": safeAccent,
    "--brand-hover": `color-mix(in srgb, ${safeAccent} 85%, black)`,
    "--brand-soft": `color-mix(in srgb, ${safeAccent} ${activeTheme === "dark" ? "18%" : "16%"}, var(--surface))`,
  } as CSSProperties;

  return (
    <>
      <Topbar title={t("Fitur PRO", "PRO Features")} />
      <div className="page-content">
        <section className="welcome-row">
          <div>
            <span className="eyebrow">PRO</span>
            <h1>{activeTab === "school" ? t("Pro Plan Sekolah", "School Pro Plan") : t("Tampilan ulangan", "Exam branding")}</h1>
            <p>
              {activeTab === "school"
                ? t("Kelola pembagian akses PRO ke email guru lain dan grup komunikasi sekolah.", "Manage PRO seat sharing to other teacher emails and school communication groups.")
                : t("Sesuaikan halaman ulangan murid dengan identitas sekolahmu.", "Customize the student exam page with your school identity.")}
            </p>
          </div>
        </section>

        <div className="settings-tabs-bar">
          <div className="tabs" role="tablist" aria-label={t("Kategori fitur PRO", "PRO feature categories")}>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "branding"}
              className={activeTab === "branding" ? "tab tab-on" : "tab"}
              onClick={() => selectTab("branding")}
            >
              <Icon name="image" size={14} /> {t("Tampilan ulangan", "Exam branding")}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "school"}
              className={activeTab === "school" ? "tab tab-on" : "tab"}
              onClick={() => selectTab("school")}
            >
              <Icon name="users" size={14} /> {t("Paket Sekolah & Anggota", "School Plan & Members")}
              {schoolData?.active && schoolData.plan && (
                <span>
                  {schoolData.plan.usedSeats}/{schoolData.plan.maxSeats}
                </span>
              )}
            </button>
          </div>
        </div>

        {activeTab === "branding" && (
          <>
            {loading && !data && <ProSettingsSkeleton tab="branding" />}
            {error && !data && <ErrorState message={error.message} onRetry={reload} />}

            {data && !active && (
              <div className="notice notice-warn" role="status">
                <Icon name="lock" size={16} />
                <span>
                  {t("Pengaturan ini khusus pengguna PRO. Kamu masih bisa melihat pratinjaunya.", "This setting is exclusive to PRO users. You can still view the preview.")}{" "}
                  <button type="button" className="text-button pro-inline" onClick={() => upgrade(false)}>{t("Upgrade ke PRO", "Upgrade to PRO")}</button>
                </span>
              </div>
            )}

            {data && active && data.branding.inheritedFromSchool && (
              <div className="notice" role="status">
                <Icon name="shield" size={16} />
                <span>
                  {t(
                    "Saat ini kamu mewarisi tampilan branding dari Pro Plan Sekolah. Simpan perubahan di bawah jika ingin memakai tampilan pribadimu sendiri.",
                    "You are currently inheriting branding from your School Pro Plan. Save changes below to override with your own branding.",
                  )}
                </span>
              </div>
            )}

            {data && (
              <div className="pro-layout">
                <section className="panel">
                  <div className="panel-heading"><div><h2>{t("Identitas sekolah", "School identity")}</h2><p>{t(`Berlaku di halaman ulangan murid (${window.location.host}/nama-ulangan).`, `Applies to student exam pages (${window.location.host}/exam-slug).`)}</p></div></div>

                  <label className="field">
                    <span>{t("Nama sekolah", "School name")}</span>
                    <input className="plain-input" maxLength={60} placeholder={t("Contoh: SMPN 1 Contoh", "Example: Springfield High School")} value={schoolName} disabled={!active} onChange={(e) => setSchoolName(e.target.value)} />
                    <small>{t("Menggantikan nama \"Ulanganku\" di bagian atas halaman ulangan. Kosongkan untuk memakai nama bawaan.", "Replaces \"Ulanganku\" at the top of the exam page. Leave blank to use default.")}</small>
                  </label>

                  <div className="field">
                    <span>{t("Logo sekolah", "School logo")}</span>
                    <div className="logo-row">
                      {logoUrl ? <img className="logo-preview" src={logoUrl} alt={t("Logo sekolah", "School logo")} /> : <div className="logo-preview logo-empty"><Icon name="image" size={20} /></div>}
                      <div className="image-actions">
                        <button type="button" className="btn btn-outline btn-sm" disabled={!active || uploading} onClick={() => fileRef.current?.click()}>
                          <Icon name="upload" size={15} /> {uploading ? t("Mengunggah...", "Uploading...") : logoUrl ? t("Ganti logo", "Change logo") : t("Unggah logo", "Upload logo")}
                        </button>
                        {logoUrl && <button type="button" className="btn btn-outline btn-sm" disabled={!active} onClick={() => setLogoUrl(null)}>{t("Hapus", "Remove")}</button>}
                      </div>
                      <input ref={fileRef} type="file" accept="image/png,image/webp,image/jpeg,image/svg+xml" hidden onChange={(e) => pickLogo(e.target.files?.[0])} />
                    </div>
                    <small>{t("Mendukung PNG, WebP, atau SVG transparan tanpa latar belakang. Dipakai juga sebagai ikon tab browser.", "Supports transparent PNG, WebP, or SVG images without a background. Also used as the browser tab icon.")}</small>
                  </div>

                  <div className="field">
                    <span>{t("Warna aksen", "Accent color")}</span>
                    <div className="color-row">
                      <input type="color" aria-label={t("Pilih warna", "Pick color")} className="color-input" value={safeAccent} disabled={!active} onChange={(e) => setAccent(e.target.value)} />
                      <input className="plain-input color-hex" maxLength={7} value={accent} disabled={!active} onChange={(e) => setAccent(e.target.value.trim())} aria-label={t("Kode warna hex", "Hex color code")} />
                    </div>
                    <div className="swatches">
                      {PRESETS.map((color) => (
                        <button
                          key={color}
                          type="button"
                          aria-pressed={safeAccent.toLowerCase() === color}
                          className={`swatch${safeAccent.toLowerCase() === color ? " swatch-on" : ""}`}
                          style={{ background: color }}
                          aria-label={`${t("Warna", "Color")} ${color}`}
                          disabled={!active}
                          onClick={() => setAccent(color)}
                        />
                      ))}
                    </div>
                    {accentTooBright ? (
                      <small className="text-bad" role="alert">
                        {t(
                          "Warna ini terlalu terang sehingga teks tombol sulit dibaca dan akan ditolak saat disimpan.",
                          "This color is too bright for readable button text and will be rejected on save.",
                        )}
                      </small>
                    ) : (
                      <small>{t("Warna yang terlalu terang akan ditolak agar teks tombol tetap terbaca.", "Overly bright colors will be rejected so button text stays readable.")}</small>
                    )}
                  </div>

                  <button type="button" className="btn btn-primary" onClick={save} disabled={!active || saving}>
                    {saving ? t("Menyimpan...", "Saving...") : t("Simpan perubahan", "Save changes")}
                  </button>
                </section>

                <section className="panel">
                  <div className="panel-heading"><div><h2>{t("Pratinjau", "Preview")}</h2><p>{t("Seperti inilah tampilan halaman ulangan murid.", "This is how the student exam page will look.")}</p></div></div>
                  <div className="pro-preview" style={previewStyle}>
                    <div className="pro-preview-header"><Brand size={24} name={schoolName.trim() || "Ulanganku"} logo={logoUrl} /></div>
                    <div className="pro-preview-body">
                      <span className="eyebrow">{t("ULANGAN", "EXAM")}</span>
                      <strong>{t("Contoh Ulangan Harian", "Sample Daily Exam")}</strong>
                      <div className="l-mock-option l-mock-option-on"><i /> {t("Pilihan yang dipilih", "Selected option")}</div>
                      <div className="l-mock-option">{t("Pilihan lainnya", "Other option")}</div>
                      <span className="btn btn-primary btn-block">{t("Mulai mengerjakan", "Start exam")}</span>
                    </div>
                  </div>
                </section>
              </div>
            )}
          </>
        )}

        {activeTab === "school" && (
          <div className="settings-stack">
            {schoolLoading && !schoolData && <ProSettingsSkeleton tab="school" />}
            {schoolError && !schoolData && <ErrorState message={schoolError.message} onRetry={reloadSchool} />}

            {schoolData && !schoolData.active && (
              <section className="panel">
                <div className="panel-heading">
                  <div>
                    <h2>{t("Bagikan akses PRO ke seluruh guru sekolah", "Share PRO access with your whole school")}</h2>
                    <p>
                      {t(
                        "Dengan Pro Plan Sekolah, satu pembelian bisa dibagikan hingga 70 email guru sekaligus, plus fitur membuat grup komunikasi guru di Chat.",
                        "With School Pro Plan, a single subscription can be shared with up to 70 teacher emails, plus teacher group chats.",
                      )}
                    </p>
                  </div>
                </div>

                <div className="school-tier-grid">
                  <div className="school-tier-card">
                    <strong>School Pro Starter</strong>
                    <div className="school-tier-seats">15 email</div>
                    <p>{t("Rp 130.000 / bulan · Rp 1.250.000 / tahun", "Rp 130,000 / mo · Rp 1,250,000 / yr")}</p>
                  </div>
                  <div className="school-tier-card">
                    <strong>School Pro Medium</strong>
                    <div className="school-tier-seats">35 email</div>
                    <p>{t("Rp 275.000 / bulan · Rp 2.575.000 / tahun", "Rp 275,000 / mo · Rp 2,575,000 / yr")}</p>
                  </div>
                  <div className="school-tier-card">
                    <strong>School Pro Max</strong>
                    <div className="school-tier-seats">70 email</div>
                    <p>{t("Rp 450.000 / bulan · Rp 4.250.000 / tahun", "Rp 450,000 / mo · Rp 4,250,000 / yr")}</p>
                  </div>
                </div>

                <div style={{ marginTop: 16 }}>
                  <button type="button" className="btn btn-primary" onClick={() => upgrade(true)}>
                    <Icon name="sparkle" size={16} /> {t("Berlangganan Pro Plan Sekolah", "Subscribe to School Pro Plan")}
                  </button>
                </div>
              </section>
            )}

            {schoolData && schoolData.active && schoolData.plan && !schoolData.isOwner && (
              <section className="panel">
                <div className="panel-heading">
                  <div>
                    <h2>{schoolData.plan.schoolName || t("Anggota Pro Plan Sekolah", "School Pro Plan Member")}</h2>
                    <p>
                      {t(
                        `Akses PRO kamu aktif melalui paket sekolah yang dikelola oleh ${schoolData.plan.ownerEmail}.`,
                        `Your PRO access is active via the school plan managed by ${schoolData.plan.ownerEmail}.`,
                      )}
                    </p>
                  </div>
                  <em className="badge badge-done">{t("Aktif", "Active")}</em>
                </div>
                <dl className="pro-summary">
                  <div><dt>{t("Berlaku sampai", "Valid until")}</dt><dd>{formatDateShort(schoolData.plan.expiresOn)}</dd></div>
                  <div><dt>{t("Total anggota sekolah", "Total school members")}</dt><dd>{schoolData.plan.usedSeats}/{schoolData.plan.maxSeats} email</dd></div>
                </dl>
                <div className="school-actions-row">
                  <button type="button" className="btn btn-primary" onClick={() => navigate("/dashboard/chat?newGroup=school")}>
                    <Icon name="message" size={16} /> {t("Buat Grup Chat Sekolah", "Create School Group Chat")}
                  </button>
                  <button type="button" className="btn btn-outline" onClick={() => navigate(`/dashboard/chat?dm=${encodeURIComponent(schoolData.plan!.ownerEmail)}`)}>
                    {t("Chat Admin Sekolah", "Chat School Admin")}
                  </button>
                </div>
              </section>
            )}

            {schoolData && schoolData.active && schoolData.plan && schoolData.isOwner && (
              <>
                <section className="panel">
                  <div className="panel-heading">
                    <div>
                      <h2>{t("Ringkasan & Pengaturan Sekolah", "School Summary & Settings")}</h2>
                      <p>
                        {t(
                          `Berlaku sampai ${formatDateShort(schoolData.plan.expiresOn)} · ${schoolData.plan.usedSeats} dari ${schoolData.plan.maxSeats} kursi email terpakai`,
                          `Valid until ${formatDateShort(schoolData.plan.expiresOn)} · ${schoolData.plan.usedSeats} of ${schoolData.plan.maxSeats} email seats used`,
                        )}
                      </p>
                    </div>
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => navigate("/dashboard/chat?newGroup=school")}>
                      <Icon name="message" size={15} /> {t("Buat Grup Sekolah", "Create School Group")}
                    </button>
                  </div>

                  <div className="progress" style={{ marginBottom: 18 }}>
                    <div>
                      <span
                        style={{
                          width: `${Math.min(100, Math.round((schoolData.plan.usedSeats / Math.max(1, schoolData.plan.maxSeats)) * 100))}%`,
                        }}
                      />
                    </div>
                    <small>
                      {t(
                        `Sisa kuota: ${Math.max(0, schoolData.plan.maxSeats - schoolData.plan.usedSeats)} email`,
                        `Remaining quota: ${Math.max(0, schoolData.plan.maxSeats - schoolData.plan.usedSeats)} emails`,
                      )}
                    </small>
                  </div>

                  <label className="field">
                    <span>{t("Nama sekolah", "School name")}</span>
                    <input
                      className="plain-input"
                      maxLength={60}
                      placeholder={t("Contoh: SMAN 1 Nusantara", "Example: Springfield High School")}
                      value={planSchoolName}
                      onChange={(e) => setPlanSchoolName(e.target.value)}
                    />
                  </label>

                  <div className="toggle-row">
                    <div>
                      <strong>{t("Wariskan branding sekolah ke anggota", "Share school branding with members")}</strong>
                      <span>
                        {t(
                          "Guru anggota yang belum mengatur logo/warna pribadi otomatis memakai tampilan sekolahmu.",
                          "Member teachers who haven't customized branding will inherit your school branding.",
                        )}
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={inheritBranding}
                      aria-label={t("Wariskan branding sekolah ke anggota", "Share school branding with members")}
                      className={`toggle ${inheritBranding ? "toggle-on" : ""}`}
                      disabled={savingPlan}
                      onClick={() => setInheritBranding((v) => !v)}
                    >
                      <span />
                    </button>
                  </div>

                  <div style={{ marginTop: 14 }}>
                    <button type="button" className="btn btn-primary" disabled={savingPlan} onClick={() => void saveSchoolSettings()}>
                      {savingPlan ? t("Menyimpan...", "Saving...") : t("Simpan pengaturan sekolah", "Save school settings")}
                    </button>
                  </div>
                </section>

                <section className="panel">
                  <div className="panel-heading">
                    <div>
                      <h2>{t("Bagikan akses PRO ke email lain", "Share PRO access to other emails")}</h2>
                      <p>
                        {t(
                          "Masukkan satu atau beberapa email (pisahkan dengan koma, spasi, atau baris baru). Email langsung mendapat akses PRO saat login dengan Google.",
                          "Enter one or more emails (separated by commas, spaces, or newlines). Access activates automatically when they sign in with Google.",
                        )}
                      </p>
                    </div>
                  </div>

                  <form className="school-add-form" onSubmit={handleAddMembers}>
                    <textarea
                      className="plain-input school-emails-input"
                      rows={2}
                      aria-label={t("Daftar email guru untuk dibagikan akses PRO", "Teacher email addresses to share PRO access")}
                      placeholder={t("guru1@sekolah.sch.id, guru2@gmail.com", "teacher1@school.edu, teacher2@gmail.com")}
                      value={emailInput}
                      onChange={(e) => setEmailInput(e.target.value)}
                      disabled={addingMembers}
                    />
                    <button type="submit" className="btn btn-primary" disabled={addingMembers || !emailInput.trim()}>
                      <Icon name="plus" size={16} />
                      {addingMembers ? t("Menambahkan...", "Adding...") : t("Bagikan PRO", "Share PRO")}
                    </button>
                  </form>

                  {schoolData.members.length === 0 ? (
                    <p className="panel-empty">
                      {t(
                        "Belum ada email anggota yang ditambahkan. Masukkan email guru di atas untuk membagikan fitur PRO.",
                        "No member emails added yet. Enter teacher emails above to share PRO features.",
                      )}
                    </p>
                  ) : (
                    <div className="table school-member-table">
                      {schoolData.members.map((member) => (
                        <div className="table-row school-member-row" key={member.id}>
                          <div className="school-member-identity">
                            <Avatar name={member.name || member.email} picture={member.picture} size={34} />
                            <div className="school-member-copy">
                              <strong>{member.name || member.email}</strong>
                              <span>{member.email}</span>
                            </div>
                          </div>
                          <div className="school-member-badges">
                            <em className={`badge ${member.registered ? "badge-done" : "badge-draft"}`}>
                              {member.registered ? t("Sudah login", "Registered") : t("Menunggu login", "Pending login")}
                            </em>
                            {member.e2eeReady && (
                              <em className="badge badge-published">
                                <Icon name="lock" size={11} /> E2EE
                              </em>
                            )}
                          </div>
                          <div className="school-member-actions">
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              onClick={() => navigate(`/dashboard/chat?dm=${encodeURIComponent(member.email)}`)}
                            >
                              <Icon name="message" size={14} /> {t("Chat", "Chat")}
                            </button>
                            {confirmRevokeId === member.id ? (
                              <>
                                <button
                                  type="button"
                                  className="btn btn-danger btn-sm"
                                  disabled={removingId === member.id}
                                  onClick={() => void handleRemoveMember(member.id, member.email)}
                                >
                                  {removingId === member.id ? "..." : t("Ya, Cabut", "Confirm")}
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-outline btn-sm"
                                  disabled={removingId === member.id}
                                  onClick={() => setConfirmRevokeId(null)}
                                >
                                  {t("Batal", "Cancel")}
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                className="btn btn-danger-outline btn-sm"
                                disabled={removingId === member.id}
                                onClick={() => setConfirmRevokeId(member.id)}
                              >
                                <Icon name="trash" size={14} /> {t("Cabut", "Revoke")}
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </>
            )}
          </div>
        )}
      </div>
    </>
  );
}
