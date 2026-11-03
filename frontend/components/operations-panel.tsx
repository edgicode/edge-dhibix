"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Play, RefreshCw, X, RotateCcw, ChevronDown, ChevronRight } from "lucide-react";
import {
  Operation, OperationEvent, ServerCapabilities, cancelOperation, createOperation, fetchOperation,
  fetchServerCapabilities, fetchServerOperations, isActiveOperation, operationTone, retryOperation,
} from "../lib/api";

const list = (l?: string[] | null) => (l && l.length ? l.join(", ") : "None detected");
const when = (iso?: string) => (iso ? new Date(iso).toLocaleString() : "Never");
const pillClass = (s: string) => { const t = operationTone(s); return t === "ok" ? "pill" : `pill pill-${t}`; };

function duration(op: Operation): string {
  const start = op.started_at || op.dispatched_at;
  if (!start) return "—";
  const end = op.completed_at ? new Date(op.completed_at) : new Date();
  const s = Math.max(0, Math.round((end.getTime() - new Date(start).getTime()) / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
}

/** Agent capabilities plus on-demand operations with live status. */
export function OperationsPanel({ serverId }: { serverId: string }) {
  const [caps, setCaps] = useState<ServerCapabilities | null>(null);
  const [ops, setOps] = useState<Operation[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [detail, setDetail] = useState<{ operation: Operation; events: OperationEvent[] } | null>(null);

  const load = useCallback(async () => {
    try {
      const [c, o] = await Promise.all([fetchServerCapabilities(serverId), fetchServerOperations(serverId, { limit: 20 })]);
      setCaps(c); setOps(o.operations); setError(null);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not load operations"); }
  }, [serverId]);

  useEffect(() => { load(); }, [load]);

  const anyActive = ops.some((o) => isActiveOperation(o.status));
  useEffect(() => {
    if (!anyActive) return;
    const t = setInterval(load, 2000);
    return () => clearInterval(t);
  }, [anyActive, load]);

  useEffect(() => {
    if (!open) { setDetail(null); return; }
    let stop = false;
    const get = () => fetchOperation(serverId, open).then((d) => { if (!stop) setDetail(d); }).catch(() => {});
    get();
    const t = setInterval(get, 2000);
    return () => { stop = true; clearInterval(t); };
  }, [open, serverId]);

  async function act(key: string, fn: () => Promise<unknown>) {
    setBusy(key);
    try { await fn(); setError(null); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : "Request failed"); }
    finally { setBusy(null); }
  }

  const run = (type: string, destructive: boolean) => {
    if (destructive && !window.confirm(`Run ${type}? This operation is destructive.`)) return;
    act(type, () => createOperation(serverId, { type, confirm: destructive }, crypto.randomUUID()));
  };

  const c = caps?.capabilities;
  const h = c?.host;

  return (
    <section className="card" style={{ marginTop: 24 }} aria-labelledby="ops-title">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
        <h2 id="ops-title" style={{ fontSize: 15, margin: 0 }}>Agent &amp; operations</h2>
        <button type="button" className="btn secondary touch" onClick={load} title="Refresh operations">
          <RefreshCw size={13} style={{ marginRight: 5 }} />Refresh
        </button>
      </div>

      {error && <div className="auth-banner error" style={{ marginBottom: 12 }}><span>{error}</span></div>}

      {!caps ? <p className="muted">Loading agent capabilities…</p> : (
        <>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
            {caps.agent_disconnected ? <span className="pill pill-bad">Credential revoked</span>
              : c ? <span className="pill">Protocol v{c.protocol_version}</span>
              : <span className="pill pill-idle">Not connected to operations channel</span>}
            {c && <span className="pill pill-idle">Agent {c.agent_version}</span>}
            {c?.running_as_root && <span className="pill pill-warn">Running as root</span>}
            {c && <span className={c.privileged_helper ? "pill" : "pill pill-idle"}>{c.privileged_helper ? "Privileged helper installed" : "No privileged helper"}</span>}
          </div>
          {h && (
            <dl style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "10px 24px", margin: "0 0 16px" }}>
              {([
                ["Operating system", h.os_pretty_name || h.os_id || "Unknown"],
                ["OS family", h.os_family || "Unknown"],
                ["Architecture", h.arch || "Unknown"],
                ["Init system", h.init_system || "Unknown"],
                ["Package managers", list(h.package_managers)],
                ["Firewalls", list(h.firewalls)],
                ["Container runtimes", list(h.container_runtimes)],
                ["Tools", list(h.tools)],
                ["Last poll", when(caps.last_poll_at)],
                ["Capabilities detected", when(caps.capabilities_updated_at)],
              ] as [string, string][]).map(([k, v]) => (
                <div key={k} style={{ minWidth: 0 }}>
                  <dt className="muted" style={{ fontSize: 12 }}>{k}</dt>
                  <dd className="wrap-anywhere" style={{ margin: "2px 0 0", fontSize: 14 }}>{v}</dd>
                </div>
              ))}
            </dl>
          )}

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
            {caps.available.map((t) => (
              <button key={t.type} type="button" className="btn touch" disabled={busy !== null} title={t.description}
                onClick={() => run(t.type, t.destructive)}>
                <Play size={13} style={{ marginRight: 5 }} />{busy === t.type ? "Queuing…" : t.title}
              </button>
            ))}
          </div>
          {caps.unavailable.length > 0 && (
            <ul className="muted" style={{ fontSize: 12, margin: "0 0 16px", paddingLeft: 18 }}>
              {caps.unavailable.map((t) => <li key={t.type}>{t.title}: {t.reason}</li>)}
            </ul>
          )}
        </>
      )}

      <div className="table-wrap">
        <table className="table">
          <thead><tr><th></th><th>Operation</th><th>Status</th><th>Requested</th><th>By</th><th>Duration</th><th></th></tr></thead>
          <tbody>
            {ops.length === 0 && <tr><td colSpan={7} className="muted">No operations yet.</td></tr>}
            {ops.map((o) => (
              <React.Fragment key={o.id}>
                <tr>
                  <td><button type="button" className="btn secondary" style={{ padding: "4px 6px" }} aria-label="Show details" onClick={() => setOpen(open === o.id ? null : o.id)}>
                    {open === o.id ? <ChevronDown size={13} /> : <ChevronRight size={13} />}</button></td>
                  <td>{o.type}{o.attempt > 1 && <span className="muted"> · attempt {o.attempt}</span>}</td>
                  <td><span className={pillClass(o.status)}>{o.status.replace("_", " ")}{o.status === "running" ? ` ${o.progress}%` : ""}</span></td>
                  <td>{new Date(o.created_at).toLocaleString()}</td>
                  <td className="wrap-anywhere">{o.requested_by}</td>
                  <td>{duration(o)}</td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    {isActiveOperation(o.status) && !o.cancel_requested_at && (
                      <button type="button" className="btn secondary" disabled={busy !== null} onClick={() => act(`c-${o.id}`, () => cancelOperation(serverId, o.id))}>
                        <X size={12} style={{ marginRight: 4 }} />Cancel</button>)}
                    {["failed", "cancelled", "timed_out"].includes(o.status) && (
                      <button type="button" className="btn secondary" disabled={busy !== null} onClick={() => act(`r-${o.id}`, () => retryOperation(serverId, o.id))}>
                        <RotateCcw size={12} style={{ marginRight: 4 }} />Retry</button>)}
                  </td>
                </tr>
                {open === o.id && (
                  <tr><td colSpan={7}>
                    {!detail || detail.operation.id !== o.id ? <p className="muted">Loading…</p> : (
                      <div style={{ display: "grid", gap: 10 }}>
                        {detail.operation.error && <div className="auth-banner error"><span>{detail.operation.error}</span></div>}
                        {detail.operation.output_summary && <pre className="wrap-anywhere" style={{ whiteSpace: "pre-wrap", margin: 0, fontSize: 12 }}>{detail.operation.output_summary}</pre>}
                        <ol style={{ margin: 0, paddingLeft: 18, fontSize: 12 }}>
                          {detail.events.map((e) => (
                            <li key={e.id}><span className="muted">{new Date(e.created_at).toLocaleTimeString()}</span> · {e.kind}{e.status ? ` → ${e.status}` : ""}{e.progress != null ? ` (${e.progress}%)` : ""}{e.message ? ` — ${e.message}` : ""} <span className="muted">[{e.actor}]</span></li>
                          ))}
                        </ol>
                      </div>
                    )}
                  </td></tr>
                )}
              </React.Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
