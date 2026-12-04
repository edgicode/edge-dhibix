"use client";

import React, { use, useEffect, useState } from "react";
import { ModulePage } from "../../../../../../components/module-page";
import { CollectedNote, NoTelemetry, UsageBar, sectionFailed } from "../../../../../../components/telemetry";
import { formatBytes, formatDuration, latestMetrics, LatestMetrics } from "../../../../../../lib/api";
import { RefreshCw, AlertCircle } from "lucide-react";

const pct = (v?: number) => (v === undefined ? "—" : `${v.toFixed(1)}%`);

export default function Page({ params }: { params: Promise<{ serverId: string }> }) {
  const { serverId } = use(params);
  const [l, setMetrics] = useState<LatestMetrics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadData = async () => {
    setLoading(true);
    setError("");
    try {
      const data = await latestMetrics(serverId);
      setMetrics(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load health metrics");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [serverId]);

  if (loading && !l) {
    return (
      <ModulePage serverId={serverId} title="health">
        <p className="muted">Loading system health metrics...</p>
      </ModulePage>
    );
  }

  if (!l) {
    return (
      <ModulePage serverId={serverId} title="health">
        {error && (
          <div className="auth-banner error" style={{ marginBottom: 16 }}>
            <AlertCircle size={16} />
            <span>{error}</span>
          </div>
        )}
        <NoTelemetry />
      </ModulePage>
    );
  }

  const { cpu, memory: mem, swap, system: sys } = l.metrics;
  const cpuFailed = sectionFailed(l, "cpu");
  const memFailed = sectionFailed(l, "memory");
  const cores = sys.logical_cores || cpu.cores;
  const loadRatio = cores ? (sys.load1 / cores) * 100 : 0;

  return (
    <ModulePage serverId={serverId} title="health">
      <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 12 }}>
        <button
          type="button"
          className="btn secondary touch"
          onClick={loadData}
          disabled={loading}
          title="Refresh health metrics"
        >
          <RefreshCw size={13} className={loading ? "spin" : ""} style={{ marginRight: 5 }} />
          Refresh
        </button>
      </div>

      <section className="grid metric-grid">
        <div className="card">
          <div className="muted" style={{ fontSize: 12 }}>CPU</div>
          <div className="metric metric-sm">{cpuFailed ? "Unavailable" : pct(cpu.usage_percent)}</div>
          {!cpuFailed && <UsageBar percent={cpu.usage_percent} label="CPU utilization" />}
          <div className="muted" style={{ fontSize: 12, marginTop: 6 }}>{cpuFailed ?? `${cores} logical cores`}</div>
        </div>
        <div className="card">
          <div className="muted" style={{ fontSize: 12 }}>Memory</div>
          <div className="metric metric-sm">{memFailed ? "Unavailable" : pct(mem.used_percent)}</div>
          {!memFailed && <UsageBar percent={mem.used_percent} label="Memory utilization" />}
          <div className="muted" style={{ fontSize: 12, marginTop: 6 }}>{formatBytes(mem.used_bytes)} of {formatBytes(mem.total_bytes)}</div>
        </div>
        <div className="card">
          <div className="muted" style={{ fontSize: 12 }}>Swap</div>
          <div className="metric metric-sm">{swap.total_bytes > 0 ? pct(swap.used_percent) : "Not configured"}</div>
          {swap.total_bytes > 0 && <UsageBar percent={swap.used_percent} label="Swap utilization" />}
          {swap.total_bytes > 0 && <div className="muted" style={{ fontSize: 12, marginTop: 6 }}>{formatBytes(swap.used_bytes)} of {formatBytes(swap.total_bytes)}</div>}
        </div>
        <div className="card">
          <div className="muted" style={{ fontSize: 12 }}>Load (1m)</div>
          <div className="metric metric-sm">{sys.load1.toFixed(2)}</div>
          {cores > 0 && <UsageBar percent={loadRatio} label="Load relative to cores" />}
          <div className="muted" style={{ fontSize: 12, marginTop: 6 }}>{cores ? `${loadRatio.toFixed(0)}% of ${cores} cores` : ""}</div>
        </div>
      </section>

      <h2 className="section-title">CPU</h2>
      <div className="card">
        <dl className="kv">
          <dt>Model</dt><dd>{sys.cpu_model || "—"}</dd>
          <dt>User</dt><dd>{pct(cpu.user_percent)}</dd>
          <dt>System</dt><dd>{pct(cpu.system_percent)}</dd>
          <dt>I/O wait</dt><dd>{pct(cpu.iowait_percent)}</dd>
          <dt>Steal</dt><dd>{pct(cpu.steal_percent)}</dd>
          <dt>Idle</dt><dd>{pct(cpu.idle_percent)}</dd>
          {cpu.sample_seconds ? <><dt>Sample window</dt><dd>{cpu.sample_seconds.toFixed(1)} s</dd></> : null}
        </dl>
        {cpu.per_core_percent && cpu.per_core_percent.length > 0 && (
          <>
            <div className="muted" style={{ fontSize: 12, margin: "16px 0 8px" }}>Per core</div>
            <div className="core-grid">
              {cpu.per_core_percent.map((v, i) => (
                <div key={i} style={{ fontSize: 12 }}>
                  <span className="muted">cpu{i}</span> {v.toFixed(0)}%
                  <UsageBar percent={v} label={`Core ${i} utilization`} />
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      <h2 className="section-title">Memory</h2>
      <div className="card">
        <dl className="kv">
          <dt>Total</dt><dd>{formatBytes(mem.total_bytes)}</dd>
          <dt>Used</dt><dd>{formatBytes(mem.used_bytes)} <span className="muted">(total − available)</span></dd>
          <dt>Available</dt><dd>{formatBytes(mem.available_bytes)}</dd>
          <dt>Free</dt><dd>{formatBytes(mem.free_bytes)}</dd>
          <dt>Cached</dt><dd>{formatBytes(mem.cached_bytes)}</dd>
          <dt>Buffers</dt><dd>{formatBytes(mem.buffers_bytes)}</dd>
          <dt>Swap total</dt><dd>{formatBytes(swap.total_bytes)}</dd>
          <dt>Swap used</dt><dd>{formatBytes(swap.used_bytes)}</dd>
          <dt>Swap available</dt><dd>{formatBytes(swap.available_bytes)}</dd>
        </dl>
      </div>

      <h2 className="section-title">System</h2>
      <div className="card">
        <dl className="kv">
          <dt>Hostname</dt><dd>{sys.hostname || "—"}</dd>
          <dt>Operating system</dt><dd>{sys.os || "—"}</dd>
          <dt>Kernel</dt><dd>{sys.kernel || "—"}</dd>
          <dt>Architecture</dt><dd>{sys.arch || "—"}</dd>
          <dt>Load average</dt><dd>{sys.load1.toFixed(2)} · {sys.load5.toFixed(2)} · {sys.load15.toFixed(2)}</dd>
          <dt>Uptime</dt><dd>{formatDuration(sys.uptime_seconds)}</dd>
          <dt>Boot time</dt><dd>{sys.boot_time ? new Date(sys.boot_time * 1000).toLocaleString() : "—"}</dd>
          <dt>Agent version</dt><dd>{l.agent_version || "—"}</dd>
        </dl>
      </div>
      <CollectedNote metrics={l} />
    </ModulePage>
  );
}
