"use client";

import React, { use, useCallback, useEffect, useState } from "react";
import { TabLink } from "../../../../../../components/tab-link";
import { AlertCircle, RefreshCw } from "lucide-react";
import { Shell } from "../../../../../../components/shell";
import { MetricChart } from "../../../../../../components/metric-chart";
import { FreshnessBanner, LiveNote } from "../../../../../../components/live-indicator";
import { StatusPill, UsageBar } from "../../../../../../components/telemetry";
import { useLiveMetrics } from "../../../../../../lib/use-live-metrics";
import { api, formatBitsPerSec } from "../../../../../../lib/api";

type HistoryPoint = {
  t: string;
  samples: number;
  cpu_avg: number | null; cpu_max: number | null;
  memory_avg: number | null; memory_max: number | null;
  swap_avg: number | null; swap_max: number | null;
  disk_max: number | null;
  rx_bytes_per_sec_avg: number | null; tx_bytes_per_sec_avg: number | null;
  load1_avg: number | null; load1_max: number | null;
  iowait_avg: number | null; iowait_max: number | null;
};
type History = { from: string; to: string; step_seconds: number; source: string; points: HistoryPoint[]; disks: Record<string, { t: string; used_percent: number }[]> | null };

const RANGES = [
  { id: "15m", label: "15m", long: "Last 15 minutes" },
  { id: "1h", label: "1h", long: "Last hour" },
  { id: "6h", label: "6h", long: "Last 6 hours" },
  { id: "24h", label: "24h", long: "Last 24 hours" },
  { id: "7d", label: "7d", long: "Last 7 days" },
  { id: "30d", label: "30d", long: "Last 30 days" },
] as const;
type RangeId = (typeof RANGES)[number]["id"];

const C = { blue: "#6ea8fe", green: "#78e0b0", amber: "#f4c27b", red: "#f59aa3", violet: "#b9a2ff" };
const pct = (v: number) => `${v.toFixed(0)}%`;
const pick = (pts: HistoryPoint[], k: keyof HistoryPoint) => pts.map((p) => (p[k] as number | null) ?? null);

export default function ServerMonitoring({ params }: { params: Promise<{ serverId: string }> }) {
  const { serverId } = use(params);
  const live = useLiveMetrics(serverId);
  const [range, setRange] = useState<RangeId>("1h");
  const [history, setHistory] = useState<History | null>(null);
  const [histLoading, setHistLoading] = useState(true);
  const [histError, setHistError] = useState("");

  const loadHistory = useCallback(async (r: RangeId, quiet = false) => {
    if (!quiet) setHistLoading(true);
    setHistError("");
    try {
      setHistory(await api<History>(`/servers/${serverId}/metrics/history?range=${r}`));
    } catch (e) {
      setHistError(e instanceof Error ? e.message : "Unable to load history");
    } finally {
      setHistLoading(false);
    }
  }, [serverId]);

  useEffect(() => { loadHistory(range); }, [range, loadHistory]);

  // Keep short ranges moving: refresh history every 30s while visible.
  useEffect(() => {
    if (range !== "15m" && range !== "1h") return;
    const id = setInterval(() => { if (document.visibilityState === "visible") loadHistory(range, true); }, 30000);
    return () => clearInterval(id);
  }, [range, loadHistory]);

  const pts = history?.points ?? [];
  const times = pts.map((p) => new Date(p.t));
  const longRange = range === "7d" || range === "30d";
  const m = live.metrics?.metrics;
  const cores = m?.system.logical_cores || m?.cpu.cores || live.server?.logical_cores || 0;
  const root = m?.disks.find((d) => d.mount_point === "/") || m?.disks[0];

  return (
    <Shell>
      <main className="content">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
          <TabLink href={`/servers/${serverId}/overview`} className="muted">← Overview</TabLink>
          <button type="button" className="btn secondary touch" onClick={() => { live.refresh(); loadHistory(range); }} disabled={histLoading}>
            <RefreshCw size={13} className={histLoading ? "spin" : ""} style={{ marginRight: 5 }} /> Refresh
          </button>
        </div>

        <div className="page-header">
          <div className="page-header-text">
            <h1 className="page-title wrap-anywhere" style={{ margin: "0 0 6px" }}>Monitoring{live.server ? ` · ${live.server.name}` : ""}</h1>
            <p className="muted" style={{ margin: 0 }}>Live usage and history from the server agent.</p>
          </div>
          <div className="page-header-actions"><StatusPill status={live.status} /></div>
        </div>

        {live.error && (
          <div className="auth-banner error" style={{ margin: "16px 0" }}><AlertCircle size={16} /><span>{live.error}</span></div>
        )}
        <FreshnessBanner live={live} />

        <section className="grid metric-grid" style={{ marginTop: 18 }}>
          <Summary label="CPU" value={m ? `${m.cpu.usage_percent.toFixed(1)}%` : "—"} percent={m?.cpu.usage_percent} sub={m?.cpu.iowait_percent !== undefined ? `IO wait ${m.cpu.iowait_percent.toFixed(1)}%` : undefined} />
          <Summary label="Memory" value={m ? `${m.memory.used_percent.toFixed(1)}%` : "—"} percent={m?.memory.used_percent} />
          <Summary label={`Disk${root ? ` (${root.mount_point})` : ""}`} value={root ? `${root.used_percent.toFixed(1)}%` : "—"} percent={root?.used_percent} />
          <Summary label="Swap" value={m ? (m.swap.total_bytes > 0 ? `${m.swap.used_percent.toFixed(1)}%` : "Not configured") : "—"} percent={m && m.swap.total_bytes > 0 ? m.swap.used_percent : undefined} />
          <Summary label="Network in" value={m?.network.rate_valid ? formatBitsPerSec(m.network.rx_bytes_per_sec) : "—"} />
          <Summary label="Network out" value={m?.network.rate_valid ? formatBitsPerSec(m.network.tx_bytes_per_sec) : "—"} />
          <Summary label="Load (1m)" value={m ? m.system.load1.toFixed(2) : "—"} sub={cores ? `${cores} cores` : undefined} percent={m && cores ? (m.system.load1 / cores) * 100 : undefined} />
        </section>
        <LiveNote live={live} />

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", marginTop: 28 }}>
          <h2 style={{ fontSize: 17, margin: 0 }}>History · {RANGES.find((r) => r.id === range)?.long}</h2>
          <div className="range-tabs" role="tablist" aria-label="Time range">
            {RANGES.map((r) => (
              <button key={r.id} type="button" role="tab" aria-selected={range === r.id} className={range === r.id ? "active" : ""} onClick={() => setRange(r.id)} title={r.long}>
                {r.label}
              </button>
            ))}
          </div>
        </div>
        {histError && <div className="auth-banner error" style={{ margin: "12px 0" }}><AlertCircle size={16} /><span>{histError}</span></div>}
        {history && !histLoading && (
          <p className="muted" style={{ fontSize: 12, margin: "8px 0 0" }}>
            {pts.length} points · {history.step_seconds >= 60 ? `${Math.round(history.step_seconds / 60)}m` : `${history.step_seconds}s`} buckets · {history.source === "rollup_5m" || longRange ? "5-minute rollups" : "raw samples"}
          </p>
        )}

        <div className="chart-grid-2">
          <MetricChart title="CPU & IO wait" times={times} loading={histLoading} longRange={longRange} max={100} format={pct}
            series={[
              { label: "CPU avg", color: C.blue, values: pick(pts, "cpu_avg"), area: true },
              { label: "CPU max", color: C.violet, values: pick(pts, "cpu_max"), dashed: true },
              { label: "IO wait", color: C.amber, values: pick(pts, "iowait_avg") },
            ]} />
          <MetricChart title="Memory & swap" times={times} loading={histLoading} longRange={longRange} max={100} format={pct}
            series={[
              { label: "Memory", color: C.green, values: pick(pts, "memory_avg"), area: true },
              { label: "Swap", color: C.amber, values: pick(pts, "swap_avg") },
            ]} />
          <MetricChart title="Disk usage (fullest filesystem)" times={times} loading={histLoading} longRange={longRange} max={100} format={pct}
            series={[{ label: "Disk max", color: C.red, values: pick(pts, "disk_max"), area: true }]} />
          <MetricChart title="Network traffic" times={times} loading={histLoading} longRange={longRange} format={formatBitsPerSec}
            series={[
              { label: "In (rx)", color: C.blue, values: pick(pts, "rx_bytes_per_sec_avg"), area: true },
              { label: "Out (tx)", color: C.green, values: pick(pts, "tx_bytes_per_sec_avg") },
            ]} />
          <MetricChart title="System load (1m)" times={times} loading={histLoading} longRange={longRange} format={(v) => v.toFixed(1)}
            baseline={cores ? { value: cores, label: `${cores} cores` } : undefined}
            series={[
              { label: "Load avg", color: C.violet, values: pick(pts, "load1_avg"), area: true },
              { label: "Load max", color: C.blue, values: pick(pts, "load1_max"), dashed: true },
            ]} />
        </div>
      </main>
    </Shell>
  );
}

function Summary({ label, value, sub, percent }: { label: string; value: string; sub?: string; percent?: number }) {
  return (
    <div className="card">
      <div className="muted" style={{ fontSize: 12 }}>{label}</div>
      <div className="metric metric-sm wrap-anywhere">{value}</div>
      {percent !== undefined && <UsageBar percent={percent} label={label} />}
      {sub && <div className="muted" style={{ fontSize: 12, marginTop: 6 }}>{sub}</div>}
    </div>
  );
}
