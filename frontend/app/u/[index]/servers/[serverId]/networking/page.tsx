"use client";

import React, { use, useEffect, useState } from "react";
import { ModulePage } from "../../../../../../components/module-page";
import { CollectedNote, NoTelemetry, sectionFailed } from "../../../../../../components/telemetry";
import { formatBitsPerSec, formatBytes, formatBytesPerSec, latestMetrics, LatestMetrics } from "../../../../../../lib/api";
import { RefreshCw, AlertCircle } from "lucide-react";
import { NetworkManager } from "../../../../../../components/admin/network-manager";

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
      setError(e instanceof Error ? e.message : "Failed to load networking metrics");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [serverId]);

  if (loading && !l) {
    return (
      <ModulePage serverId={serverId} title="networking">
        <p className="muted">Loading networking metrics...</p>
      </ModulePage>
    );
  }

  if (!l) {
    return (
      <ModulePage serverId={serverId} title="networking">
        {error && (
          <div className="auth-banner error" style={{ marginBottom: 16 }}>
            <AlertCircle size={16} />
            <span>{error}</span>
          </div>
        )}
        <NoTelemetry />
        <div style={{ marginTop: 24 }}><NetworkManager serverId={serverId} /></div>
      </ModulePage>
    );
  }

  const n = l.metrics.network;
  const failed = sectionFailed(l, "network");
  const ifaces = [...n.interfaces].sort((a, b) => Number(!!a.virtual) - Number(!!b.virtual) || a.name.localeCompare(b.name));
  const rate = (v: number) => (n.rate_valid ? formatBitsPerSec(v) : "Measuring…");
  const scope = n.totals_scope === "physical" ? "Physical interfaces only" : n.totals_scope ? "All non-loopback interfaces" : "";

  return (
    <ModulePage serverId={serverId} title="networking">
      <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 12 }}>
        <button
          type="button"
          className="btn secondary touch"
          onClick={loadData}
          disabled={loading}
          title="Refresh networking metrics"
        >
          <RefreshCw size={13} className={loading ? "spin" : ""} style={{ marginRight: 5 }} />
          Refresh
        </button>
      </div>

      {failed && <div className="card" style={{ marginBottom: 14 }}><p className="muted" style={{ margin: 0 }}>Network counters could not be collected this round: {failed}</p></div>}
      <section className="grid metric-grid">
        <div className="card"><div className="muted" style={{ fontSize: 12 }}>Incoming</div><div className="metric metric-sm">{rate(n.rx_bytes_per_sec)}</div>{n.rate_valid && <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>{formatBytesPerSec(n.rx_bytes_per_sec)}</div>}</div>
        <div className="card"><div className="muted" style={{ fontSize: 12 }}>Outgoing</div><div className="metric metric-sm">{rate(n.tx_bytes_per_sec)}</div>{n.rate_valid && <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>{formatBytesPerSec(n.tx_bytes_per_sec)}</div>}</div>
        <div className="card"><div className="muted" style={{ fontSize: 12 }}>Packets in / out</div><div className="metric metric-sm">{n.rate_valid ? `${Math.round(n.rx_packets_per_sec ?? 0)} / ${Math.round(n.tx_packets_per_sec ?? 0)}` : "Measuring…"}</div><div className="muted" style={{ fontSize: 12, marginTop: 4 }}>per second</div></div>
        <div className="card"><div className="muted" style={{ fontSize: 12 }}>Interfaces</div><div className="metric metric-sm">{ifaces.length}</div>{scope && <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>Totals: {scope}</div>}</div>
      </section>
      <h2 className="section-title">Interfaces</h2>
      <div className="card">
        {ifaces.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>No network interfaces were reported.</p>
        ) : (
          <div className="table-wrap">
            <table className="table table-stack">
              <thead><tr><th>Interface</th><th>Addresses</th><th>In</th><th>Out</th><th>Received</th><th>Sent</th><th>Errors</th></tr></thead>
              <tbody>
                {ifaces.map((i) => (
                  <tr key={i.name}>
                    <td data-label="Interface"><strong className="mono wrap-anywhere">{i.name}</strong><div className="muted" style={{ fontSize: 11 }}>{i.up === false ? "down" : "up"}{i.virtual ? " · virtual" : ""}{i.mtu ? ` · MTU ${i.mtu}` : ""}</div></td>
                    <td data-label="Addresses" className="mono wrap-anywhere" style={{ fontSize: 12 }}>{i.addresses?.length ? i.addresses.map((a) => <div key={a}>{a}</div>) : "—"}</td>
                    <td data-label="In">{rate(i.rx_bytes_per_sec)}</td>
                    <td data-label="Out">{rate(i.tx_bytes_per_sec)}</td>
                    <td data-label="Received">{formatBytes(i.rx_bytes)}<div className="muted" style={{ fontSize: 11 }}>{i.rx_packets.toLocaleString()} packets</div></td>
                    <td data-label="Sent">{formatBytes(i.tx_bytes)}<div className="muted" style={{ fontSize: 11 }}>{i.tx_packets.toLocaleString()} packets</div></td>
                    <td data-label="Errors">{i.rx_errors.toLocaleString()} rx · {i.tx_errors.toLocaleString()} tx</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <CollectedNote metrics={l} />
      <div style={{ marginTop: 24 }}><NetworkManager serverId={serverId} /></div>
    </ModulePage>
  );
}
