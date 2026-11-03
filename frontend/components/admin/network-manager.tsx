"use client";

import React, { useMemo, useState } from "react";
import { NetCheckResult, netCheck, netInfo } from "../../lib/api";
import { ErrorBanner, RefreshButton, Tabs, errMsg, pillFor, useAgentData } from "./admin-ui";

type Tab = "ports" | "routes" | "check";
const TABS: { key: Tab; label: string }[] = [
  { key: "ports", label: "Listening ports" }, { key: "routes", label: "Routes & DNS" }, { key: "check", label: "Connectivity test" },
];

// Server-side network administration: listening sockets with owning
// processes, routing table, resolvers and an outbound connectivity tester.
export function NetworkManager({ serverId }: { serverId: string }) {
  const { data, loading, error, reload } = useAgentData(() => netInfo(serverId), [serverId]);
  const [tab, setTab] = useState<Tab>("ports");
  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
        <h2 className="section-title" style={{ margin: 0, marginRight: "auto" }}>Network administration</h2>
        {tab !== "check" && <RefreshButton loading={loading} onClick={reload} />}
      </div>
      {data && <p className="muted" style={{ fontSize: 12, margin: "0 0 10px" }}>
        Host <strong className="mono">{data.hostname}</strong>
        {data.container_namespace && " · the agent runs inside a container network namespace, so results reflect the container's view"}
      </p>}
      <Tabs tabs={TABS} value={tab} onChange={setTab} />
      {tab !== "check" && <ErrorBanner message={error} />}
      {tab === "ports" && <Ports data={data} loading={loading} />}
      {tab === "routes" && <Routes data={data} loading={loading} />}
      {tab === "check" && <Check serverId={serverId} />}
    </div>
  );
}

type Info = Awaited<ReturnType<typeof netInfo>> | null;

function Ports({ data, loading }: { data: Info; loading: boolean }) {
  const [q, setQ] = useState("");
  const [proto, setProto] = useState("");
  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    return [...(data?.listening ?? [])]
      .filter((s) => (!proto || s.proto.startsWith(proto)) && (!t || String(s.port) === t || s.address.includes(t) || (s.process ?? "").toLowerCase().includes(t) || String(s.pid ?? "") === t))
      .sort((a, b) => a.port - b.port || a.proto.localeCompare(b.proto));
  }, [data, q, proto]);
  const exposed = (addr: string) => addr === "0.0.0.0" || addr === "::" || addr === "*";
  const local = (addr: string) => addr.startsWith("127.") || addr === "::1";
  return (
    <div>
      <div className="admin-toolbar">
        <input className="input" placeholder="Search by port, address or process" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search ports" />
        <select className="input" value={proto} onChange={(e) => setProto(e.target.value)} aria-label="Protocol">
          <option value="">TCP and UDP</option><option value="tcp">TCP</option><option value="udp">UDP</option>
        </select>
      </div>
      <div className="card">
        {!data && loading ? <p className="muted" style={{ margin: 0 }}>Loading sockets…</p> : rows.length === 0 ? <p className="muted" style={{ margin: 0 }}>No listening sockets match.</p> : (
          <div className="table-wrap">
            <table className="table table-stack">
              <thead><tr><th>Port</th><th>Protocol</th><th>Address</th><th>Exposure</th><th>Process</th></tr></thead>
              <tbody>{rows.map((s, i) => (
                <tr key={`${s.proto}-${s.address}-${s.port}-${i}`}>
                  <td data-label="Port" className="mono"><strong>{s.port}</strong></td>
                  <td data-label="Protocol">{s.proto}</td>
                  <td data-label="Address" className="mono wrap-anywhere" style={{ fontSize: 12 }}>{s.address}</td>
                  <td data-label="Exposure">{exposed(s.address) ? <span className={pillFor("warn")}>all interfaces</span> : local(s.address) ? <span className={pillFor("ok")}>local only</span> : <span className={pillFor("idle")}>specific</span>}</td>
                  <td data-label="Process">{s.process ? <><strong>{s.process}</strong>{s.pid ? <span className="muted mono" style={{ fontSize: 11 }}> · PID {s.pid}</span> : null}</> : <span className="muted">unknown</span>}</td>
                </tr>))}
              </tbody>
            </table>
          </div>
        )}
        {data && data.listening === null && <p className="fm-hint" style={{ marginTop: 8 }}>Listening sockets could not be read on this server.</p>}
        {data?.listening?.some((s) => !s.process) && <p className="muted" style={{ fontSize: 12, margin: "8px 0 0" }}>Processes are shown only when the agent may read their file descriptors.</p>}
      </div>
    </div>
  );
}

function Routes({ data, loading }: { data: Info; loading: boolean }) {
  if (!data) return <div className="card"><p className="muted" style={{ margin: 0 }}>{loading ? "Loading routes…" : "No data."}</p></div>;
  const routes = [...data.routes].sort((a, b) => Number(b.default) - Number(a.default) || a.metric - b.metric);
  return (
    <div>
      <div className="card" style={{ marginBottom: 14 }}>
        <h3 style={{ marginTop: 0, fontSize: 14 }}>DNS resolvers</h3>
        <dl className="admin-kv">
          <dt>Nameservers</dt><dd className="mono">{data.dns.servers.length ? data.dns.servers.join(", ") : "—"}</dd>
          <dt>Search domains</dt><dd className="mono">{data.dns.search.length ? data.dns.search.join(", ") : "—"}</dd>
        </dl>
      </div>
      <div className="card">
        <h3 style={{ marginTop: 0, fontSize: 14 }}>Routing table</h3>
        {routes.length === 0 ? <p className="muted" style={{ margin: 0 }}>No routes reported.</p> : (
          <div className="table-wrap">
            <table className="table table-stack">
              <thead><tr><th>Destination</th><th>Gateway</th><th>Mask</th><th>Interface</th><th>Metric</th></tr></thead>
              <tbody>{routes.map((r, i) => (
                <tr key={`${r.iface}-${r.destination}-${i}`}>
                  <td data-label="Destination" className="mono">{r.default ? <><strong>default</strong> <span className="pill" style={{ marginLeft: 4 }}>default</span></> : r.destination}</td>
                  <td data-label="Gateway" className="mono">{r.gateway && r.gateway !== "0.0.0.0" ? r.gateway : "on-link"}</td>
                  <td data-label="Mask" className="mono">{r.mask}</td>
                  <td data-label="Interface" className="mono">{r.iface}</td>
                  <td data-label="Metric">{r.metric}</td>
                </tr>))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

const PRESETS: { label: string; host: string; port?: number }[] = [
  { label: "Internet (1.1.1.1:443)", host: "1.1.1.1", port: 443 },
  { label: "DNS (google.com)", host: "google.com" },
  { label: "Outbound SMTP (gmail:25)", host: "gmail-smtp-in.l.google.com", port: 25 },
];

function Check({ serverId }: { serverId: string }) {
  const [host, setHost] = useState("");
  const [port, setPort] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<(NetCheckResult & { at: number })[]>([]);

  const run = async (h: string, p?: number) => {
    setBusy(true); setError(null);
    try { const r = await netCheck(serverId, h, p); setHistory((x) => [{ ...r, at: Date.now() }, ...x].slice(0, 20)); }
    catch (err) { setError(errMsg(err)); }
    finally { setBusy(false); }
  };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const h = host.trim();
    if (!h) { setError("Enter a host name or IP address."); return; }
    let p: number | undefined;
    if (port.trim()) {
      p = Number(port);
      if (!Number.isInteger(p) || p < 1 || p > 65535) { setError("Port must be between 1 and 65535."); return; }
    }
    run(h, p);
  };

  return (
    <div>
      <form className="card fm-form" onSubmit={submit} style={{ marginBottom: 14 }}>
        <div className="admin-toolbar" style={{ margin: 0 }}>
          <input className="input mono" placeholder="Host or IP, e.g. db.internal" value={host} maxLength={253} onChange={(e) => setHost(e.target.value)} aria-label="Host" />
          <input className="input mono" style={{ flex: "0 1 120px" }} placeholder="Port (optional)" inputMode="numeric" value={port} onChange={(e) => setPort(e.target.value.replace(/\D/g, ""))} aria-label="Port" />
          <button type="submit" className="btn touch" disabled={busy}>{busy ? "Testing…" : "Test from server"}</button>
        </div>
        <div className="admin-actions">
          {PRESETS.map((p) => <button key={p.label} type="button" className="btn secondary" disabled={busy} onClick={() => { setHost(p.host); setPort(p.port ? String(p.port) : ""); run(p.host, p.port); }}>{p.label}</button>)}
        </div>
        <p className="muted" style={{ fontSize: 12, margin: 0 }}>Runs on the server itself: resolves the name and, when a port is given, opens and immediately closes a TCP connection.</p>
      </form>
      <ErrorBanner message={error} />
      {history.length > 0 && (
        <div className="card">
          <div className="table-wrap">
            <table className="table table-stack">
              <thead><tr><th>Target</th><th>DNS</th><th>TCP</th><th>When</th></tr></thead>
              <tbody>{history.map((r) => (
                <tr key={r.at}>
                  <td data-label="Target" className="mono wrap-anywhere">{r.host}{r.port ? `:${r.port}` : ""}</td>
                  <td data-label="DNS">
                    {r.resolved ? <><span className={pillFor("ok")}>resolved</span>{r.dns_ms !== undefined && <span className="muted" style={{ fontSize: 11 }}> {r.dns_ms.toFixed(0)} ms</span>}
                      <div className="mono muted" style={{ fontSize: 11 }}>{r.addresses?.join(", ")}</div></>
                      : <><span className={pillFor("bad")}>failed</span><div className="muted wrap-anywhere" style={{ fontSize: 11 }}>{r.dns_error}</div></>}
                  </td>
                  <td data-label="TCP">
                    {r.port === undefined ? <span className="muted">not tested</span>
                      : r.reachable ? <><span className={pillFor("ok")}>open</span>{r.connect_ms !== undefined && <span className="muted" style={{ fontSize: 11 }}> {r.connect_ms.toFixed(0)} ms</span>}</>
                      : <><span className={pillFor("bad")}>unreachable</span><div className="muted wrap-anywhere" style={{ fontSize: 11 }}>{r.connect_error}</div></>}
                  </td>
                  <td data-label="When">{new Date(r.at).toLocaleTimeString()}</td>
                </tr>))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
