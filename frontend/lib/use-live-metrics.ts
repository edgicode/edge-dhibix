"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { API_URL, LatestMetrics, Server, api } from "./api";
import { getTabContextToken } from "./session";

export type LiveMode = "connecting" | "stream" | "polling" | "paused";

export type LiveMetrics = {
  server: Server | null;
  metrics: LatestMetrics | null;
  status: string;
  isStale: boolean;
  isDisconnected: boolean;
  lastCollectedAt: Date | null;
  /** Seconds since the last collection, ticking locally every second. */
  ageSeconds: number | null;
  mode: LiveMode;
  error: string;
  loading: boolean;
  refresh: () => Promise<void>;
};

const POLL_MS = 5000;
const STALE_AFTER_S = 90;
const DISCONNECTED_AFTER_S = 300;

/** Parses SSE frames from a streamed response body. */
async function readStream(
  body: ReadableStream<Uint8Array>,
  onEvent: (event: string, data: string) => void,
  signal: AbortSignal,
) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  while (!signal.aborted) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let idx: number;
    while ((idx = buf.search(/\r?\n\r?\n/)) >= 0) {
      const frame = buf.slice(0, idx);
      buf = buf.slice(idx).replace(/^\r?\n\r?\n/, "");
      let event = "message";
      const data: string[] = [];
      for (const line of frame.split(/\r?\n/)) {
        if (line.startsWith(":")) continue;
        if (line.startsWith("event:")) event = line.slice(6).trim();
        else if (line.startsWith("data:")) data.push(line.slice(5).trimStart());
      }
      if (data.length) onEvent(event, data.join("\n"));
    }
  }
}

/**
 * Live telemetry for one server: SSE stream with automatic 5s polling fallback.
 * Pauses while the tab is hidden and cleans up on unmount.
 */
export function useLiveMetrics(serverId: string): LiveMetrics {
  const [server, setServer] = useState<Server | null>(null);
  const [metrics, setMetrics] = useState<LatestMetrics | null>(null);
  const [status, setStatus] = useState("pending");
  const [mode, setMode] = useState<LiveMode>("connecting");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [now, setNow] = useState(() => Date.now());
  const abortRef = useRef<AbortController | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const applyMetrics = useCallback((m: LatestMetrics) => {
    setMetrics(m);
    if (m.status) setStatus(m.status);
  }, []);

  const fetchLatest = useCallback(async () => {
    try {
      const m = await api<LatestMetrics>(`/servers/${serverId}/metrics/latest`);
      applyMetrics(m);
    } catch {
      /* no telemetry yet */
    }
  }, [serverId, applyMetrics]);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const s = await api<Server>(`/servers/${serverId}`);
      setServer(s);
      setStatus((prev) => (prev === "pending" ? s.status : prev));
      await fetchLatest();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load server");
    } finally {
      setLoading(false);
    }
  }, [serverId, fetchLatest]);

  const stop = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    if (pollRef.current) clearInterval(pollRef.current);
    pollRef.current = null;
  }, []);

  const startPolling = useCallback(() => {
    if (pollRef.current) return;
    setMode("polling");
    pollRef.current = setInterval(fetchLatest, POLL_MS);
  }, [fetchLatest]);

  const start = useCallback(async () => {
    stop();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setMode("connecting");
    try {
      const token = getTabContextToken();
      const res = await fetch(`${API_URL}/api/v1/servers/${serverId}/metrics/stream`, {
        credentials: "include",
        headers: { Accept: "text/event-stream", ...(token ? { "X-Account-Context": token } : {}) },
        cache: "no-store",
        signal: ctrl.signal,
      });
      if (!res.ok || !res.body) throw new Error(`stream ${res.status}`);
      setMode("stream");
      await readStream(
        res.body,
        (event, data) => {
          try {
            const parsed = JSON.parse(data);
            if (event === "metrics") applyMetrics(parsed as LatestMetrics);
            else if (event === "status" && parsed?.status) setStatus(parsed.status);
          } catch {
            /* ignore malformed frame */
          }
        },
        ctrl.signal,
      );
      if (!ctrl.signal.aborted) startPolling();
    } catch {
      if (!ctrl.signal.aborted) startPolling();
    }
  }, [serverId, stop, startPolling, applyMetrics]);

  useEffect(() => {
    refresh();
    start();
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        stop();
        setMode("paused");
      } else {
        fetchLatest();
        start();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      clearInterval(tick);
      stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverId]);

  const lastCollectedAt = metrics?.collected_at ? new Date(metrics.collected_at) : null;
  const ageSeconds = lastCollectedAt ? Math.max(0, Math.floor((now - lastCollectedAt.getTime()) / 1000)) : null;
  const isDisconnected =
    status === "disconnected" || status === "offline" || !!server?.agent_disconnected || (ageSeconds !== null && ageSeconds > DISCONNECTED_AFTER_S);
  const isStale = !isDisconnected && (status === "stale" || !!metrics?.stale || (ageSeconds !== null && ageSeconds > STALE_AFTER_S));

  return { server, metrics, status, isStale, isDisconnected, lastCollectedAt, ageSeconds, mode, error, loading, refresh };
}
