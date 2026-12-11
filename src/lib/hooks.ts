import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError } from "./api";

const POLL_TIMEOUT_MS = 15_000;
const FOCUS_REVALIDATE_GAP_MS = 1_000;
const REALTIME_CHANNEL = "ulanganku:results-sync";

export function notifyResultsSync(detail?: { slug?: string; examId?: string }) {
  try {
    if (typeof BroadcastChannel !== "undefined") {
      const ch = new BroadcastChannel(REALTIME_CHANNEL);
      ch.postMessage({ type: "sync", at: Date.now(), ...detail });
      ch.close();
    }
  } catch {
    // Abaikan bila BroadcastChannel tidak didukung.
  }
}

/** Ambil data dari API dengan polling adaptif, anti-stale race, dan sinkronisasi ulang saat tab aktif/online kembali. */
export function useApi<T>(path: string | null, intervalMs = 0) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(path !== null);
  const [refreshing, setRefreshing] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<number | null>(null);

  const pathRef = useRef(path);
  pathRef.current = path;
  const intervalRef = useRef(intervalMs);
  intervalRef.current = intervalMs;

  const seqRef = useRef(0);
  const inFlightRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const timerRef = useRef<number | null>(null);
  const lastStartRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const clearScheduled = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const fetchNow = useCallback(async (opts: { force?: boolean; showRefreshing?: boolean } = {}) => {
    const current = pathRef.current;
    if (!current || !mountedRef.current) return;
    if (inFlightRef.current && !opts.force) return;

    if (opts.force) {
      abortRef.current?.abort();
    }

    const controller = new AbortController();
    abortRef.current = controller;
    const seq = ++seqRef.current;
    inFlightRef.current = true;
    lastStartRef.current = Date.now();
    if (opts.showRefreshing) setRefreshing(true);

    let timedOut = false;
    const timeoutId = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, POLL_TIMEOUT_MS);

    try {
      const result = await api<T>(current, { signal: controller.signal });
      if (mountedRef.current && pathRef.current === current && seqRef.current === seq) {
        setData(result);
        setError(null);
        setLastUpdatedAt(Date.now());
      }
    } catch (err) {
      const isAbort = (err as Error)?.name === "AbortError";
      if ((!isAbort || timedOut) && mountedRef.current && pathRef.current === current && seqRef.current === seq) {
        setError(
          timedOut
            ? new ApiError(0, "Koneksi terlalu lama merespons. Mencoba memuat ulang...")
            : (err as ApiError),
        );
      }
    } finally {
      window.clearTimeout(timeoutId);
      if (seqRef.current === seq) {
        inFlightRef.current = false;
        if (mountedRef.current && pathRef.current === current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    }
  }, []);

  const scheduleNext = useCallback(() => {
    clearScheduled();
    const wait = intervalRef.current;
    if (!wait || !pathRef.current || !mountedRef.current) return;
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      if (!mountedRef.current || !pathRef.current || !intervalRef.current) return;
      if (document.visibilityState === "visible") {
        void fetchNow().finally(() => scheduleNext());
      } else {
        scheduleNext();
      }
    }, wait);
  }, [clearScheduled, fetchNow]);

  const reload = useCallback(async () => {
    clearScheduled();
    await fetchNow({ force: true, showRefreshing: true });
    scheduleNext();
  }, [clearScheduled, fetchNow, scheduleNext]);

  // Reset & muat awal hanya saat path berubah (bukan saat intervalMs berubah).
  useEffect(() => {
    abortRef.current?.abort();
    clearScheduled();
    inFlightRef.current = false;
    seqRef.current += 1;
    setData(null);
    setError(null);
    setLastUpdatedAt(null);
    setRefreshing(false);
    setLoading(path !== null);
    if (!path) return;
    void fetchNow({ force: true }).finally(() => scheduleNext());
  }, [path, clearScheduled, fetchNow, scheduleNext]);

  // Atur siklus polling & revalidasi instan saat kembali ke tab/jendela/online atau ada sinyal sinkronisasi tab lain.
  useEffect(() => {
    if (!path || !intervalMs) {
      clearScheduled();
      return;
    }
    if (!inFlightRef.current) scheduleNext();

    const revalidateSoon = (force = false) => {
      if (!mountedRef.current || !pathRef.current) return;
      if (!force && Date.now() - lastStartRef.current < FOCUS_REVALIDATE_GAP_MS) return;
      clearScheduled();
      void fetchNow({ force }).finally(() => scheduleNext());
    };

    const onVisibility = () => {
      if (document.visibilityState === "visible") revalidateSoon(true);
    };
    const onFocus = () => {
      if (document.visibilityState === "visible") revalidateSoon(false);
    };
    const onOnline = () => revalidateSoon(true);
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) revalidateSoon(true);
    };

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onFocus);
    window.addEventListener("online", onOnline);
    window.addEventListener("pageshow", onPageShow);

    let channel: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== "undefined") {
        channel = new BroadcastChannel(REALTIME_CHANNEL);
        channel.onmessage = () => revalidateSoon(true);
      }
    } catch {
      channel = null;
    }

    return () => {
      clearScheduled();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("pageshow", onPageShow);
      try {
        channel?.close();
      } catch {
        // ignore
      }
    };
  }, [path, intervalMs, clearScheduled, fetchNow, scheduleNext]);

  return { data, error, loading, refreshing, lastUpdatedAt, reload, setData };
}

export function useTitle(title: string, noindex = false, description?: string) {
  useEffect(() => {
    document.title = title;

    let robots = document.querySelector<HTMLMetaElement>('meta[name="robots"][data-app]');
    if (noindex) {
      if (!robots) {
        robots = document.createElement("meta");
        robots.name = "robots";
        robots.setAttribute("data-app", "1");
        document.head.appendChild(robots);
      }
      robots.content = "noindex, follow";
    }

    let descriptionMeta = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    let createdDescription = false;
    const previousDescription = descriptionMeta?.content;
    if (description) {
      if (!descriptionMeta) {
        descriptionMeta = document.createElement("meta");
        descriptionMeta.name = "description";
        descriptionMeta.setAttribute("data-app", "1");
        document.head.appendChild(descriptionMeta);
        createdDescription = true;
      }
      descriptionMeta.content = description;
    }

    let canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"][data-app]');
    let createdCanonical = false;
    if (!noindex) {
      if (!canonical) {
        canonical = document.createElement("link");
        canonical.rel = "canonical";
        canonical.setAttribute("data-app", "1");
        document.head.appendChild(canonical);
        createdCanonical = true;
      }
      canonical.href = `${window.location.origin}${window.location.pathname}`;
    }

    return () => {
      if (noindex) robots?.remove();
      if (description && descriptionMeta) {
        if (createdDescription) descriptionMeta.remove();
        else if (previousDescription !== undefined) descriptionMeta.content = previousDescription;
      }
      if (createdCanonical) canonical?.remove();
    };
  }, [title, noindex, description]);
}

export function uid() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID().replace(/-/g, "").slice(0, 12);
  return Math.random().toString(36).slice(2, 14);
}

export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
