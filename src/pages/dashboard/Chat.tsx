import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Icon } from "../../components/Icon";
import { ChatSkeleton } from "../../components/Skeleton";
import { Avatar, EmptyState } from "../../components/ui";
import {
  api,
  type ChatConversation,
  type ChatKeyBundle,
  type ChatMessageEnvelope,
  type ChatParticipant,
  type ChatSyncResponse,
  type SchoolPlanDashboard,
} from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { ChatMarkdown, hasChatMarkdown, stripChatMarkdown } from "../../lib/chat-markdown";
import {
  decryptChatMessage,
  encryptChatMessage,
  generateRoomKey,
  loadLocalIdentity,
  unwrapRoomKey,
  wipeLocalIdentity,
  wrapRoomKeyForRecipient,
  type DecryptedChatMessage,
  type LoadedIdentity,
} from "../../lib/e2ee";
import { formatDateShort } from "../../lib/format";
import { useTitle } from "../../lib/hooks";
import { usePreferences } from "../../lib/preferences";
import { navigate, useLocation } from "../../lib/router";
import {
  DeleteMessagesModal,
  E2eeSetupView,
  EditAliasModal,
  GroupInfoModal,
  NewChatModal,
  NewGroupModal,
} from "./chat/ChatModals";
import { useShell } from "./shell";

type FilterTab = "all" | "unread" | "group";
type DeliveryStatus = "sent" | "delivered" | "read";

const EDIT_WINDOW_MS = 15 * 60 * 1000;
const SIDEBAR_WIDTH_KEY = "ulanganku_chat_sidebar_width";
const DEFAULT_SIDEBAR_WIDTH = 336;
const MIN_SIDEBAR_WIDTH = 288;
const MAX_SIDEBAR_WIDTH = 420;
const MIN_ROOM_WIDTH = 380;

function getMaxSidebarWidth(layoutWidth?: number): number {
  if (!layoutWidth || layoutWidth <= 0) return MAX_SIDEBAR_WIDTH;
  return Math.max(
    MIN_SIDEBAR_WIDTH,
    Math.min(MAX_SIDEBAR_WIDTH, Math.floor(Math.min(layoutWidth - MIN_ROOM_WIDTH - 5, layoutWidth * 0.45))),
  );
}

function clampSidebarWidth(w: number, maxWidth = MAX_SIDEBAR_WIDTH): number {
  return Math.max(MIN_SIDEBAR_WIDTH, Math.min(maxWidth, Math.round(w)));
}

function readInitialSidebarWidth(): number {
  try {
    const raw = Number(localStorage.getItem(SIDEBAR_WIDTH_KEY));
    if (Number.isFinite(raw) && raw >= MIN_SIDEBAR_WIDTH && raw <= MAX_SIDEBAR_WIDTH) return raw;
  } catch {
    // ignore
  }
  return DEFAULT_SIDEBAR_WIDTH;
}

function WhatsAppTicks({ status, label }: { status: DeliveryStatus; label: string }) {
  if (status === "sent") {
    return (
      <span className="chat-ticks chat-tick-sent" aria-label={label} title={label}>
        <svg viewBox="0 0 16 12" width="14" height="11" fill="none" aria-hidden="true">
          <path
            d="M2.5 6.5L6 10L13.5 2.5"
            stroke="currentColor"
            strokeWidth="1.85"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
    );
  }
  return (
    <span
      className={`chat-ticks ${status === "read" ? "chat-tick-read" : "chat-tick-delivered"}`}
      aria-label={label}
      title={label}
    >
      <svg viewBox="0 0 20 12" width="17" height="11" fill="none" aria-hidden="true">
        <path
          d="M1.5 6.5L4.8 9.8L11.8 2.5"
          stroke="currentColor"
          strokeWidth="1.85"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M9.2 8.2L10.8 9.8L17.8 2.5"
          stroke="currentColor"
          strokeWidth="1.85"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}

function doesIdentityMatchServer(localId: LoadedIdentity, serverKey: ChatKeyBundle): boolean {
  return (
    localId.keyVersion === serverKey.keyVersion &&
    localId.publicKeyJwk?.x === serverKey.publicKeyJwk?.x &&
    localId.publicKeyJwk?.y === serverKey.publicKeyJwk?.y &&
    localId.signingPublicKeyJwk?.x === serverKey.signingPublicKeyJwk?.x &&
    localId.signingPublicKeyJwk?.y === serverKey.signingPublicKeyJwk?.y
  );
}

function formatMsgTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function broadcastUnread(unreadTotal: number) {
  window.dispatchEvent(new CustomEvent("ulanganku:chat-unread", { detail: { unreadTotal } }));
  try {
    if (typeof BroadcastChannel !== "undefined") {
      const ch = new BroadcastChannel("ulanganku:chat-sync");
      ch.postMessage({ type: "sync", unreadTotal, at: Date.now() });
      ch.close();
    }
  } catch {
    // ignore
  }
}

export default function Chat({ conversationId }: { conversationId?: string }) {
  const { t } = usePreferences();
  useTitle(`${t("Chat", "Chat")} - Ulanganku`, true);
  const { user } = useAuth();
  const { menuOpen, notify, openMenu } = useShell();
  const { params } = useLocation();

  const myEmail = (user?.email ?? "").trim().toLowerCase();
  const userId = user?.id ?? "";

  const [bootLoading, setBootLoading] = useState(true);
  const [identity, setIdentity] = useState<LoadedIdentity | null>(null);
  const [serverKey, setServerKey] = useState<ChatKeyBundle | null>(null);
  const [schoolPlan, setSchoolPlan] = useState<SchoolPlanDashboard | null>(null);

  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(conversationId ?? null);
  const [messagesByConv, setMessagesByConv] = useState<Record<string, ChatMessageEnvelope[]>>({});
  const [hasMoreByConv, setHasMoreByConv] = useState<Record<string, boolean>>({});
  const [decryptedMap, setDecryptedMap] = useState<Record<string, DecryptedChatMessage | { error: true }>>({});
  const [loadingMsgs, setLoadingMsgs] = useState(false);

  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<FilterTab>("all");
  const [draftText, setDraftText] = useState("");
  const [sending, setSending] = useState(false);
  const [replyTo, setReplyTo] = useState<ChatMessageEnvelope | null>(null);
  const [editingMsg, setEditingMsg] = useState<{ msg: ChatMessageEnvelope; originalText: string } | null>(null);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [deleteTargetIds, setDeleteTargetIds] = useState<string[] | null>(null);
  const [deletingMsgs, setDeletingMsgs] = useState(false);
  const [roomKeysVersion, setRoomKeysVersion] = useState(0);
  const [initialSyncDone, setInitialSyncDone] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState<number>(readInitialSidebarWidth);
  const [maxSidebarWidth, setMaxSidebarWidth] = useState<number>(MAX_SIDEBAR_WIDTH);
  const [resizingSidebar, setResizingSidebar] = useState(false);
  const [activeTouchMsgId, setActiveTouchMsgId] = useState<string | null>(null);

  const [newChatOpen, setNewChatOpen] = useState(false);
  const [newChatPrefill, setNewChatPrefill] = useState("");
  const [newGroupOpen, setNewGroupOpen] = useState(false);
  const [newGroupSchoolPreset, setNewGroupSchoolPreset] = useState(false);
  const [infoModalOpen, setInfoModalOpen] = useState(false);
  const [aliasModalTarget, setAliasModalTarget] = useState<{
    email: string;
    currentAlias: string;
    accountName?: string | null;
  } | null>(null);

  const roomKeysRef = useRef<Map<string, CryptoKey>>(new Map());
  const latestSeqRef = useRef<number>(0);
  const lastSyncServerNowRef = useRef<string>("");
  const lastScrolledTailRef = useRef<string>("");
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const handledQueryRef = useRef<string>("");
  const keyDistributingRef = useRef<Set<string>>(new Set());
  const keyRecoveringRef = useRef<Set<string>>(new Set());
  const typingThrottleRef = useRef<number>(0);
  const typingStopTimerRef = useRef<number | undefined>(undefined);
  const touchSwipeStartRef = useRef<{ x: number; y: number; t: number } | null>(null);
  const layoutRef = useRef<HTMLDivElement>(null);
  const resizeCleanupRef = useRef<(() => void) | null>(null);

  // Handle ?dm=... or ?newGroup=school shortcuts once conversations are ready.
  useEffect(() => {
    if (conversationId) setActiveConvId(conversationId);
  }, [conversationId]);

  // Boot: load local E2EE key, server key bundle, and school plan status.
  // Handle ?dm=... or ?newGroup=school shortcuts once conversations are ready.
  useEffect(() => {
    if (!userId) return;
    let active = true;
    setBootLoading(true);
    Promise.all([
      loadLocalIdentity(userId),
      api<{ key: ChatKeyBundle | null }>("/messaging/keys/me").catch(() => ({ key: null })),
      api<SchoolPlanDashboard>("/school/plan").catch(() => null),
    ])
      .then(([localId, keyRes, schoolRes]) => {
        if (!active) return;
        setServerKey(keyRes.key);
        setSchoolPlan(schoolRes);
        if (localId && keyRes.key && doesIdentityMatchServer(localId, keyRes.key)) {
          setIdentity(localId);
        } else {
          if (localId) void wipeLocalIdentity(userId);
          setIdentity(null);
        }
      })
      .finally(() => {
        if (active) setBootLoading(false);
      });
    return () => {
      active = false;
    };
  }, [userId]);

  const ensureRoomKeysForConversations = useCallback(
    async (convs: ChatConversation[], activeIdentity: LoadedIdentity) => {
      let added = 0;
      for (const conv of convs) {
        for (const wk of conv.myKeys) {
          const cacheKey = `${conv.id}:${wk.keyVersion}`;
          if (roomKeysRef.current.has(cacheKey)) continue;
          try {
            const key = await unwrapRoomKey(activeIdentity.ecdhPrivateKey, wk, conv.id, wk.keyVersion);
            roomKeysRef.current.set(cacheKey, key);
            added += 1;
          } catch {
            // Kunci kemungkinan milik generasi keypair lama sebelum reset.
          }
        }
      }
      if (added > 0) {
        setRoomKeysVersion((v) => v + 1);
      }
    },
    [],
  );

  const distributePendingKeys = useCallback(
    async (convs: ChatConversation[]) => {
      for (const conv of convs) {
        if (!conv.pendingKeyEmails.length) continue;
        const cacheKey = `${conv.id}:${conv.currentKeyVersion}`;
        const roomKey = roomKeysRef.current.get(cacheKey);
        if (!roomKey) continue;
        const lockKey = `${cacheKey}:${conv.pendingKeyEmails.join(",")}`;
        if (keyDistributingRef.current.has(lockKey)) continue;
        keyDistributingRef.current.add(lockKey);

        try {
          const wrappedKeys: any[] = [];
          for (const targetEmail of conv.pendingKeyEmails) {
            const participant = conv.participants.find((p) => p.email === targetEmail);
            if (participant?.hasKey && participant.publicKeyJwk) {
              const wrap = await wrapRoomKeyForRecipient(
                roomKey,
                participant.publicKeyJwk,
                conv.id,
                conv.currentKeyVersion,
              );
              wrappedKeys.push({
                email: targetEmail,
                keyVersion: conv.currentKeyVersion,
                ...wrap,
              });
            }
          }
          if (wrappedKeys.length > 0) {
            await api(`/messaging/conversations/${encodeURIComponent(conv.id)}/keys`, {
              method: "POST",
              body: { wrappedKeys },
            });
          }
        } catch {
          // Coba lagi di siklus sinkronisasi berikutnya.
        } finally {
          keyDistributingRef.current.delete(lockKey);
        }
      }
    },
    [],
  );

  const decryptEnvelopes = useCallback(
    async (envelopes: ChatMessageEnvelope[], convList: ChatConversation[], markMissingAsError = false) => {
      if (!envelopes.length) return;
      const convById = new Map(convList.map((c) => [c.id, c]));
      const updates: Record<string, DecryptedChatMessage | { error: true }> = {};

      for (const msg of envelopes) {
        if (msg.deletedAt) continue;
        const cacheKey = `${msg.conversationId}:${msg.keyVersion}`;
        const roomKey = roomKeysRef.current.get(cacheKey);
        if (!roomKey) {
          if (markMissingAsError) {
            updates[msg.id] = { error: true };
          }
          continue;
        }
        const conv = convById.get(msg.conversationId);
        const sender = conv?.participants.find((p) => p.email === msg.senderEmail.toLowerCase());
        try {
          const plain = await decryptChatMessage(roomKey, sender?.signingPublicKeyJwk ?? null, msg);
          updates[msg.id] = plain;
        } catch {
          updates[msg.id] = { error: true };
        }
      }

      if (Object.keys(updates).length > 0) {
        setDecryptedMap((prev) => ({ ...prev, ...updates }));
      }
    },
    [],
  );

  const recoverRoomKeyForConversation = useCallback(
    async (conv: ChatConversation, activeIdentity: LoadedIdentity) => {
      const targetKeyVersion =
        conv.hasAnyCurrentRoomKey === false && !conv.lastMessage
          ? conv.currentKeyVersion
          : conv.currentKeyVersion + 1;
      const newRoomKey = await generateRoomKey();
      const selfWrap = await wrapRoomKeyForRecipient(
        newRoomKey,
        activeIdentity.publicKeyJwk,
        conv.id,
        targetKeyVersion,
      );
      const wrappedKeys: any[] = [{ email: myEmail, keyVersion: targetKeyVersion, ...selfWrap }];
      for (const participant of conv.participants) {
        const emailLower = participant.email.toLowerCase();
        if (emailLower === myEmail) continue;
        if (participant.hasKey && participant.publicKeyJwk) {
          const wrap = await wrapRoomKeyForRecipient(
            newRoomKey,
            participant.publicKeyJwk,
            conv.id,
            targetKeyVersion,
          );
          wrappedKeys.push({ email: emailLower, keyVersion: targetKeyVersion, ...wrap });
        }
      }

      const res = await api<{ conversation: ChatConversation }>(
        `/messaging/conversations/${encodeURIComponent(conv.id)}/keys/recover`,
        {
          method: "POST",
          body: {
            expectedCurrentKeyVersion: conv.currentKeyVersion,
            targetKeyVersion,
            wrappedKeys,
          },
        },
      );
      const updatedConv = res.conversation;
      roomKeysRef.current.set(`${updatedConv.id}:${updatedConv.currentKeyVersion}`, newRoomKey);
      setRoomKeysVersion((v) => v + 1);
      setConversations((prev) => prev.map((c) => (c.id === updatedConv.id ? updatedConv : c)));
      return { conversation: updatedConv, roomKey: newRoomKey };
    },
    [myEmail],
  );

  const runSync = useCallback(
    async (activeIdentity: LoadedIdentity, isInitial = false) => {
      const since = isInitial ? 0 : latestSeqRef.current;
      const updatedParam =
        !isInitial && lastSyncServerNowRef.current
          ? `&sinceUpdatedAt=${encodeURIComponent(lastSyncServerNowRef.current)}`
          : "";
      const res = await api<ChatSyncResponse>(`/messaging/sync?sinceSeq=${since}${updatedParam}`);
      const prevSeq = latestSeqRef.current;
      if (res.latestSeq > latestSeqRef.current) {
        latestSeqRef.current = res.latestSeq;
      }
      if (res.serverNow) {
        lastSyncServerNowRef.current = res.serverNow;
      }
      broadcastUnread(res.unreadTotal);

      const convList = res.conversations ?? [];
      await ensureRoomKeysForConversations(convList, activeIdentity);
      if (isInitial) setInitialSyncDone(true);
      setConversations(convList);
      void distributePendingKeys(convList);

      for (const conv of convList) {
        const cacheKey = `${conv.id}:${conv.currentKeyVersion}`;
        if (!roomKeysRef.current.has(cacheKey) && conv.hasAnyCurrentRoomKey === false) {
          if (!keyRecoveringRef.current.has(cacheKey)) {
            keyRecoveringRef.current.add(cacheKey);
            void recoverRoomKeyForConversation(conv, activeIdentity)
              .catch(() => {})
              .finally(() => {
                keyRecoveringRef.current.delete(cacheKey);
              });
          }
        }
      }

      if (res.deletedMessageIds && res.deletedMessageIds.length > 0) {
        const deletedSet = new Set(res.deletedMessageIds);
        setMessagesByConv((prev) => {
          let changed = false;
          const next: Record<string, ChatMessageEnvelope[]> = {};
          for (const [cid, list] of Object.entries(prev)) {
            const filtered = list.filter((m) => !deletedSet.has(m.id));
            if (filtered.length !== list.length) changed = true;
            next[cid] = filtered;
          }
          return changed ? next : prev;
        });
        setSelectedIds((prev) => prev.filter((id) => !deletedSet.has(id)));
      }

      const lastMsgs = convList.map((c) => c.lastMessage).filter(Boolean) as ChatMessageEnvelope[];
      const incoming = res.newMessages ?? [];
      await decryptEnvelopes([...lastMsgs, ...incoming], convList, true);

      if (incoming.length > 0) {
        setMessagesByConv((prev) => {
          const next = { ...prev };
          for (const msg of incoming) {
            const existing = next[msg.conversationId];
            if (!existing) continue;
            if (!existing.some((m) => m.id === msg.id)) {
              next[msg.conversationId] = [...existing, msg];
            } else {
              next[msg.conversationId] = existing.map((m) => (m.id === msg.id ? msg : m));
            }
          }
          return next;
        });

        const activeNew = incoming.filter((m) => m.conversationId === activeConvId && m.seq > prevSeq);
        if (activeNew.length > 0 && activeConvId) {
          const maxSeq = Math.max(...activeNew.map((m) => m.seq));
          void api(`/messaging/conversations/${encodeURIComponent(activeConvId)}/read`, {
            method: "POST",
            body: { lastReadSeq: maxSeq },
          }).catch(() => {});
        }
      }
    },
    [
      activeConvId,
      decryptEnvelopes,
      distributePendingKeys,
      ensureRoomKeysForConversations,
      recoverRoomKeyForConversation,
    ],
  );

  // Adaptive sync loop while identity is unlocked.
  // Handle ?dm=... or ?newGroup=school shortcuts once conversations are ready.
  useEffect(() => {
    if (!identity) return;
    let active = true;
    let timer: number | undefined;

    const tick = async (initial = false) => {
      if (!active) return;
      if (initial || document.visibilityState === "visible") {
        try {
          await runSync(identity, initial);
        } catch {
          // Abaikan kegagalan polling sesaat.
        }
      }
      if (active) {
        timer = window.setTimeout(() => void tick(false), 1500);
      }
    };

    void tick(true);
    const onVisibility = () => {
      if (document.visibilityState === "visible") void runSync(identity, false).catch(() => {});
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      active = false;
      if (timer) window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [identity, runSync]);

  useEffect(() => {
    const syncBounds = () => {
      const nextMax = getMaxSidebarWidth(layoutRef.current?.clientWidth);
      setMaxSidebarWidth(nextMax);
      setSidebarWidth((prev) => clampSidebarWidth(prev, nextMax));
    };
    syncBounds();
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined" && layoutRef.current) {
      observer = new ResizeObserver(syncBounds);
      observer.observe(layoutRef.current);
    }
    window.addEventListener("resize", syncBounds);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", syncBounds);
      resizeCleanupRef.current?.();
      resizeCleanupRef.current = null;
    };
  }, []);
  // Handle ?dm=... or ?newGroup=school shortcuts once conversations are ready.
  useEffect(() => {
    if (!identity || bootLoading) return;
    const dmTarget = (params.get("dm") ?? "").trim().toLowerCase();
    const newGroup = (params.get("newGroup") ?? "").trim().toLowerCase();
    const signature = `${dmTarget}|${newGroup}`;
    if (!dmTarget && !newGroup) return;
    if (handledQueryRef.current === signature) return;
    handledQueryRef.current = signature;

    if (dmTarget && dmTarget !== myEmail) {
      const existing = conversations.find(
        (c) => c.type === "direct" && c.participants.some((p) => p.email === dmTarget),
      );
      if (existing) {
        setActiveConvId(existing.id);
      } else {
        setNewChatPrefill(dmTarget);
        setNewChatOpen(true);
      }
    } else if (newGroup === "school") {
      setNewGroupSchoolPreset(true);
      setNewGroupOpen(true);
    }
  }, [identity, bootLoading, params, conversations, myEmail]);

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeConvId) ?? null,
    [conversations, activeConvId],
  );

  // Load messages when active conversation changes.
  // Handle ?dm=... or ?newGroup=school shortcuts once conversations are ready.
  useEffect(() => {
    if (!identity || !activeConvId) return;
    let active = true;
    setReplyTo(null);
    setEditingMsg(null);
    setSelectionMode(false);
    setSelectedIds([]);
    setDeleteTargetIds(null);
    setActiveTouchMsgId(null);
    const alreadyLoaded = Boolean(messagesByConv[activeConvId]);
    if (!alreadyLoaded) setLoadingMsgs(true);

    api<{ messages: ChatMessageEnvelope[]; hasMore: boolean }>(
      `/messaging/conversations/${encodeURIComponent(activeConvId)}/messages?limit=50`,
    )
      .then(async (res) => {
        if (!active) return;
        await decryptEnvelopes(res.messages, conversations, initialSyncDone);
        setMessagesByConv((prev) => ({ ...prev, [activeConvId]: res.messages }));
        setHasMoreByConv((prev) => ({ ...prev, [activeConvId]: res.hasMore }));

        const maxSeq = res.messages.length ? res.messages[res.messages.length - 1].seq : 0;
        if (maxSeq > 0) {
          void api(`/messaging/conversations/${encodeURIComponent(activeConvId)}/read`, {
            method: "POST",
            body: { lastReadSeq: maxSeq },
          })
            .then(() => {
              setConversations((prev) => {
                const next = prev.map((c) => (c.id === activeConvId ? { ...c, unreadCount: 0 } : c));
                const total = next.reduce((acc, c) => acc + c.unreadCount, 0);
                broadcastUnread(total);
                return next;
              });
            })
            .catch(() => {});
        }
      })
      .catch((err) => {
        if (active) notify((err as Error).message);
      })
      .finally(() => {
        if (active) setLoadingMsgs(false);
      });

    return () => {
      active = false;
    };
  }, [activeConvId, identity]); // eslint-disable-line react-hooks/exhaustive-deps

  const activeMessages = useMemo(
    () => (activeConvId ? messagesByConv[activeConvId] ?? [] : []),
    [activeConvId, messagesByConv],
  );

  // Re-decrypt messages automatically once room keys finish unwrapping on page refresh.
  // Handle ?dm=... or ?newGroup=school shortcuts once conversations are ready.
  useEffect(() => {
    if (!activeConvId || activeMessages.length === 0) return;
    const pending = activeMessages.filter((m) => {
      if (m.deletedAt) return false;
      const cur = decryptedMap[m.id];
      const hasRoomKey = roomKeysRef.current.has(`${m.conversationId}:${m.keyVersion}`);
      if (!cur) return hasRoomKey || initialSyncDone;
      if ("error" in cur) return hasRoomKey;
      return false;
    });
    if (pending.length === 0) return;
    void decryptEnvelopes(pending, conversations, initialSyncDone);
  }, [activeConvId, activeMessages, roomKeysVersion, conversations, initialSyncDone, decryptedMap, decryptEnvelopes]);

  // Handle ?dm=... or ?newGroup=school shortcuts once conversations are ready.
  useEffect(() => {
    if (!activeConvId) return;
    const tailSeq = activeMessages.length ? activeMessages[activeMessages.length - 1].seq : 0;
    const marker = `${activeConvId}:${tailSeq}`;
    if (lastScrolledTailRef.current === marker) return;
    const switchedConv = !lastScrolledTailRef.current.startsWith(`${activeConvId}:`);
    lastScrolledTailRef.current = marker;
    const reduced = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    messagesEndRef.current?.scrollIntoView({ behavior: switchedConv || reduced ? "auto" : "smooth" });
  }, [activeConvId, activeMessages]);

  // Handle ?dm=... or ?newGroup=school shortcuts once conversations are ready.
  useEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(130, Math.max(42, el.scrollHeight))}px`;
  }, [draftText, activeConvId]);

  function getParticipantDisplayName(p: ChatParticipant | undefined, fallbackEmail: string): string {
    return p?.alias || p?.name || fallbackEmail;
  }

  function getDeliveryStatus(conv: ChatConversation, msg: ChatMessageEnvelope): DeliveryStatus {
    const others = conv.participants.filter((p) => p.email.toLowerCase() !== myEmail);
    if (others.length === 0) return "sent";
    if (others.every((p) => (p.lastReadSeq ?? 0) >= msg.seq)) return "read";
    if (others.every((p) => Boolean(p.isOnline) || Math.max(p.lastDeliveredSeq ?? 0, p.lastReadSeq ?? 0) >= msg.seq)) {
      return "delivered";
    }
    return "sent";
  }

  function deliveryLabel(status: DeliveryStatus): string {
    if (status === "read") return t("Dibaca", "Read");
    if (status === "delivered") return t("Terkirim ke penerima (online)", "Delivered (online)");
    return t("Terkirim ke server (offline)", "Sent (recipient offline)");
  }

  function getTypingText(conv: ChatConversation): string | null {
    const typingPeers = conv.participants.filter((p) => p.email.toLowerCase() !== myEmail && p.isTyping);
    if (typingPeers.length === 0) return null;
    if (conv.type === "group") {
      const names = typingPeers.map((p) => getParticipantDisplayName(p, p.email.split("@")[0]));
      return names.length === 1
        ? t(`${names[0]} sedang mengetik...`, `${names[0]} is typing...`)
        : t(`${names.length} orang sedang mengetik...`, `${names.length} people typing...`);
    }
    return t("Sedang mengetik...", "Typing...");
  }

  const sendTyping = useCallback((convId: string, typing: boolean) => {
    void api(`/messaging/conversations/${encodeURIComponent(convId)}/typing`, {
      method: "POST",
      body: { typing },
    }).catch(() => {});
  }, []);

  // Handle ?dm=... or ?newGroup=school shortcuts once conversations are ready.
  useEffect(() => {
    return () => {
      if (typingStopTimerRef.current) window.clearTimeout(typingStopTimerRef.current);
      if (activeConvId && typingThrottleRef.current > 0) {
        sendTyping(activeConvId, false);
      }
    };
  }, [activeConvId, sendTyping]);

  function notifyTypingActivity(nextValue: string) {
    if (!activeConvId) return;
    if (typingStopTimerRef.current) window.clearTimeout(typingStopTimerRef.current);
    if (!nextValue.trim()) {
      if (typingThrottleRef.current > 0) {
        typingThrottleRef.current = 0;
        sendTyping(activeConvId, false);
      }
      return;
    }
    const now = Date.now();
    if (now - typingThrottleRef.current >= 2500) {
      typingThrottleRef.current = now;
      sendTyping(activeConvId, true);
    }
    typingStopTimerRef.current = window.setTimeout(() => {
      typingThrottleRef.current = 0;
      sendTyping(activeConvId, false);
    }, 3000);
  }

  function applyMarkdownShortcut(marker: string) {
    const el = composerRef.current;
    if (!el) return;
    const start = el.selectionStart ?? draftText.length;
    const end = el.selectionEnd ?? draftText.length;
    const selected = draftText.slice(start, end);
    const next = `${draftText.slice(0, start)}${marker}${selected}${marker}${draftText.slice(end)}`;
    setDraftText(next);
    notifyTypingActivity(next);
    window.setTimeout(() => {
      el.focus();
      const cursorPos = selected ? end + marker.length * 2 : start + marker.length;
      el.setSelectionRange(cursorPos, cursorPos);
    }, 0);
  }

  function persistSidebarWidth(width: number) {
    try {
      localStorage.setItem(SIDEBAR_WIDTH_KEY, String(width));
    } catch {
      // ignore
    }
  }

  function handleSidebarResizeStart(e: React.PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return;
    e.preventDefault();
    resizeCleanupRef.current?.();
    const handleEl = e.currentTarget;
    const pointerId = e.pointerId;
    try {
      handleEl.setPointerCapture?.(pointerId);
    } catch {
      // ignore
    }

    const startX = e.clientX;
    const startWidth = sidebarWidth;
    let latestWidth = startWidth;
    setResizingSidebar(true);

    const onMove = (ev: PointerEvent) => {
      const liveMax = getMaxSidebarWidth(layoutRef.current?.clientWidth);
      latestWidth = clampSidebarWidth(startWidth + (ev.clientX - startX), liveMax);
      setSidebarWidth(latestWidth);
    };
    const cleanup = (persist: boolean) => {
      setResizingSidebar(false);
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
      if (persist) persistSidebarWidth(latestWidth);
    };
    const onUp = () => cleanup(true);
    const onCancel = () => cleanup(false);

    resizeCleanupRef.current = () => cleanup(false);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("blur", onCancel);
  }

  function getConversationLabel(conv: ChatConversation): { name: string; subtitle: string; picture: string | null } {
    if (conv.type === "group") {
      return {
        name: conv.title || t("Grup Tanpa Nama", "Untitled Group"),
        subtitle: t(`${conv.participants.length} anggota`, `${conv.participants.length} members`),
        picture: null,
      };
    }
    const peer = conv.participants.find((p) => p.email.toLowerCase() !== myEmail) ?? conv.participants[0];
    const name = peer?.alias || peer?.name || peer?.email || t("Percakapan", "Conversation");
    const subtitle = peer?.email && peer.email !== name ? peer.email : "";
    return {
      name,
      subtitle,
      picture: peer?.picture ?? null,
    };
  }

  function renderPreviewText(conv: ChatConversation): string {
    const last = conv.lastMessage;
    if (!last) return t("Belum ada pesan", "No messages yet");
    if (last.deletedAt) return t("Pesan telah dihapus", "Message deleted");
    const dec = decryptedMap[last.id];
    if (!dec) return t("Memuat pesan...", "Loading message...");
    if ("error" in dec) return t("Pesan tidak tersedia", "Message unavailable");
    const senderInfo = conv.participants.find((p) => p.email.toLowerCase() === last.senderEmail.toLowerCase());
    const prefix =
      last.senderEmail.toLowerCase() === myEmail
        ? ""
        : conv.type === "group"
          ? `${getParticipantDisplayName(senderInfo, last.senderEmail.split("@")[0])}: `
          : "";
    return `${prefix}${stripChatMarkdown(dec.text)}`;
  }

  const filteredConversations = useMemo(() => {
    const q = search.trim().toLowerCase();
    return conversations.filter((c) => {
      if (filter === "unread" && c.unreadCount === 0) return false;
      if (filter === "group" && c.type !== "group") return false;
      if (!q) return true;
      const label = getConversationLabel(c);
      return (
        label.name.toLowerCase().includes(q) ||
        label.subtitle.toLowerCase().includes(q) ||
        c.participants.some(
          (p) =>
            p.email.toLowerCase().includes(q) ||
            (p.alias ?? "").toLowerCase().includes(q) ||
            (p.name ?? "").toLowerCase().includes(q),
        )
      );
    });
  }, [conversations, filter, search, myEmail]); // eslint-disable-line react-hooks/exhaustive-deps

  function canEditMessage(msg: ChatMessageEnvelope, dec: DecryptedChatMessage | { error: true } | undefined): boolean {
    if (msg.senderEmail.toLowerCase() !== myEmail || msg.deletedAt) return false;
    if (!dec || "error" in dec) return false;
    const createdMs = new Date(msg.createdAt).getTime();
    return Number.isFinite(createdMs) && Date.now() - createdMs <= EDIT_WINDOW_MS;
  }

  function startEditMessage(msg: ChatMessageEnvelope, text: string) {
    setReplyTo(null);
    setEditingMsg({ msg, originalText: text });
    setDraftText(text);
    window.setTimeout(() => composerRef.current?.focus(), 0);
  }

  function cancelEditing() {
    setEditingMsg(null);
    setDraftText("");
  }

  function toggleMessageSelection(msgId: string) {
    setSelectedIds((prev) => (prev.includes(msgId) ? prev.filter((id) => id !== msgId) : [...prev, msgId]));
  }

  async function handleSend(e?: React.FormEvent) {
    e?.preventDefault();
    if (!identity || !activeConversation || sending) return;
    const text = draftText.trim();
    if (!text) return;

    if (activeConvId) {
      if (typingStopTimerRef.current) window.clearTimeout(typingStopTimerRef.current);
      if (typingThrottleRef.current > 0) {
        typingThrottleRef.current = 0;
        sendTyping(activeConvId, false);
      }
    }

    if (editingMsg) {
      if (text === editingMsg.originalText.trim()) {
        cancelEditing();
        return;
      }
      setSending(true);
      try {
        let roomKey = roomKeysRef.current.get(`${activeConversation.id}:${editingMsg.msg.keyVersion}`);
        if (!roomKey) {
          await ensureRoomKeysForConversations([activeConversation], identity);
          roomKey = roomKeysRef.current.get(`${activeConversation.id}:${editingMsg.msg.keyVersion}`);
        }
        if (!roomKey) {
          notify(t("Kunci pesan tidak tersedia untuk mengedit.", "Message key is unavailable for editing."));
          return;
        }
        const envelope = await encryptChatMessage(
          roomKey,
          identity.ecdsaPrivateKey,
          activeConversation.id,
          editingMsg.msg.keyVersion,
          myEmail,
          { text, replyToId: editingMsg.msg.replyToId ?? null },
        );
        const res = await api<{ message: ChatMessageEnvelope }>(
          `/messaging/conversations/${encodeURIComponent(activeConversation.id)}/messages/${encodeURIComponent(editingMsg.msg.id)}`,
          {
            method: "PATCH",
            body: {
              keyVersion: editingMsg.msg.keyVersion,
              ...envelope,
            },
          },
        );
        const updated = res.message;
        setDecryptedMap((prev) => ({
          ...prev,
          [updated.id]: {
            text,
            replyToId: updated.replyToId ?? null,
            verified: true,
            signatureStatus: "verified",
          },
        }));
        setMessagesByConv((prev) => ({
          ...prev,
          [activeConversation.id]: (prev[activeConversation.id] ?? []).map((m) => (m.id === updated.id ? updated : m)),
        }));
        setConversations((prev) =>
          prev.map((c) =>
            c.id === activeConversation.id && c.lastMessage?.id === updated.id ? { ...c, lastMessage: updated } : c,
          ),
        );
        setEditingMsg(null);
        setDraftText("");
        notify(t("Pesan diperbarui.", "Message edited."));
        void runSync(identity, false).catch(() => {});
      } catch (err) {
        notify((err as Error).message);
      } finally {
        setSending(false);
      }
      return;
    }

    setSending(true);
    try {
      let targetConv = activeConversation;
      let roomKey = roomKeysRef.current.get(`${targetConv.id}:${targetConv.currentKeyVersion}`);

      if (!roomKey) {
        await ensureRoomKeysForConversations([targetConv], identity);
        roomKey = roomKeysRef.current.get(`${targetConv.id}:${targetConv.currentKeyVersion}`);
      }

      if (!roomKey) {
        const recovered = await recoverRoomKeyForConversation(targetConv, identity);
        targetConv = recovered.conversation;
        roomKey = recovered.roomKey;
      }

      const envelope = await encryptChatMessage(
        roomKey,
        identity.ecdsaPrivateKey,
        targetConv.id,
        targetConv.currentKeyVersion,
        myEmail,
        { text, replyToId: replyTo?.id ?? null },
      );
      const res = await api<{ message: ChatMessageEnvelope }>(
        `/messaging/conversations/${encodeURIComponent(targetConv.id)}/messages`,
        {
          method: "POST",
          body: {
            keyVersion: targetConv.currentKeyVersion,
            ...envelope,
            replyToId: replyTo?.id ?? null,
          },
        },
      );
      const created = res.message;
      setDecryptedMap((prev) => ({
        ...prev,
        [created.id]: { text, replyToId: replyTo?.id ?? null, verified: true, signatureStatus: "verified" },
      }));
      setMessagesByConv((prev) => ({
        ...prev,
        [targetConv.id]: [...(prev[targetConv.id] ?? []), created],
      }));
      setConversations((prev) =>
        prev.map((c) =>
          c.id === targetConv.id ? { ...c, lastMessage: created, lastMessageAt: created.createdAt } : c,
        ),
      );
      if (created.seq > latestSeqRef.current) latestSeqRef.current = created.seq;
      setDraftText("");
      setReplyTo(null);
      void runSync(identity, false).catch(() => {});
    } catch (err) {
      notify((err as Error).message);
    } finally {
      setSending(false);
    }
  }

  async function handleConfirmDelete(mode: "for_me" | "for_everyone") {
    if (!activeConversation || !deleteTargetIds || deleteTargetIds.length === 0 || deletingMsgs) return;
    setDeletingMsgs(true);
    try {
      const res = await api<{ ok: boolean; mode: string; deletedIds: string[] }>(
        `/messaging/conversations/${encodeURIComponent(activeConversation.id)}/messages/delete`,
        {
          method: "POST",
          body: { mode, messageIds: deleteTargetIds },
        },
      );
      const removed = new Set(res.deletedIds.length ? res.deletedIds : deleteTargetIds);
      setMessagesByConv((prev) => ({
        ...prev,
        [activeConversation.id]: (prev[activeConversation.id] ?? []).filter((m) => !removed.has(m.id)),
      }));
      if (replyTo && removed.has(replyTo.id)) setReplyTo(null);
      if (editingMsg && removed.has(editingMsg.msg.id)) cancelEditing();
      setDeleteTargetIds(null);
      setSelectionMode(false);
      setSelectedIds([]);
      notify(
        mode === "for_everyone"
          ? t("Pesan dihapus untuk semua orang.", "Messages deleted for everyone.")
          : t("Pesan dihapus untuk Anda.", "Messages deleted for you."),
      );
      if (identity) void runSync(identity, false).catch(() => {});
    } catch (err) {
      notify((err as Error).message);
    } finally {
      setDeletingMsgs(false);
    }
  }

  async function handleLoadOlder() {
    if (!activeConversation || !activeMessages.length) return;
    const oldestSeq = activeMessages[0].seq;
    try {
      const res = await api<{ messages: ChatMessageEnvelope[]; hasMore: boolean }>(
        `/messaging/conversations/${encodeURIComponent(activeConversation.id)}/messages?beforeSeq=${oldestSeq}&limit=50`,
      );
      await decryptEnvelopes(res.messages, conversations, initialSyncDone);
      setMessagesByConv((prev) => ({
        ...prev,
        [activeConversation.id]: [...res.messages, ...(prev[activeConversation.id] ?? [])],
      }));
      setHasMoreByConv((prev) => ({ ...prev, [activeConversation.id]: res.hasMore }));
    } catch (err) {
      notify((err as Error).message);
    }
  }

  if (bootLoading) {
    return <ChatSkeleton label={t("Memuat percakapan...", "Loading conversations...")} />;
  }

  if (!identity) {
    return (
      <div className="page-content">
        <button
          type="button"
          className="mobile-menu chat-gate-menu-btn"
          aria-label={t("Buka menu navigasi", "Open navigation menu")}
          aria-expanded={menuOpen}
          aria-controls="dashboard-sidebar"
          onClick={openMenu}
        >
          <Icon name="menu" size={20} />
          <span>{t("Menu", "Menu")}</span>
        </button>
        <E2eeSetupView
          userId={userId}
          userEmail={myEmail}
          serverKey={serverKey}
          notify={notify}
          onReady={(loaded, savedServerKey) => {
            setIdentity(loaded);
            setServerKey(
              savedServerKey ?? {
                publicKeyJwk: loaded.publicKeyJwk,
                signingPublicKeyJwk: loaded.signingPublicKeyJwk,
                encryptedPrivateBundle: "",
                kdfSalt: "",
                kdfIv: "",
                kdfIterations: 310_000,
                keyVersion: loaded.keyVersion,
                updatedAt: new Date().toISOString(),
              },
            );
          }}
        />
      </div>
    );
  }

  const activeLabel = activeConversation ? getConversationLabel(activeConversation) : null;
  const activeDirectPeer =
    activeConversation && activeConversation.type === "direct"
      ? (activeConversation.participants.find((p) => p.email.toLowerCase() !== myEmail) ??
          activeConversation.participants[0] ??
          null)
      : null;
  const activePeersWithoutKeys = activeConversation
    ? activeConversation.participants.filter((p) => p.email !== myEmail && !p.hasKey)
    : [];
  const activeTypingText = activeConversation ? getTypingText(activeConversation) : null;

  const effectiveSidebarWidth = clampSidebarWidth(sidebarWidth, maxSidebarWidth);

  return (
    <div className="chat-shell-wrap">
      <div
        ref={layoutRef}
        className={`chat-layout ${activeConvId ? "chat-layout-detail" : ""} ${resizingSidebar ? "chat-layout-resizing" : ""}`}
        style={{ "--chat-sidebar-width": `${effectiveSidebarWidth}px` } as CSSProperties}
      >
        {/* Panel Kiri: Daftar Chat & Aksi */}
        <aside className="chat-list-pane" aria-label={t("Daftar percakapan", "Conversation list")}>
          <div className="chat-list-controls">
            <div className="chat-list-actions-row">
              <button
                type="button"
                className="icon-button chat-mobile-nav-btn"
                aria-label={t("Buka menu navigasi", "Open navigation menu")}
                aria-expanded={menuOpen}
                aria-controls="dashboard-sidebar"
                onClick={openMenu}
              >
                <Icon name="menu" size={18} />
              </button>
              <div className="chat-list-actions">
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => {
                    setNewChatPrefill("");
                    setNewChatOpen(true);
                  }}
                >
                  <Icon name="plus" size={15} /> {t("Chat Baru", "New Chat")}
                </button>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => {
                    setNewGroupSchoolPreset(false);
                    setNewGroupOpen(true);
                  }}
                >
                  <Icon name="users" size={15} /> {t("Buat Grup", "New Group")}
                </button>
              </div>
            </div>

            <div className="chat-search-box">
              <Icon name="search" size={15} />
              <input
                type="search"
                placeholder={t("Cari nama, email, atau grup...", "Search name, email, or group...")}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label={t("Cari percakapan", "Search conversations")}
              />
            </div>

            <div
              className="chat-filter-pills"
              role="tablist"
              aria-label={t("Filter percakapan", "Filter conversations")}
              onKeyDown={(e) => {
                const tabs: FilterTab[] = ["all", "unread", "group"];
                const idx = tabs.indexOf(filter);
                if (e.key === "ArrowRight") {
                  e.preventDefault();
                  setFilter(tabs[(idx + 1) % tabs.length]);
                } else if (e.key === "ArrowLeft") {
                  e.preventDefault();
                  setFilter(tabs[(idx - 1 + tabs.length) % tabs.length]);
                }
              }}
            >
              {(["all", "unread", "group"] as FilterTab[]).map((tabId) => (
                <button
                  key={tabId}
                  type="button"
                  role="tab"
                  tabIndex={filter === tabId ? 0 : -1}
                  aria-selected={filter === tabId}
                  className={`chat-filter-pill ${filter === tabId ? "chat-filter-pill-on" : ""}`}
                  onClick={() => setFilter(tabId)}
                >
                  {tabId === "all"
                    ? t("Semua", "All")
                    : tabId === "unread"
                      ? t("Belum dibaca", "Unread")
                      : t("Grup", "Groups")}
                </button>
              ))}
            </div>
          </div>

          <div className="chat-list-scroll">
            {filteredConversations.length === 0 ? (
              <div className="chat-list-empty">
                <p>
                  {search
                    ? t("Tidak ada percakapan yang cocok.", "No matching conversations.")
                    : t("Belum ada percakapan. Klik Chat Baru untuk mengirim pesan ke email lain.", "No conversations yet. Click New Chat to message another email.")}
                </p>
              </div>
            ) : (
              filteredConversations.map((conv) => {
                const label = getConversationLabel(conv);
                const selected = conv.id === activeConvId;
                const convTypingText = getTypingText(conv);
                const lastIsMine = Boolean(conv.lastMessage && conv.lastMessage.senderEmail.toLowerCase() === myEmail && !conv.lastMessage.deletedAt);
                const lastStatus = lastIsMine && conv.lastMessage ? getDeliveryStatus(conv, conv.lastMessage) : null;
                return (
                  <button
                    key={conv.id}
                    type="button"
                    aria-current={selected ? "true" : undefined}
                    className={`chat-thread-item ${selected ? "chat-thread-item-on" : ""}`}
                    onClick={() => {
                      setActiveConvId(conv.id);
                      navigate(`/dashboard/chat/${conv.id}`);
                    }}
                  >
                    {conv.type === "group" ? (
                      <span className="chat-group-avatar" aria-hidden="true">
                        <Icon name="users" size={18} />
                      </span>
                    ) : (
                      <Avatar name={label.name} picture={label.picture} size={40} />
                    )}
                    <div className="chat-thread-main">
                      <div className="chat-thread-top">
                        <strong className="truncate">{label.name}</strong>
                        {conv.lastMessageAt && <small>{formatMsgTime(conv.lastMessageAt)}</small>}
                      </div>
                      <div className="chat-thread-bottom">
                        <span
                          className={`chat-thread-preview ${!conv.lastMessage && !convTypingText ? "chat-thread-preview-empty" : ""} ${convTypingText ? "chat-typing-text" : ""}`}
                        >
                          {!convTypingText && lastStatus && (
                            <WhatsAppTicks status={lastStatus} label={deliveryLabel(lastStatus)} />
                          )}
                          <span className="truncate">{convTypingText || renderPreviewText(conv)}</span>
                        </span>
                        {conv.unreadCount > 0 && (
                          <em
                            className="chat-unread-pill"
                            aria-label={t(`${conv.unreadCount} pesan belum dibaca`, `${conv.unreadCount} unread messages`)}
                          >
                            {conv.unreadCount > 99 ? "99+" : conv.unreadCount}
                          </em>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        <div
          className={`chat-resize-handle ${resizingSidebar ? "chat-resize-handle-dragging" : ""}`}
          role="separator"
          aria-orientation="vertical"
          aria-label={t("Geser lebar daftar chat", "Resize chat sidebar")}
          aria-valuemin={MIN_SIDEBAR_WIDTH}
          aria-valuemax={maxSidebarWidth}
          aria-valuenow={effectiveSidebarWidth}
          aria-valuetext={`${effectiveSidebarWidth}px`}
          tabIndex={0}
          onPointerDown={handleSidebarResizeStart}
          onDoubleClick={() => {
            const next = clampSidebarWidth(DEFAULT_SIDEBAR_WIDTH, maxSidebarWidth);
            setSidebarWidth(next);
            persistSidebarWidth(next);
          }}
          onKeyDown={(e) => {
            let next: number | null = null;
            if (e.key === "ArrowLeft") next = clampSidebarWidth(effectiveSidebarWidth - 16, maxSidebarWidth);
            else if (e.key === "ArrowRight") next = clampSidebarWidth(effectiveSidebarWidth + 16, maxSidebarWidth);
            else if (e.key === "Home") next = MIN_SIDEBAR_WIDTH;
            else if (e.key === "End") next = maxSidebarWidth;
            else if (e.key === "Enter" || e.key === " ") next = clampSidebarWidth(DEFAULT_SIDEBAR_WIDTH, maxSidebarWidth);
            if (next !== null) {
              e.preventDefault();
              setSidebarWidth(next);
              persistSidebarWidth(next);
            }
          }}
        />

        {/* Panel Kanan: Ruang Chat Aktif */}
        <section
          className="chat-room-pane"
          aria-label={t("Ruang percakapan", "Chat room")}
          onTouchStart={(e) => {
            if (e.touches.length !== 1) {
              touchSwipeStartRef.current = null;
              return;
            }
            const touch = e.touches[0];
            if (!touch || touch.clientX > 44) {
              touchSwipeStartRef.current = null;
              return;
            }
            if (e.target instanceof Element && e.target.closest("pre, code, textarea, input, button, a")) {
              touchSwipeStartRef.current = null;
              return;
            }
            touchSwipeStartRef.current = { x: touch.clientX, y: touch.clientY, t: Date.now() };
          }}
          onTouchCancel={() => {
            touchSwipeStartRef.current = null;
          }}
          onTouchEnd={(e) => {
            const start = touchSwipeStartRef.current;
            touchSwipeStartRef.current = null;
            if (!start || !activeConvId) return;
            const touch = e.changedTouches[0];
            if (!touch) return;
            const dx = touch.clientX - start.x;
            const dy = Math.abs(touch.clientY - start.y);
            if (
              dx > 65 &&
              dx > dy * 1.6 &&
              Date.now() - start.t < 500 &&
              !window.getSelection()?.toString() &&
              window.matchMedia("(max-width: 960px)").matches
            ) {
              setActiveConvId(null);
              navigate("/dashboard/chat");
            }
          }}
        >
          {!activeConversation ? (
            <div className="chat-empty-room">
              <EmptyState
                icon="message"
                title={t("Pilih atau mulai percakapan", "Select or start a conversation")}
                text={t(
                  "Kirim pesan pribadi atau berdiskusi dengan rekan guru di grup sekolah.",
                  "Send direct messages or collaborate with fellow teachers in school groups.",
                )}
                action={
                  <div className="chat-empty-actions">
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => {
                        setNewChatPrefill("");
                        setNewChatOpen(true);
                      }}
                    >
                      <Icon name="plus" size={16} /> {t("Chat dengan Email Lain", "Chat Another Email")}
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline"
                      onClick={() => {
                        setNewGroupSchoolPreset(false);
                        setNewGroupOpen(true);
                      }}
                    >
                      <Icon name="users" size={16} /> {t("Buat Grup Sekolah", "Create School Group")}
                    </button>
                  </div>
                }
              />
            </div>
          ) : (
            <>
              <header className="chat-room-header">
                <button
                  type="button"
                  className="icon-button chat-mobile-back"
                  aria-label={t("Kembali ke daftar chat", "Back to chat list")}
                  onClick={() => {
                    setActiveConvId(null);
                    navigate("/dashboard/chat");
                  }}
                >
                  <Icon name="chevron" size={18} />
                </button>
                {activeConversation.type === "group" ? (
                  <span className="chat-group-avatar" aria-hidden="true">
                    <Icon name="users" size={18} />
                  </span>
                ) : (
                  <Avatar name={activeLabel?.name || ""} picture={activeLabel?.picture} size={38} />
                )}
                <div className="chat-room-title">
                  <strong className="truncate">{activeLabel?.name}</strong>
                  {activeTypingText ? (
                    <span className="truncate chat-typing-text">{activeTypingText}</span>
                  ) : activeDirectPeer?.isOnline ? (
                    <span className="truncate chat-online-text">
                      <span className="chat-online-dot" aria-hidden="true" />
                      {t("Online", "Online")}
                      {activeLabel?.subtitle ? ` · ${activeLabel.subtitle}` : ""}
                    </span>
                  ) : (
                    activeLabel?.subtitle && <span className="truncate">{activeLabel.subtitle}</span>
                  )}
                </div>
                <div className="chat-header-actions">
                  {activeMessages.length > 0 && (
                    <button
                      type="button"
                      className={`icon-button ${selectionMode ? "chat-header-btn-on" : ""}`}
                      aria-pressed={selectionMode}
                      title={selectionMode ? t("Batal pilih pesan", "Cancel selection") : t("Pilih pesan", "Select messages")}
                      aria-label={selectionMode ? t("Batal pilih pesan", "Cancel selection") : t("Pilih pesan", "Select messages")}
                      onClick={() => {
                        if (selectionMode) {
                          setSelectionMode(false);
                          setSelectedIds([]);
                        } else {
                          setSelectionMode(true);
                          setEditingMsg(null);
                        }
                      }}
                    >
                      <Icon name="check-square" size={16} />
                    </button>
                  )}
                  {activeConversation.type === "group" ? (
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => setInfoModalOpen(true)}
                    >
                      <Icon name="users" size={14} /> {t("Info Grup", "Group Info")}
                    </button>
                  ) : (
                    activeDirectPeer && (
                      <button
                        type="button"
                        className="icon-button"
                        title={t("Ubah nama kontak", "Edit contact name")}
                        aria-label={t("Ubah nama kontak", "Edit contact name")}
                        onClick={() =>
                          setAliasModalTarget({
                            email: activeDirectPeer.email,
                            currentAlias: activeDirectPeer.alias ?? "",
                            accountName: activeDirectPeer.name,
                          })
                        }
                      >
                        <Icon name="edit" size={16} />
                      </button>
                    )
                  )}
                </div>
              </header>

              {activePeersWithoutKeys.length > 0 && (
                <div className="chat-peer-banner">
                  <Icon name="message" size={14} />
                  <span>
                    {t(
                      `${activePeersWithoutKeys.map((p) => getParticipantDisplayName(p, p.email)).join(", ")} belum mengaktifkan Chat. Mereka dapat membaca pesan setelah masuk dan mengaktifkan Chat di dashboard.`,
                      `${activePeersWithoutKeys.map((p) => getParticipantDisplayName(p, p.email)).join(", ")} has not enabled Chat yet. They can read messages once they sign in and enable Chat.`,
                    )}
                  </span>
                </div>
              )}

              <div className="chat-messages-scroll" role="log" aria-live="polite" aria-label={t("Riwayat pesan", "Message history")}>
                {hasMoreByConv[activeConversation.id] && (
                  <div className="chat-load-more">
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => void handleLoadOlder()}>
                      {t("Muat pesan lebih lama", "Load older messages")}
                    </button>
                  </div>
                )}

                {loadingMsgs && activeMessages.length === 0 ? (
                  <div className="chat-loading-msgs">{t("Memuat pesan...", "Loading messages...")}</div>
                ) : activeMessages.length === 0 ? (
                  <div className="chat-empty-messages">
                    <span className="chat-empty-messages-icon" aria-hidden="true">
                      <Icon name="message" size={22} />
                    </span>
                    <h3>{t("Belum ada pesan", "No messages yet")}</h3>
                    <p>
                      {t(
                        "Kirim pesan pertama Anda untuk memulai percakapan ini.",
                        "Send your first message to start this conversation.",
                      )}
                    </p>
                  </div>
                ) : (
                  activeMessages.map((msg, idx) => {
                    const isMine = msg.senderEmail.toLowerCase() === myEmail;
                    const prev = activeMessages[idx - 1];
                    const showDate =
                      !prev || new Date(prev.createdAt).toDateString() !== new Date(msg.createdAt).toDateString();
                    const isFirstInGroup =
                      showDate || !prev || prev.senderEmail.toLowerCase() !== msg.senderEmail.toLowerCase();
                    const showAvatar = isFirstInGroup;
                    const dec = decryptedMap[msg.id];
                    const senderInfo = activeConversation.participants.find(
                      (p) => p.email.toLowerCase() === msg.senderEmail.toLowerCase(),
                    );
                    const senderName = isMine
                      ? user?.name || myEmail
                      : getParticipantDisplayName(senderInfo, msg.senderEmail);
                    const senderPicture = isMine
                      ? (user?.picture ?? senderInfo?.picture ?? null)
                      : (senderInfo?.picture ?? null);
                    const replyTarget =
                      dec && !("error" in dec) && dec.replyToId
                        ? activeMessages.find((m) => m.id === dec.replyToId)
                        : null;
                    const replySenderInfo = replyTarget
                      ? activeConversation.participants.find(
                          (p) => p.email.toLowerCase() === replyTarget.senderEmail.toLowerCase(),
                        )
                      : undefined;
                    const replyDec = replyTarget ? decryptedMap[replyTarget.id] : null;

                    const editable = canEditMessage(msg, dec);
                    const isSelected = selectedIds.includes(msg.id);

                    const hoverActions = !selectionMode && !msg.deletedAt && (
                      <div className="chat-bubble-hover-actions">
                        <button
                          type="button"
                          className="chat-hover-btn"
                          aria-label={t("Pilih pesan", "Select message")}
                          title={t("Pilih", "Select")}
                          onClick={() => {
                            setSelectionMode(true);
                            setSelectedIds([msg.id]);
                            setEditingMsg(null);
                          }}
                        >
                          <Icon name="check-square" size={14} />
                        </button>
                        <button
                          type="button"
                          className="chat-hover-btn"
                          aria-label={t("Balas pesan", "Reply to message")}
                          title={t("Balas", "Reply")}
                          onClick={() => {
                            setEditingMsg(null);
                            setReplyTo(msg);
                            window.setTimeout(() => composerRef.current?.focus(), 0);
                          }}
                        >
                          <Icon name="reply" size={14} />
                        </button>
                        {editable && dec && !("error" in dec) && (
                          <button
                            type="button"
                            className="chat-hover-btn"
                            aria-label={t("Edit pesan", "Edit message")}
                            title={t("Edit", "Edit")}
                            onClick={() => startEditMessage(msg, dec.text)}
                          >
                            <Icon name="edit" size={14} />
                          </button>
                        )}
                        <button
                          type="button"
                          className="chat-hover-btn chat-hover-btn-danger"
                          aria-label={t("Hapus pesan", "Delete message")}
                          title={t("Hapus", "Delete")}
                          onClick={() => setDeleteTargetIds([msg.id])}
                        >
                          <Icon name="trash" size={14} />
                        </button>
                      </div>
                    );

                    return (
                      <div key={msg.id}>
                        {showDate && (
                          <div className="chat-date-divider">
                            <span>{formatDateShort(msg.createdAt)}</span>
                          </div>
                        )}
                        <div
                          className={`chat-bubble-row ${isMine ? "chat-bubble-mine" : "chat-bubble-theirs"} ${isFirstInGroup ? "chat-bubble-group-start" : "chat-bubble-group-cont"} ${selectionMode ? "chat-bubble-row-selectable" : ""} ${isSelected ? "chat-bubble-row-selected" : ""} ${activeTouchMsgId === msg.id ? "chat-bubble-row-touch-open" : ""}`}
                          onClick={
                            selectionMode
                              ? () => toggleMessageSelection(msg.id)
                              : !msg.deletedAt
                                ? (e) => {
                                    if (e.target instanceof Element && e.target.closest("a, button")) return;
                                    if (window.matchMedia("(hover: none), (max-width: 720px)").matches) {
                                      setActiveTouchMsgId((cur) => (cur === msg.id ? null : msg.id));
                                    }
                                  }
                                : undefined
                          }
                        >
                          {selectionMode && (
                            <button
                              type="button"
                              className={`chat-select-check ${isSelected ? "chat-select-check-on" : ""}`}
                              aria-label={isSelected ? t("Batalkan pilihan", "Unselect") : t("Pilih pesan", "Select message")}
                              aria-pressed={isSelected}
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleMessageSelection(msg.id);
                              }}
                            >
                              {isSelected && <Icon name="check" size={12} />}
                            </button>
                          )}
                          {!isMine && (
                            showAvatar ? (
                              <span className="chat-bubble-avatar">
                                <Avatar name={senderName} picture={senderPicture} size={28} />
                              </span>
                            ) : (
                              <span className="chat-bubble-avatar-spacer" aria-hidden="true" />
                            )
                          )}
                          {isMine && hoverActions}
                          <div className={`chat-bubble ${isFirstInGroup ? "chat-bubble-tailed" : ""}`}>
                            {isFirstInGroup && (
                              <svg className="chat-bubble-tail" viewBox="0 0 8 13" width="8" height="13" aria-hidden="true">
                                {isMine ? (
                                  <>
                                    <path opacity=".13" d="M5.188 1H0v11.193l6.467-8.625C7.526 2.156 6.958 1 5.188 1z" />
                                    <path fill="currentColor" d="M5.188 0H0v11.193l6.467-8.625C7.526 1.156 6.958 0 5.188 0z" />
                                  </>
                                ) : (
                                  <>
                                    <path opacity=".13" d="M1.533 3.568L8 12.193V1H2.812C1.042 1 0.474 2.156 1.533 3.568z" />
                                    <path fill="currentColor" d="M1.533 2.568L8 11.193V0L2.812 0C1.042 0 0.474 1.156 1.533 2.568z" />
                                  </>
                                )}
                              </svg>
                            )}
                            {!isMine && activeConversation.type === "group" && isFirstInGroup && (
                              <div className="chat-bubble-sender">{senderName}</div>
                            )}
                            {replyTarget && (
                              <div className="chat-reply-quote">
                                <strong>
                                  {replyTarget.senderEmail.toLowerCase() === myEmail
                                    ? t("Anda", "You")
                                    : getParticipantDisplayName(replySenderInfo, replyTarget.senderEmail.split("@")[0])}
                                </strong>
                                <span className="truncate">
                                  {replyTarget.deletedAt
                                    ? t("Pesan dihapus", "Deleted message")
                                    : replyDec && !("error" in replyDec)
                                      ? stripChatMarkdown(replyDec.text)
                                      : t("Pesan belum tersedia", "Message unavailable")}
                                </span>
                              </div>
                            )}
                            <div className="chat-bubble-body">
                              {msg.deletedAt ? (
                                <p className="chat-bubble-deleted">
                                  <Icon name="ban" size={13} />
                                  <span>{t("Pesan ini telah dihapus", "This message was deleted")}</span>
                                </p>
                              ) : !dec ? (
                                <p className="chat-bubble-deleted">
                                  <span>{t("Memuat pesan...", "Loading message...")}</span>
                                </p>
                              ) : !("error" in dec) ? (
                                <div className="chat-bubble-text">
                                  {dec.signatureStatus === "invalid" ? (
                                    <p className="chat-md-p">{dec.text}</p>
                                  ) : (
                                    <ChatMarkdown text={dec.text} />
                                  )}
                                </div>
                              ) : (
                                <p className="chat-bubble-deleted">
                                  <span>
                                    {t(
                                      "Pesan ini tidak dapat ditampilkan di perangkat ini.",
                                      "This message cannot be displayed on this device.",
                                    )}
                                  </span>
                                </p>
                              )}

                              <div className="chat-bubble-meta">
                                {!msg.deletedAt && dec && !("error" in dec) && dec.signatureStatus === "invalid" && (
                                  <span
                                    className="chat-sig-invalid"
                                    title={t("Keaslian pengirim tidak terverifikasi", "Sender authenticity unverified")}
                                  >
                                    <Icon name="alert" size={11} /> {t("Tak terverifikasi", "Unverified")}
                                  </span>
                                )}
                                {msg.editedAt && !msg.deletedAt && (
                                  <span className="chat-bubble-edited">{t("Diedit", "Edited")}</span>
                                )}
                                <span>{formatMsgTime(msg.createdAt)}</span>
                                {isMine && !msg.deletedAt && (() => {
                                  const status = getDeliveryStatus(activeConversation, msg);
                                  return <WhatsAppTicks status={status} label={deliveryLabel(status)} />;
                                })()}
                              </div>
                            </div>
                          </div>
                          {!isMine && hoverActions}
                          {isMine && (
                            showAvatar ? (
                              <span className="chat-bubble-avatar">
                                <Avatar name={senderName} picture={senderPicture} size={28} />
                              </span>
                            ) : (
                              <span className="chat-bubble-avatar-spacer" aria-hidden="true" />
                            )
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
                {activeTypingText && (
                  <div className="chat-bubble-row chat-bubble-theirs chat-bubble-group-start">
                    <span className="chat-bubble-avatar-spacer" aria-hidden="true" />
                    <div className="chat-bubble chat-typing-bubble" role="status">
                      <span className="chat-typing-dots" aria-hidden="true">
                        <span />
                        <span />
                        <span />
                      </span>
                      <span className="chat-typing-label">{activeTypingText}</span>
                    </div>
                  </div>
                )}
                <div ref={messagesEndRef} />
              </div>

              {selectionMode ? (
                <div className="chat-selection-bar">
                  <button
                    type="button"
                    className="icon-button"
                    aria-label={t("Batal pilih pesan", "Cancel selection")}
                    onClick={() => {
                      setSelectionMode(false);
                      setSelectedIds([]);
                    }}
                  >
                    <Icon name="close" size={18} />
                  </button>
                  <strong className="chat-selection-count">
                    {t(`${selectedIds.length} dipilih`, `${selectedIds.length} selected`)}
                  </strong>
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    disabled={selectedIds.length === 0}
                    onClick={() => setDeleteTargetIds(selectedIds)}
                  >
                    <Icon name="trash" size={15} /> {t("Hapus", "Delete")}
                  </button>
                </div>
              ) : (
                <form className="chat-composer-wrap" onSubmit={handleSend}>
                  {editingMsg && (
                    <div className="chat-edit-bar">
                      <div className="chat-edit-bar-copy">
                        <strong>
                          <Icon name="edit" size={13} /> {t("Edit pesan", "Edit message")}
                        </strong>
                        <span className="truncate">{editingMsg.originalText}</span>
                      </div>
                      <button
                        type="button"
                        className="icon-button"
                        aria-label={t("Batal edit", "Cancel edit")}
                        onClick={cancelEditing}
                      >
                        <Icon name="close" size={15} />
                      </button>
                    </div>
                  )}

                  {replyTo && !editingMsg && (
                    <div className="chat-reply-bar">
                      <div className="chat-reply-bar-copy">
                        <strong>
                          {t("Membalas", "Replying to")}{" "}
                          {replyTo.senderEmail.toLowerCase() === myEmail
                            ? t("Anda", "You")
                            : getParticipantDisplayName(
                                activeConversation.participants.find(
                                  (p) => p.email.toLowerCase() === replyTo.senderEmail.toLowerCase(),
                                ),
                                replyTo.senderEmail,
                              )}
                        </strong>
                        <span className="truncate">
                          {(() => {
                            const d = decryptedMap[replyTo.id];
                            return d && !("error" in d)
                              ? stripChatMarkdown(d.text)
                              : t("Pesan belum tersedia", "Message unavailable");
                          })()}
                        </span>
                      </div>
                      <button type="button" className="icon-button" aria-label={t("Batal balas", "Cancel reply")} onClick={() => setReplyTo(null)}>
                        <Icon name="close" size={15} />
                      </button>
                    </div>
                  )}

                  {hasChatMarkdown(draftText) && (
                    <div className="chat-md-live-preview" aria-label={t("Pratinjau Markdown", "Markdown preview")}>
                      <span className="chat-md-live-label">{t("Pratinjau", "Preview")}</span>
                      <div className="chat-md-live-body">
                        <ChatMarkdown text={draftText} />
                      </div>
                    </div>
                  )}

                  <div className="chat-composer-row">
                    <textarea
                      ref={composerRef}
                      className="chat-composer-input"
                      rows={1}
                      aria-label={editingMsg ? t("Edit pesan", "Edit message") : t("Ketik pesan", "Type a message")}
                      placeholder={editingMsg ? t("Edit pesan", "Edit message") : t("Ketik pesan", "Type a message")}
                      value={draftText}
                      onChange={(e) => {
                        const val = e.target.value;
                        setDraftText(val);
                        notifyTypingActivity(val);
                      }}
                      onKeyDown={(e) => {
                        if ((e.ctrlKey || e.metaKey) && !e.altKey) {
                          const k = e.key.toLowerCase();
                          if (k === "b") {
                            e.preventDefault();
                            applyMarkdownShortcut("*");
                            return;
                          }
                          if (k === "i") {
                            e.preventDefault();
                            applyMarkdownShortcut("_");
                            return;
                          }
                          if (k === "e") {
                            e.preventDefault();
                            applyMarkdownShortcut("`");
                            return;
                          }
                        }
                        if (e.key === "Escape" && editingMsg) {
                          e.preventDefault();
                          cancelEditing();
                          return;
                        }
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          void handleSend();
                        }
                      }}
                      disabled={sending}
                    />
                    <button
                      type="submit"
                      className="btn btn-primary chat-send-btn"
                      aria-label={editingMsg ? t("Simpan edit", "Save edit") : t("Kirim pesan", "Send message")}
                      title={editingMsg ? t("Simpan edit", "Save edit") : t("Kirim pesan", "Send message")}
                      disabled={sending || !draftText.trim()}
                    >
                      <Icon name={editingMsg ? "check" : "send"} size={editingMsg ? 18 : 17} />
                    </button>
                  </div>
                </form>
              )}
            </>
          )}
        </section>
      </div>

      {newChatOpen && (
        <NewChatModal
          myEmail={myEmail}
          identity={identity}
          initialEmail={newChatPrefill}
          onClose={() => setNewChatOpen(false)}
          onCreated={(conv, roomKey) => {
            if (roomKey) {
              roomKeysRef.current.set(`${conv.id}:${conv.currentKeyVersion}`, roomKey);
              setRoomKeysVersion((v) => v + 1);
            } else {
              void ensureRoomKeysForConversations([conv], identity);
            }
            setConversations((prev) => [conv, ...prev.filter((c) => c.id !== conv.id)]);
            setActiveConvId(conv.id);
            navigate(`/dashboard/chat/${conv.id}`);
          }}
        />
      )}

      {newGroupOpen && (
        <NewGroupModal
          myEmail={myEmail}
          identity={identity}
          schoolPlan={schoolPlan}
          preselectSchool={newGroupSchoolPreset}
          onClose={() => setNewGroupOpen(false)}
          onCreated={(conv, roomKey) => {
            roomKeysRef.current.set(`${conv.id}:${conv.currentKeyVersion}`, roomKey);
            setRoomKeysVersion((v) => v + 1);
            setConversations((prev) => [conv, ...prev.filter((c) => c.id !== conv.id)]);
            setActiveConvId(conv.id);
            navigate(`/dashboard/chat/${conv.id}`);
          }}
        />
      )}

      {infoModalOpen && activeConversation && activeConversation.type === "group" && (
        <GroupInfoModal
          conversation={activeConversation}
          myEmail={myEmail}
          identity={identity}
          roomKey={roomKeysRef.current.get(`${activeConversation.id}:${activeConversation.currentKeyVersion}`)}
          onClose={() => setInfoModalOpen(false)}
          onUpdated={(updated, rotated) => {
            if (rotated) {
              roomKeysRef.current.set(`${updated.id}:${rotated.version}`, rotated.key);
              setRoomKeysVersion((v) => v + 1);
            }
            setConversations((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
          }}
          onLeft={(leftId) => {
            setConversations((prev) => prev.filter((c) => c.id !== leftId));
            setActiveConvId(null);
            navigate("/dashboard/chat");
          }}
          notify={notify}
        />
      )}

      {aliasModalTarget && (
        <EditAliasModal
          email={aliasModalTarget.email}
          currentAlias={aliasModalTarget.currentAlias}
          accountName={aliasModalTarget.accountName}
          onClose={() => setAliasModalTarget(null)}
          onSaved={(savedEmail, savedAlias) => {
            const target = savedEmail.toLowerCase();
            setConversations((prev) =>
              prev.map((c) => ({
                ...c,
                participants: c.participants.map((p) =>
                  p.email.toLowerCase() === target ? { ...p, alias: savedAlias } : p,
                ),
              })),
            );
          }}
          notify={notify}
        />
      )}
      {deleteTargetIds && activeConversation && (
        <DeleteMessagesModal
          count={deleteTargetIds.length}
          hasOthers={deleteTargetIds.some((id) => {
            const msg = activeMessages.find((m) => m.id === id);
            return Boolean(msg && msg.senderEmail.toLowerCase() !== myEmail);
          })}
          busy={deletingMsgs}
          onClose={() => !deletingMsgs && setDeleteTargetIds(null)}
          onConfirm={(mode) => void handleConfirmDelete(mode)}
        />
      )}
    </div>
  );
}
