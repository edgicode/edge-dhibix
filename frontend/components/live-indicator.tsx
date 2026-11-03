"use client";

import { AlertCircle, WifiOff } from "lucide-react";
import type { LiveMetrics } from "../lib/use-live-metrics";
import { formatDuration } from "../lib/api";

/** Banner shown when telemetry is stale or the agent has disconnected. */
export function FreshnessBanner({ live }: { live: LiveMetrics }) {
  if (!live.metrics) return null;
  if (live.isDisconnected) {
    return (
      <div className="auth-banner error" style={{ margin: "16px 0" }}>
        <WifiOff size={16} />
        <span>
          Agent disconnected. Last data received {live.ageSeconds !== null ? `${formatDuration(live.ageSeconds)} ago` : "a while ago"}. Values shown may be out of date.
        </span>
      </div>
    );
  }
  if (live.isStale) {
    return (
      <div className="auth-banner warn" style={{ margin: "16px 0" }}>
        <AlertCircle size={16} />
        <span>Data is stale — the agent has not reported for {live.ageSeconds !== null ? formatDuration(live.ageSeconds) : "a while"}.</span>
      </div>
    );
  }
  return null;
}

/** Small "Live · updated 4s ago" line. */
export function LiveNote({ live }: { live: LiveMetrics }) {
  const label = live.mode === "stream" ? "Live" : live.mode === "polling" ? "Auto-refresh (5s)" : live.mode === "paused" ? "Paused" : "Connecting…";
  const dotClass = live.isDisconnected ? "bad" : live.isStale ? "warn" : live.mode === "stream" || live.mode === "polling" ? "ok" : "idle";
  return (
    <p className="muted live-note">
      <span className={`live-dot ${dotClass}`} /> {label}
      {live.lastCollectedAt && (
        <>
          {" · "}Collected {live.lastCollectedAt.toLocaleString()}
          {live.ageSeconds !== null ? ` (${live.ageSeconds < 60 ? `${live.ageSeconds}s` : formatDuration(live.ageSeconds)} ago)` : ""}
        </>
      )}
    </p>
  );
}
