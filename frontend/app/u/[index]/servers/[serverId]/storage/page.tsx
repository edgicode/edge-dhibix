"use client";

import React, { use, useEffect, useState } from "react";
import { ModulePage } from "../../../../../../components/module-page";
import { CollectedNote, NoTelemetry, UsageBar, sectionFailed } from "../../../../../../components/telemetry";
import { formatBytes, latestMetrics, LatestMetrics } from "../../../../../../lib/api";
import { RefreshCw, AlertCircle } from "lucide-react";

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
      setError(e instanceof Error ? e.message : "Failed to load storage metrics");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [serverId]);

  if (loading && !l) {
    return (
      <ModulePage serverId={serverId} title="storage">
        <p className="muted">Loading storage metrics...</p>
      </ModulePage>
    );
  }

  if (!l) {
    return (
      <ModulePage serverId={serverId} title="storage">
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

  const m = l.metrics;
  const failed = sectionFailed(l, "disk");
  const disks = [...m.disks].sort((a, b) => a.mount_point.localeCompare(b.mount_point));
  const total = disks.reduce((n, d) => n + d.total_bytes, 0);
  const used = disks.reduce((n, d) => n + d.used_bytes, 0);
  const avail = disks.reduce((n, d) => n + d.available_bytes, 0);

  return (
    <ModulePage serverId={serverId} title="storage">
      <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 12 }}>
        <button
          type="button"
          className="btn secondary touch"
          onClick={loadData}
          disabled={loading}
          title="Refresh storage metrics"
        >
          <RefreshCw size={13} className={loading ? "spin" : ""} style={{ marginRight: 5 }} />
          Refresh
        </button>
      </div>

      {failed && <div className="card" style={{ marginBottom: 14 }}><p className="muted" style={{ margin: 0 }}>Disk usage could not be collected this round: {failed}</p></div>}
      <section className="grid metric-grid">
        <div className="card"><div className="muted" style={{ fontSize: 12 }}>Filesystems</div><div className="metric metric-sm">{disks.length}</div></div>
        <div className="card"><div className="muted" style={{ fontSize: 12 }}>Total capacity</div><div className="metric metric-sm">{formatBytes(total)}</div></div>
        <div className="card"><div className="muted" style={{ fontSize: 12 }}>Used</div><div className="metric metric-sm">{formatBytes(used)}</div></div>
        <div className="card"><div className="muted" style={{ fontSize: 12 }}>Available</div><div className="metric metric-sm">{formatBytes(avail)}</div></div>
      </section>
      <h2 className="section-title">Mounted filesystems</h2>
      <div className="card">
        {disks.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>No disk-backed filesystems were reported.</p>
        ) : (
          <div className="table-wrap">
            <table className="table table-stack">
              <thead><tr><th>Mount</th><th>Device</th><th>Type</th><th>Size</th><th>Used</th><th>Available</th><th>Usage</th></tr></thead>
              <tbody>
                {disks.map((d) => (
                  <tr key={d.mount_point}>
                    <td data-label="Mount" className="mono wrap-anywhere">{d.mount_point}</td>
                    <td data-label="Device" className="mono wrap-anywhere">{d.device || "—"}</td>
                    <td data-label="Type">{d.fs_type || "—"}</td>
                    <td data-label="Size">{formatBytes(d.total_bytes)}</td>
                    <td data-label="Used">{formatBytes(d.used_bytes)}</td>
                    <td data-label="Available">{formatBytes(d.available_bytes)}</td>
                    <td data-label="Usage" style={{ minWidth: 110 }}>{d.used_percent.toFixed(1)}%<UsageBar percent={d.used_percent} label={`${d.mount_point} usage`} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <CollectedNote metrics={l} />
    </ModulePage>
  );
}
