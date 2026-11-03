"use client";

import React, { useMemo, useState } from "react";
import { ServiceAction, ServiceInfo, serviceAction, serviceConfig, serviceList, serviceLogs, serviceStatus } from "../../lib/api";
import { ConfirmDialog, ConfirmSpec, ErrorBanner, LogView, Modal, NoticeBanner, RefreshButton, errMsg, fmtRuntime, pillFor, useAgentData } from "./admin-ui";

// Highlighted when present. Services are always discovered from the server;
// nothing here is assumed to exist.
const KEY_SERVICES = ["postfix", "dovecot", "rspamd", "nginx", "docker", "postgresql", "redis", "redis-server", "ssh", "sshd"];
const isKey = (u: string) => KEY_SERVICES.includes(u.replace(/\.service$/, "").replace(/@.*$/, ""));

const tone = (s: ServiceInfo) => (s.active === "active" ? "ok" : s.active === "failed" ? "bad" : s.active === "activating" || s.active === "reloading" ? "warn" : "idle");
type View = { unit: string; tab: "status" | "config" | "logs" };

export function ServiceManager({ serverId }: { serverId: string }) {
  const { data, loading, error, reload } = useAgentData(() => serviceList(serverId), [serverId]);
  const [q, setQ] = useState("");
  const [state, setState] = useState<"all" | "active" | "inactive" | "failed">("all");
  const [view, setView] = useState<View | null>(null);
  const [confirm, setConfirm] = useState<ConfirmSpec | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (data?.services ?? [])
      .filter((s) => (state === "all" || s.active === state) && (!t || s.unit.toLowerCase().includes(t) || s.description.toLowerCase().includes(t)))
      .sort((a, b) => Number(isKey(b.unit)) - Number(isKey(a.unit)) || a.unit.localeCompare(b.unit));
  }, [data, q, state]);
  const counts = useMemo(() => {
    const s = data?.services ?? [];
    return { active: s.filter((x) => x.active === "active").length, failed: s.filter((x) => x.active === "failed").length, total: s.length };
  }, [data]);

  const act = (unit: string, action: ServiceAction) => {
    const risky = action === "stop" || action === "disable" || action === "restart";
    setConfirm({
      title: `${action[0].toUpperCase() + action.slice(1)} ${unit}?`,
      body: <p style={{ margin: 0 }}>{
        action === "stop" ? "The service will stop and anything depending on it may become unavailable."
        : action === "restart" ? "The service will be briefly unavailable while it restarts."
        : action === "disable" ? "The service will no longer start automatically at boot."
        : action === "enable" ? "The service will start automatically at boot."
        : action === "reload" ? "The service will reload its configuration without a full restart."
        : "The service will be started."}</p>,
      confirmLabel: action[0].toUpperCase() + action.slice(1),
      danger: risky,
      run: async () => {
        const r = await serviceAction(serverId, unit, action);
        reload();
        return `${r.action} ${r.unit}: now ${r.active} (${r.sub}), ${r.enabled} at boot`;
      },
    });
  };

  return (
    <div>
      <NoticeBanner message={notice} onClose={() => setNotice(null)} />
      <ErrorBanner message={error} />
      {data && <section className="grid metric-grid" style={{ marginBottom: 14 }}>
        <div className="card"><div className="muted" style={{ fontSize: 12 }}>Services</div><div className="metric metric-sm">{counts.total}</div></div>
        <div className="card"><div className="muted" style={{ fontSize: 12 }}>Running</div><div className="metric metric-sm">{counts.active}</div></div>
        <div className="card"><div className="muted" style={{ fontSize: 12 }}>Failed</div><div className={`metric metric-sm ${counts.failed ? "danger-text" : ""}`}>{counts.failed}</div></div>
        <div className="card"><div className="muted" style={{ fontSize: 12 }}>Key services found</div><div className="metric metric-sm">{(data.services ?? []).filter((s) => isKey(s.unit)).length}</div></div>
      </section>}
      <div className="admin-toolbar">
        <input className="input" placeholder="Search services" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search services" />
        <select className="input" value={state} onChange={(e) => setState(e.target.value as typeof state)} aria-label="Filter by state">
          <option value="all">All states</option><option value="active">Active</option><option value="inactive">Inactive</option><option value="failed">Failed</option>
        </select>
        <RefreshButton loading={loading} onClick={reload} />
      </div>
      <div className="card">
        {!data && loading ? <p className="muted" style={{ margin: 0 }}>Discovering services…</p> : rows.length === 0 ? <p className="muted" style={{ margin: 0 }}>No services match.</p> : (
          <div className="table-wrap">
            <table className="table table-stack">
              <thead><tr><th>Service</th><th>State</th><th>At boot</th><th>Actions</th></tr></thead>
              <tbody>
                {rows.map((s) => (
                  <tr key={s.unit}>
                    <td data-label="Service">
                      <button type="button" className="admin-sort" onClick={() => setView({ unit: s.unit, tab: "status" })}><strong className="mono wrap-anywhere">{s.unit}</strong></button>
                      {isKey(s.unit) && <span className="pill pill-idle" style={{ marginLeft: 6 }}>key</span>}
                      <div className="muted wrap-anywhere" style={{ fontSize: 11 }}>{s.description}</div>
                    </td>
                    <td data-label="State"><span className={pillFor(tone(s))}>{s.active}</span> <span className="muted" style={{ fontSize: 11 }}>{s.sub}</span></td>
                    <td data-label="At boot">{s.enabled || "—"}</td>
                    <td data-label="Actions">
                      <div className="admin-actions">
                        {s.active === "active"
                          ? <><button type="button" className="btn secondary" onClick={() => act(s.unit, "restart")}>Restart</button>
                              <button type="button" className="btn secondary" onClick={() => act(s.unit, "reload")}>Reload</button>
                              <button type="button" className="btn secondary" onClick={() => act(s.unit, "stop")}>Stop</button></>
                          : <button type="button" className="btn secondary" onClick={() => act(s.unit, "start")}>Start</button>}
                        {s.enabled === "enabled"
                          ? <button type="button" className="btn secondary" onClick={() => act(s.unit, "disable")}>Disable</button>
                          : s.enabled === "disabled" ? <button type="button" className="btn secondary" onClick={() => act(s.unit, "enable")}>Enable</button> : null}
                        <button type="button" className="btn secondary" onClick={() => setView({ unit: s.unit, tab: "logs" })}>Logs</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {view && <ServiceDetail serverId={serverId} view={view} setView={setView} onClose={() => setView(null)} />}
      <ConfirmDialog spec={confirm} onClose={() => setConfirm(null)} onDone={setNotice} />
    </div>
  );
}

const STATUS_KEYS = ["Description", "ActiveState", "SubState", "LoadState", "UnitFileState", "MainPID", "ExecMainStartTimestamp", "MemoryCurrent", "NRestarts", "FragmentPath", "Result"];

function ServiceDetail({ serverId, view, setView, onClose }: { serverId: string; view: View; setView: (v: View) => void; onClose: () => void }) {
  const status = useAgentData(() => (view.tab === "status" ? serviceStatus(serverId, view.unit) : Promise.resolve(null)), [serverId, view.unit, view.tab]);
  const config = useAgentData(() => (view.tab === "config" ? serviceConfig(serverId, view.unit) : Promise.resolve(null)), [serverId, view.unit, view.tab]);
  const [lines, setLines] = useState(200);
  const logs = useAgentData(() => (view.tab === "logs" ? serviceLogs(serverId, view.unit, lines) : Promise.resolve(null)), [serverId, view.unit, view.tab, lines]);
  const cur = view.tab === "status" ? status : view.tab === "config" ? config : logs;
  return (
    <Modal title={view.unit} onClose={onClose} wide>
      <div className="range-tabs admin-tabs">
        {(["status", "config", "logs"] as const).map((t) => <button key={t} type="button" className={view.tab === t ? "active" : ""} onClick={() => setView({ ...view, tab: t })}>{t === "config" ? "Configuration" : t[0].toUpperCase() + t.slice(1)}</button>)}
        {view.tab === "logs" && <select className="input" style={{ width: "auto" }} value={lines} onChange={(e) => setLines(Number(e.target.value))} aria-label="Lines">
          {[100, 200, 500, 1000, 2000].map((n) => <option key={n} value={n}>{n} lines</option>)}
        </select>}
        <RefreshButton loading={cur.loading} onClick={cur.reload} />
      </div>
      {cur.error && <p className="danger-text" style={{ fontSize: 13 }}>{errMsg(new Error(cur.error))}</p>}
      {cur.loading && !cur.data && <p className="muted">Loading…</p>}
      {view.tab === "status" && status.data && (
        <dl className="admin-kv">
          {STATUS_KEYS.filter((k) => status.data!.properties[k]).map((k) => <React.Fragment key={k}><dt>{k}</dt><dd className="mono" style={{ fontSize: 12 }}>{status.data!.properties[k]}</dd></React.Fragment>)}
          {status.data.uptime_seconds !== undefined && <><dt>Uptime</dt><dd>{fmtRuntime(status.data.uptime_seconds)}</dd></>}
        </dl>
      )}
      {view.tab === "config" && config.data && <>
        <pre className="admin-log mono">{config.data.content || "No unit file content."}</pre>
        {config.data.truncated && <p className="fm-hint">Output truncated.</p>}
        <p className="muted" style={{ fontSize: 12, margin: 0 }}>Read-only view of <span className="mono">systemctl cat</span>. Edit unit files from the file manager.</p>
      </>}
      {view.tab === "logs" && logs.data && <LogView lines={logs.data.lines} filename={`${view.unit}.log`} emptyText="No journal entries." />}
    </Modal>
  );
}
