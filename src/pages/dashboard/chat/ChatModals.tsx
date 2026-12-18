import { useId, useState } from "react";
import { Icon } from "../../../components/Icon";
import { Avatar, Modal } from "../../../components/ui";
import {
  api,
  type ChatConversation,
  type ChatKeyBundle,
  type ChatKeyLookupItem,
  type SchoolPlanDashboard,
} from "../../../lib/api";
import {
  decryptPrivateBundleWithPin,
  encryptPrivateBundleWithPin,
  generateIdentityKeyPair,
  generateRecoveryCode,
  generateRoomKey,
  saveLocalIdentity,
  wrapRoomKeyForRecipient,
  type LoadedIdentity,
} from "../../../lib/e2ee";
import { copyText } from "../../../lib/hooks";
import { usePreferences } from "../../../lib/preferences";
import { navigate } from "../../../lib/router";

export function E2eeSetupView({
  userId,
  userEmail,
  serverKey,
  onReady,
  notify,
}: {
  userId: string;
  userEmail: string;
  serverKey: ChatKeyBundle | null;
  onReady: (identity: LoadedIdentity, savedServerKey?: ChatKeyBundle | null) => void;
  notify: (msg: string) => void;
}) {
  const { t } = usePreferences();
  const [pin, setPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [showPin, setShowPin] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resetMode, setResetMode] = useState(false);
  const pinInputId = useId();

  const creating = !serverKey || resetMode;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const trimmed = pin.trim();
    if (trimmed.length < 6) {
      setError(t("PIN keamanan minimal 6 karakter.", "Security PIN must be at least 6 characters."));
      return;
    }
    if (creating && trimmed !== confirmPin.trim()) {
      setError(t("Konfirmasi PIN tidak cocok.", "PIN confirmation does not match."));
      return;
    }

    setBusy(true);
    try {
      if (creating) {
        const identity = await generateIdentityKeyPair(serverKey ? serverKey.keyVersion + 1 : 1);
        const backup = await encryptPrivateBundleWithPin(identity, trimmed);
        const savedRes = await api<{ key: ChatKeyBundle | null }>("/messaging/keys/me", {
          method: "PUT",
          body: {
            publicKeyJwk: identity.publicKeyJwk,
            signingPublicKeyJwk: identity.signingPublicKeyJwk,
            ...backup,
            reset: Boolean(serverKey && resetMode),
          },
        });
        const syncedIdentity: LoadedIdentity = {
          ...identity,
          keyVersion: savedRes.key?.keyVersion ?? identity.keyVersion,
        };
        await saveLocalIdentity(userId, syncedIdentity);
        notify(
          resetMode
            ? t("Kunci keamanan baru berhasil dibuat.", "New chat security key created.")
            : t("Keamanan chat berhasil diaktifkan.", "Chat security enabled."),
        );
        onReady(syncedIdentity, savedRes.key);
      } else {
        const identity = await decryptPrivateBundleWithPin(serverKey, trimmed);
        await saveLocalIdentity(userId, identity);
        notify(t("Kunci chat berhasil dibuka.", "Chat keys unlocked."));
        onReady(identity, serverKey);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="chat-e2ee-gate">
      <div className="panel chat-e2ee-card">
        <div className="chat-e2ee-head">
          <span className="chat-e2ee-icon">
            <Icon name="lock" size={22} />
          </span>
          <div>
            <h2>
              {creating
                ? resetMode
                  ? t("Buat Ulang Kunci Chat", "Reset Chat Key")
                  : t("Aktifkan Chat", "Enable Chat")
                : t("Buka Kunci Chat", "Unlock Chat")}
            </h2>
            <p>
              {creating
                ? t(
                    `Buat PIN keamanan untuk akun ${userEmail}. Simpan PIN ini agar Anda dapat membuka riwayat chat di perangkat lain.`,
                    `Create a security PIN for ${userEmail}. Keep this PIN so you can unlock your chat history on other devices.`,
                  )
                : t(
                    "Masukkan PIN keamanan chat Anda untuk membuka riwayat percakapan di perangkat ini.",
                    "Enter your chat security PIN to unlock conversations on this device.",
                  )}
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="chat-e2ee-form">
          <div className="field">
            <div className="chat-pin-label-row">
              <label htmlFor={pinInputId}>{t("PIN Keamanan Chat", "Chat Security PIN")}</label>
              {creating && (
                <div className="chat-copy-code-row">
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => {
                      const code = generateRecoveryCode();
                      setPin(code);
                      setConfirmPin(code);
                      setShowPin(true);
                      setCopiedCode(false);
                      setError(null);
                    }}
                  >
                    {t("Buat kode acak", "Generate code")}
                  </button>
                  {pin.trim().length >= 6 && (
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => {
                        void copyText(pin.trim()).then((ok) => {
                          if (ok) {
                            setCopiedCode(true);
                            window.setTimeout(() => setCopiedCode(false), 2000);
                          }
                        });
                      }}
                    >
                      {copiedCode ? t("Tersalin", "Copied") : t("Salin PIN/Kode", "Copy PIN/Code")}
                    </button>
                  )}
                </div>
              )}
            </div>
            <div className="chat-pin-input-wrap">
              <input
                id={pinInputId}
                type={showPin ? "text" : "password"}
                className="plain-input"
                autoComplete={creating ? "new-password" : "current-password"}
                placeholder={t("Minimal 6 karakter...", "At least 6 characters...")}
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                disabled={busy}
              />
              <button
                type="button"
                className="icon-button chat-pin-toggle"
                aria-pressed={showPin}
                aria-label={showPin ? t("Sembunyikan PIN", "Hide PIN") : t("Tampilkan PIN", "Show PIN")}
                onClick={() => setShowPin((v) => !v)}
                disabled={busy}
              >
                <Icon name={showPin ? "eye-off" : "eye"} size={16} />
              </button>
            </div>
          </div>

          {creating && (
            <label className="field">
              <span>{t("Ulangi PIN Keamanan", "Confirm Security PIN")}</span>
              <input
                type={showPin ? "text" : "password"}
                className="plain-input"
                autoComplete="new-password"
                placeholder={t("Ketik ulang PIN yang sama...", "Re-enter the same PIN...")}
                value={confirmPin}
                onChange={(e) => setConfirmPin(e.target.value)}
                disabled={busy}
              />
            </label>
          )}

          {resetMode && (
            <div className="notice notice-danger" role="alert">
              <Icon name="alert" size={16} />
              <span>
                {t(
                  "Peringatan: membuat ulang kunci akan membuat pesan lama dari perangkat sebelumnya tidak bisa dibuka lagi.",
                  "Warning: resetting your key means older messages from previous sessions can no longer be opened.",
                )}
              </span>
            </div>
          )}

          {error && (
            <div className="notice notice-danger" role="alert">
              <Icon name="alert" size={16} />
              <span>{error}</span>
            </div>
          )}

          <div className="chat-e2ee-actions">
            <button type="submit" className="btn btn-primary" disabled={busy}>
              <Icon name="lock" size={16} />
              {busy
                ? t("Memproses kunci...", "Processing keys...")
                : creating
                  ? t("Simpan & Aktifkan Chat", "Save & Enable Chat")
                  : t("Buka Chat", "Unlock Chat")}
            </button>
            {serverKey && !resetMode && (
              <button
                type="button"
                className="btn btn-outline"
                disabled={busy}
                onClick={() => {
                  setResetMode(true);
                  setPin("");
                  setConfirmPin("");
                  setError(null);
                }}
              >
                {t("Lupa PIN? Buat kunci baru", "Forgot PIN? Reset key")}
              </button>
            )}
            {resetMode && (
              <button
                type="button"
                className="btn btn-outline"
                disabled={busy}
                onClick={() => {
                  setResetMode(false);
                  setPin("");
                  setConfirmPin("");
                  setError(null);
                }}
              >
                {t("Kembali", "Back")}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}

export function NewChatModal({
  myEmail,
  identity,
  initialEmail = "",
  onClose,
  onCreated,
}: {
  myEmail: string;
  identity: LoadedIdentity;
  initialEmail?: string;
  onClose: () => void;
  onCreated: (conv: ChatConversation, roomKey?: CryptoKey) => void;
}) {
  const { t } = usePreferences();
  const [email, setEmail] = useState(initialEmail);
  const [alias, setAlias] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const target = email.trim().toLowerCase();
    if (!target || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(target)) {
      setError(t("Masukkan alamat email yang valid.", "Please enter a valid email address."));
      return;
    }
    if (target === myEmail.toLowerCase()) {
      setError(t("Tidak dapat memulai chat dengan email sendiri.", "You cannot start a chat with your own email."));
      return;
    }

    setBusy(true);
    try {
      const lookupRes = await api<{ keys: ChatKeyLookupItem[] }>("/messaging/keys/lookup", {
        method: "POST",
        body: { emails: [target] },
      });
      const peer = lookupRes.keys[0];
      const draftId = globalThis.crypto.randomUUID();
      const roomKey = await generateRoomKey();
      const selfWrap = await wrapRoomKeyForRecipient(roomKey, identity.publicKeyJwk, draftId, 1);
      const wrappedKeys = [{ email: myEmail.toLowerCase(), keyVersion: 1, ...selfWrap }];
      if (peer?.hasKey && peer.publicKeyJwk) {
        const peerWrap = await wrapRoomKeyForRecipient(roomKey, peer.publicKeyJwk, draftId, 1);
        wrappedKeys.push({ email: target, keyVersion: 1, ...peerWrap });
      }
      const trimmedAlias = alias.trim();
      const res = await api<{ conversation: ChatConversation; created: boolean }>("/messaging/conversations/direct", {
        method: "POST",
        body: { id: draftId, email: target, alias: trimmedAlias || undefined, wrappedKeys },
      });
      onCreated(res.conversation, res.created ? roomKey : undefined);
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      icon="message"
      title={t("Chat Baru", "New Chat")}
      description={t("Mulai percakapan 1-on-1 dengan rekan guru atau email lain.", "Start a 1-on-1 conversation with another teacher or email.")}
      onClose={() => !busy && onClose()}
    >
      <form onSubmit={handleCreate} className="chat-modal-form">
        <label className="field">
          <span>{t("Email tujuan", "Recipient email")}</span>
          <input
            type="email"
            className="plain-input"
            placeholder="rekan@sekolah.sch.id"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={busy}
          />
          <small>
            {t(
              "Jika penerima belum pernah membuka Chat Ulanganku, ruang chat tetap dibuat dan mereka bisa membaca pesan setelah masuk.",
              "If the recipient hasn't opened Ulanganku Chat yet, the room is still created and they can read messages once they sign in.",
            )}
          </small>
        </label>

        <label className="field">
          <span>{t("Nama kontak / Alias (opsional)", "Contact name / Alias (optional)")}</span>
          <input
            type="text"
            className="plain-input"
            maxLength={60}
            placeholder={t("Contoh: Pak Budi (Matematika)", "Example: Mr. John (Math)")}
            value={alias}
            onChange={(e) => setAlias(e.target.value)}
            disabled={busy}
          />
          <small>
            {t(
              "Seperti nama kontak di WhatsApp. Hanya terlihat oleh Anda.",
              "Like a WhatsApp contact name. Only visible to you.",
            )}
          </small>
        </label>

        {error && (
          <div className="notice notice-danger" role="alert">
            <Icon name="alert" size={16} />
            <span>{error}</span>
          </div>
        )}

        <div className="modal-footer" style={{ padding: 0, border: 0 }}>
          <button type="button" className="btn btn-outline" onClick={onClose} disabled={busy}>
            {t("Batal", "Cancel")}
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy || !email.trim()}>
            <Icon name="send" size={15} />
            {busy ? t("Membuka...", "Opening...") : t("Mulai Chat", "Start Chat")}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function NewGroupModal({
  myEmail,
  identity,
  schoolPlan,
  preselectSchool = false,
  onClose,
  onCreated,
}: {
  myEmail: string;
  identity: LoadedIdentity;
  schoolPlan: SchoolPlanDashboard | null;
  preselectSchool?: boolean;
  onClose: () => void;
  onCreated: (conv: ChatConversation, roomKey: CryptoKey) => void;
}) {
  const { t } = usePreferences();
  const hasSchoolAccess = Boolean(schoolPlan?.active && schoolPlan.plan);
  const candidateSchoolEmails = (() => {
    if (!schoolPlan?.active || !schoolPlan.plan) return [] as { email: string; label: string }[];
    const list: { email: string; label: string }[] = [];
    const ownerEmail = schoolPlan.plan.ownerEmail.toLowerCase();
    if (ownerEmail !== myEmail.toLowerCase()) {
      list.push({ email: ownerEmail, label: `${ownerEmail} (Admin Sekolah)` });
    }
    for (const m of schoolPlan.members) {
      if (m.email.toLowerCase() !== myEmail.toLowerCase()) {
        list.push({ email: m.email.toLowerCase(), label: m.name ? `${m.name} (${m.email})` : m.email });
      }
    }
    return list;
  })();

  const [title, setTitle] = useState(
    preselectSchool && schoolPlan?.plan?.schoolName ? `Grup ${schoolPlan.plan.schoolName}` : "",
  );
  const [selectedSchoolEmails, setSelectedSchoolEmails] = useState<string[]>(() =>
    preselectSchool ? candidateSchoolEmails.map((c) => c.email) : [],
  );
  const [extraEmails, setExtraEmails] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function toggleSchoolEmail(em: string) {
    setSelectedSchoolEmails((prev) => (prev.includes(em) ? prev.filter((x) => x !== em) : [...prev, em]));
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const trimmedTitle = title.trim();
    if (trimmedTitle.length < 2) {
      setError(t("Nama grup minimal 2 karakter.", "Group name must be at least 2 characters."));
      return;
    }
    const parsedExtra = extraEmails
      .split(/[\s,;]+/)
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    const allMembers = [...new Set([...selectedSchoolEmails, ...parsedExtra])].filter(
      (em) => em !== myEmail.toLowerCase(),
    );
    if (allMembers.length === 0) {
      setError(t("Pilih atau masukkan minimal satu email anggota.", "Select or enter at least one member email."));
      return;
    }
    for (const em of allMembers) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(em)) {
        setError(t(`Email tidak valid: ${em}`, `Invalid email: ${em}`));
        return;
      }
    }

    setBusy(true);
    try {
      const lookupRes = await api<{ keys: ChatKeyLookupItem[] }>("/messaging/keys/lookup", {
        method: "POST",
        body: { emails: allMembers },
      });
      const draftId = globalThis.crypto.randomUUID();
      const roomKey = await generateRoomKey();
      const selfWrap = await wrapRoomKeyForRecipient(roomKey, identity.publicKeyJwk, draftId, 1);
      const wrappedKeys = [{ email: myEmail.toLowerCase(), keyVersion: 1, ...selfWrap }];
      for (const peer of lookupRes.keys) {
        if (peer.hasKey && peer.publicKeyJwk) {
          const wrap = await wrapRoomKeyForRecipient(roomKey, peer.publicKeyJwk, draftId, 1);
          wrappedKeys.push({ email: peer.email, keyVersion: 1, ...wrap });
        }
      }
      const res = await api<{ conversation: ChatConversation }>("/messaging/conversations/group", {
        method: "POST",
        body: {
          id: draftId,
          title: trimmedTitle,
          memberEmails: allMembers,
          wrappedKeys,
        },
      });
      onCreated(res.conversation, roomKey);
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      icon="users"
      title={t("Buat Grup Komunikasi", "Create Communication Group")}
      description={t("Bentuk grup chat guru untuk berdiskusi bersama.", "Create a teacher group chat to collaborate together.")}
      onClose={() => !busy && onClose()}
    >
      {!hasSchoolAccess ? (
        <div className="chat-modal-form">
          <div className="notice notice-warn">
            <Icon name="users" size={16} />
            <span>
              {t(
                "Pembuatan grup komunikasi baru khusus pemilik dan anggota Pro Plan Sekolah. Kamu masih bisa mengikuti grup yang mengundangmu atau memakai chat 1-on-1.",
                "Creating new communication groups is exclusive to School Pro Plan owners and members. You can still join invited groups or use 1-on-1 chats.",
              )}
            </span>
          </div>
          <div className="modal-footer" style={{ padding: 0, border: 0 }}>
            <button type="button" className="btn btn-outline" onClick={onClose}>
              {t("Tutup", "Close")}
            </button>
            <button type="button" className="btn btn-primary" onClick={() => navigate("/unlockpro?tier=school")}>
              {t("Lihat Pro Plan Sekolah", "View School Pro Plan")}
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleCreate} className="chat-modal-form">
          <label className="field">
            <span>{t("Nama grup", "Group name")}</span>
            <input
              className="plain-input"
              maxLength={80}
              placeholder={t("Contoh: MGMP Matematika SMAN 1", "Example: Math Teachers Group")}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              disabled={busy}
            />
          </label>

          {candidateSchoolEmails.length > 0 && (
            <div className="field">
              <div className="chat-pin-label-row">
                <span>{t("Pilih dari anggota sekolah", "Pick from school members")}</span>
                <button
                  type="button"
                  className="text-button"
                  onClick={() =>
                    setSelectedSchoolEmails(
                      selectedSchoolEmails.length === candidateSchoolEmails.length
                        ? []
                        : candidateSchoolEmails.map((c) => c.email),
                    )
                  }
                >
                  {selectedSchoolEmails.length === candidateSchoolEmails.length
                    ? t("Kosongkan", "Clear")
                    : t("Pilih semua", "Select all")}
                </button>
              </div>
              <div className="chat-school-checklist">
                {candidateSchoolEmails.map((item) => (
                  <label key={item.email} className="chat-check-item">
                    <input
                      type="checkbox"
                      checked={selectedSchoolEmails.includes(item.email)}
                      onChange={() => toggleSchoolEmail(item.email)}
                      disabled={busy}
                    />
                    <span className="truncate">{item.label}</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          <label className="field">
            <span>{t("Tambah email lain (opsional)", "Add other emails (optional)")}</span>
            <textarea
              className="plain-input"
              rows={2}
              placeholder={t("guru@sekolah.sch.id, pengawas@dinas.go.id", "teacher@school.edu, peer@gmail.com")}
              value={extraEmails}
              onChange={(e) => setExtraEmails(e.target.value)}
              disabled={busy}
            />
          </label>

          {error && (
            <div className="notice notice-danger" role="alert">
              <Icon name="alert" size={16} />
              <span>{error}</span>
            </div>
          )}

          <div className="modal-footer" style={{ padding: 0, border: 0 }}>
            <button type="button" className="btn btn-outline" onClick={onClose} disabled={busy}>
              {t("Batal", "Cancel")}
            </button>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              <Icon name="users" size={15} />
              {busy ? t("Membuat grup...", "Creating group...") : t("Buat Grup", "Create Group")}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}

export function EditAliasModal({
  email,
  currentAlias,
  accountName,
  onClose,
  onSaved,
  notify,
}: {
  email: string;
  currentAlias: string;
  accountName?: string | null;
  onClose: () => void;
  onSaved: (email: string, alias: string | null) => void;
  notify: (msg: string) => void;
}) {
  const { t } = usePreferences();
  const [value, setValue] = useState(currentAlias);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function saveAliasValue(nextAlias: string) {
    setError(null);
    setBusy(true);
    try {
      const res = await api<{ ok: boolean; email: string; alias: string | null }>("/messaging/contacts", {
        method: "PUT",
        body: { email, alias: nextAlias },
      });
      onSaved(res.email, res.alias);
      notify(
        res.alias
          ? t("Nama kontak diperbarui.", "Contact name updated.")
          : t("Nama kontak dikembalikan ke default.", "Contact name reset to default."),
      );
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      icon="edit"
      title={t("Nama Kontak / Alias", "Contact Name / Alias")}
      description={email}
      onClose={() => !busy && onClose()}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void saveAliasValue(value.trim());
        }}
        className="chat-modal-form"
      >
        <label className="field">
          <span>{t("Nama tampilan kontak", "Contact display name")}</span>
          <input
            type="text"
            className="plain-input"
            maxLength={60}
            placeholder={accountName || email}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            disabled={busy}
          />
          <small>
            {t(
              "Hanya terlihat oleh Anda. Kosongkan untuk memakai nama akun atau email bawaan.",
              "Only visible to you. Leave blank to use the default account name or email.",
            )}
          </small>
        </label>

        {error && (
          <div className="notice notice-danger" role="alert">
            <Icon name="alert" size={16} />
            <span>{error}</span>
          </div>
        )}

        <div className="modal-footer" style={{ padding: 0, border: 0 }}>
          {currentAlias && (
            <button
              type="button"
              className="btn btn-outline"
              disabled={busy}
              onClick={() => void saveAliasValue("")}
            >
              {t("Hapus Alias", "Clear Alias")}
            </button>
          )}
          <button type="button" className="btn btn-outline" onClick={onClose} disabled={busy}>
            {t("Batal", "Cancel")}
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            <Icon name="check" size={15} />
            {busy ? t("Menyimpan...", "Saving...") : t("Simpan", "Save")}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function GroupInfoModal({
  conversation,
  myEmail,
  identity,
  roomKey,
  onClose,
  onUpdated,
  onLeft,
  notify,
}: {
  conversation: ChatConversation;
  myEmail: string;
  identity: LoadedIdentity;
  roomKey: CryptoKey | undefined;
  onClose: () => void;
  onUpdated: (conv: ChatConversation, newRoomKey?: { version: number; key: CryptoKey }) => void;
  onLeft: (convId: string) => void;
  notify: (msg: string) => void;
}) {
  const { t } = usePreferences();
  const isGroup = conversation.type === "group";
  const isAdmin = isGroup && conversation.myRole === "admin";
  const [title, setTitle] = useState(conversation.title);
  const [addEmails, setAddEmails] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmRemoveEmail, setConfirmRemoveEmail] = useState<string | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);

  async function handleRename(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await api<{ conversation: ChatConversation | null }>(
        `/messaging/conversations/${encodeURIComponent(conversation.id)}`,
        { method: "PATCH", body: { action: "rename", title: title.trim() } },
      );
      if (res.conversation) onUpdated(res.conversation);
      notify(t("Nama grup diperbarui.", "Group name updated."));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleAddMembers(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const list = addEmails
      .split(/[\s,;]+/)
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    if (!list.length) return;
    setBusy(true);
    try {
      const lookupRes = await api<{ keys: ChatKeyLookupItem[] }>("/messaging/keys/lookup", {
        method: "POST",
        body: { emails: list },
      });
      const wrappedKeys: any[] = [];
      if (roomKey) {
        for (const peer of lookupRes.keys) {
          if (peer.hasKey && peer.publicKeyJwk) {
            const wrap = await wrapRoomKeyForRecipient(
              roomKey,
              peer.publicKeyJwk,
              conversation.id,
              conversation.currentKeyVersion,
            );
            wrappedKeys.push({ email: peer.email, keyVersion: conversation.currentKeyVersion, ...wrap });
          }
        }
      }
      const res = await api<{ conversation: ChatConversation | null }>(
        `/messaging/conversations/${encodeURIComponent(conversation.id)}`,
        { method: "PATCH", body: { action: "add_members", emails: list, wrappedKeys } },
      );
      if (res.conversation) onUpdated(res.conversation);
      setAddEmails("");
      notify(t("Anggota baru ditambahkan.", "New members added."));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleRemoveMember(targetEmail: string) {
    setError(null);
    setBusy(true);
    try {
      const nextVersion = conversation.currentKeyVersion + 1;
      const newKey = await generateRoomKey();
      const remaining = conversation.participants.filter((p) => p.email !== targetEmail);
      const wrappedKeys: any[] = [];
      const selfWrap = await wrapRoomKeyForRecipient(newKey, identity.publicKeyJwk, conversation.id, nextVersion);
      wrappedKeys.push({ email: myEmail.toLowerCase(), keyVersion: nextVersion, ...selfWrap });
      for (const p of remaining) {
        if (p.email === myEmail.toLowerCase()) continue;
        if (p.hasKey && p.publicKeyJwk) {
          const wrap = await wrapRoomKeyForRecipient(newKey, p.publicKeyJwk, conversation.id, nextVersion);
          wrappedKeys.push({ email: p.email, keyVersion: nextVersion, ...wrap });
        }
      }
      const res = await api<{ conversation: ChatConversation | null }>(
        `/messaging/conversations/${encodeURIComponent(conversation.id)}`,
        { method: "PATCH", body: { action: "remove_member", email: targetEmail, wrappedKeys } },
      );
      if (res.conversation) onUpdated(res.conversation, { version: nextVersion, key: newKey });
      setConfirmRemoveEmail(null);
      notify(t(`${targetEmail} dikeluarkan & kunci grup dirotasi.`, `${targetEmail} removed & group key rotated.`));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleLeave() {
    setError(null);
    setBusy(true);
    try {
      await api(`/messaging/conversations/${encodeURIComponent(conversation.id)}`, {
        method: "PATCH",
        body: { action: "leave" },
      });
      onLeft(conversation.id);
      onClose();
      notify(t("Anda telah keluar dari grup.", "You left the group."));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      icon="users"
      title={t("Info Grup", "Group Info")}
      description={t(`${conversation.participants.length} anggota`, `${conversation.participants.length} members`)}
      onClose={() => !busy && onClose()}
    >
      <div className="chat-modal-form">
        {isAdmin && (
          <form onSubmit={handleRename} className="chat-inline-form">
            <input
              className="plain-input"
              maxLength={80}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              disabled={busy}
              aria-label={t("Nama grup", "Group name")}
            />
            <button type="submit" className="btn btn-outline btn-sm" disabled={busy || title.trim().length < 2}>
              {t("Ubah Nama", "Rename")}
            </button>
          </form>
        )}

        <div className="chat-participants-list">
          <strong>{isGroup ? t(`Anggota (${conversation.participants.length})`, `Members (${conversation.participants.length})`) : t("Peserta Percakapan", "Participants")}</strong>
          {conversation.participants.map((p) => {
            const isSelf = p.email === myEmail.toLowerCase();
            const displayName = p.alias || p.name || p.email;
            return (
              <div key={p.email} className="chat-participant-row">
                <Avatar name={displayName} picture={p.picture} size={32} />
                <div className="chat-participant-meta">
                  <div className="chat-participant-top">
                    <strong className="truncate">{displayName}</strong>
                    {p.role === "admin" && <em className="badge badge-done">Admin</em>}
                    {isSelf && <em className="badge badge-published">{t("Anda", "You")}</em>}
                  </div>
                  <span className="truncate">{p.email}</span>
                  {!isSelf && !p.hasKey && (
                    <small className="muted">{t("Belum mengaktifkan Chat", "Chat not enabled yet")}</small>
                  )}
                </div>
                {isAdmin && !isSelf && (
                  confirmRemoveEmail === p.email ? (
                    <div className="chat-confirm-inline">
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        disabled={busy}
                        onClick={() => void handleRemoveMember(p.email)}
                      >
                        {t("Ya", "Yes")}
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        disabled={busy}
                        onClick={() => setConfirmRemoveEmail(null)}
                      >
                        {t("Batal", "Cancel")}
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-danger-outline btn-sm"
                      disabled={busy}
                      onClick={() => {
                        setConfirmLeave(false);
                        setConfirmRemoveEmail(p.email);
                      }}
                    >
                      {t("Keluarkan", "Remove")}
                    </button>
                  )
                )}
              </div>
            );
          })}
        </div>

        {isAdmin && (
          <form onSubmit={handleAddMembers} className="chat-inline-form">
            <input
              className="plain-input"
              aria-label={t("Tambah email anggota grup", "Add group member emails")}
              placeholder={t("Tambah email (pisahkan koma)...", "Add emails (comma-separated)...")}
              value={addEmails}
              onChange={(e) => setAddEmails(e.target.value)}
              disabled={busy}
            />
            <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !addEmails.trim()}>
              {t("Tambah", "Add")}
            </button>
          </form>
        )}

        {error && (
          <div className="notice notice-danger" role="alert">
            <Icon name="alert" size={16} />
            <span>{error}</span>
          </div>
        )}

        <div className="modal-footer" style={{ padding: 0, border: 0 }}>
          {isGroup && (
            confirmLeave ? (
              <div className="chat-confirm-inline">
                <button type="button" className="btn btn-danger btn-sm" disabled={busy} onClick={() => void handleLeave()}>
                  {t("Ya, Keluar", "Confirm Leave")}
                </button>
                <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={() => setConfirmLeave(false)}>
                  {t("Batal", "Cancel")}
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="btn btn-danger-outline"
                disabled={busy}
                onClick={() => {
                  setConfirmRemoveEmail(null);
                  setConfirmLeave(true);
                }}
              >
                {t("Keluar Grup", "Leave Group")}
              </button>
            )
          )}
          <button type="button" className="btn btn-outline" disabled={busy} onClick={onClose}>
            {t("Tutup", "Close")}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function DeleteMessagesModal({
  count,
  hasOthers,
  busy,
  onClose,
  onConfirm,
}: {
  count: number;
  hasOthers: boolean;
  busy: boolean;
  onClose: () => void;
  onConfirm: (mode: "for_me" | "for_everyone") => void;
}) {
  const { t } = usePreferences();
  const canDeleteForEveryone = count > 0 && count <= 3 && !hasOthers;

  const title = canDeleteForEveryone
    ? t(count > 1 ? `Hapus ${count} pesan?` : "Hapus pesan?", count > 1 ? `Delete ${count} messages?` : "Delete message?")
    : t(`Hapus ${count} pesan untuk saya?`, `Delete ${count} messages for me?`);

  const description = canDeleteForEveryone
    ? t(
        "Pilih \"Hapus untuk semua orang\" agar pesan benar-benar dihapus permanen dan tidak dapat dibaca oleh siapa pun.",
        "Choose \"Delete for everyone\" to permanently remove the messages so nobody can read them.",
      )
    : hasOthers
      ? t(
          "Pilihan mencakup pesan dari pengguna lain, sehingga hanya dapat dihapus untuk Anda sendiri.",
          "Your selection includes messages from another user, so it can only be deleted for you.",
        )
      : t(
          "Lebih dari 3 pesan dipilih, sehingga hanya opsi hapus untuk Anda sendiri yang tersedia.",
          "More than 3 messages are selected, so only Delete for me is available.",
        );

  return (
    <Modal icon="trash" danger title={title} description={description} onClose={onClose}>
      <div className="chat-delete-modal-actions">
        <button type="button" className="btn btn-outline" onClick={onClose} disabled={busy}>
          {t("Batal", "Cancel")}
        </button>
        <button
          type="button"
          className={canDeleteForEveryone ? "btn btn-outline" : "btn btn-danger"}
          onClick={() => onConfirm("for_me")}
          disabled={busy}
        >
          {busy ? t("Menghapus...", "Deleting...") : t("Hapus untuk saya", "Delete for me")}
        </button>
        {canDeleteForEveryone && (
          <button
            type="button"
            className="btn btn-danger"
            onClick={() => onConfirm("for_everyone")}
            disabled={busy}
          >
            {busy ? t("Menghapus...", "Deleting...") : t("Hapus untuk semua orang", "Delete for everyone")}
          </button>
        )}
      </div>
    </Modal>
  );
}
