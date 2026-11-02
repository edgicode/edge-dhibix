import { ModulePage } from "../../../../components/module-page";
import { CollectedNote, NoTelemetry, sectionFailed } from "../../../../components/telemetry";
import { formatBitsPerSec, formatBytes, formatBytesPerSec, latestMetrics } from "../../../../lib/api";

export const dynamic = "force-dynamic";

// Throughput is computed by the agent from /proc/net/dev counter differences
// between consecutive samples; counters are cumulative since boot.
export default async function Page({ params }: { params: Promise<{ serverId: string }> }) {
  const { serverId } = await params;
  const l = await latestMetrics(serverId);
  if (!l) return <ModulePage serverId={serverId} title="networking"><NoTelemetry /></ModulePage>;
  const n = l.metrics.network;
  const failed = sectionFailed(l, "network");
  const ifaces = [...n.interfaces].sort((a, b) => Number(!!a.virtual) - Number(!!b.virtual) || a.name.localeCompare(b.name));
  const rate = (v: number) => (n.rate_valid ? formatBitsPerSec(v) : "Measuring…");
  const scope = n.totals_scope === "physical" ? "Physical interfaces only" : n.totals_scope ? "All non-loopback interfaces" : "";
  return (
    <ModulePage serverId={serverId} title="networking">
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
    </ModulePage>
  );
}
