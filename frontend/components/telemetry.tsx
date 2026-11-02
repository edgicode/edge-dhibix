import { LatestMetrics, statusInfo } from "../lib/api";

/** Status pill using the API-derived status (online / stale / offline / disconnected / pending). */
export function StatusPill({ status }: { status: string }) {
  const { label, tone } = statusInfo(status);
  return <span className={`pill${tone === "ok" ? "" : ` pill-${tone}`}`}>{label}</span>;
}

/** Utilization bar; colour shifts at 75% and 90%. */
export function UsageBar({ percent, label }: { percent: number; label: string }) {
  const p = Math.max(0, Math.min(100, percent));
  const tone = p >= 90 ? " bad" : p >= 75 ? " warn" : "";
  return (
    <div className={`bar${tone}`} role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(p)}>
      <span style={{ width: `${p}%` }} />
    </div>
  );
}

/** Collection time, freshness and agent state shown under every telemetry view. */
export function CollectedNote({ metrics }: { metrics: LatestMetrics }) {
  return (
    <p className="muted" style={{ fontSize: 12, marginTop: 12 }}>
      Collected {new Date(metrics.collected_at).toLocaleString()} · <StatusPill status={metrics.status} />
      {metrics.stale ? " Values below are the last ones received and may be out of date." : ""}
    </p>
  );
}

/** Shown when the agent has never reported for this server. */
export function NoTelemetry() {
  return (
    <div className="card">
      <p style={{ marginTop: 0 }}>No telemetry has been received from this server yet.</p>
      <p className="muted" style={{ marginBottom: 0 }}>Install the agent with this server&apos;s ID and agent token. Data appears after its first report.</p>
    </div>
  );
}

/** True when the agent reported that a section failed to collect this round. */
export function sectionFailed(m: LatestMetrics, section: string): string | null {
  const e = (m.metrics.errors || []).find((x) => x.startsWith(section + ":"));
  return e ? e.slice(section.length + 1).trim() : null;
}
