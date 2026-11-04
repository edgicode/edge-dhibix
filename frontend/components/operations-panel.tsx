"use client";

import React, { useCallback, useEffect, useState } from "react";
import { ServerCapabilities, createOperation, fetchServerCapabilities } from "../lib/api";
import { RefreshCw, Play } from "lucide-react";

function list(items?: string[] | null): string {
  return items && items.length ? items.join(", ") : "None reported";
}

function when(iso?: string | null): string {
  if (!iso) return "Never";
  const d = new Date(iso);
  return isNaN(d.getTime()) ? "Unknown" : d.toLocaleString();
}

export function OperationsPanel({ serverId }: { serverId: string }) {
  const [caps, setCaps] = useState<ServerCapabilities | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const c = await fetchServerCapabilities(serverId);
      setCaps(c);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load operations");
    }
  }, [serverId]);

  useEffect(() => {
    load();
  }, [load]);

  async function act(key: string, fn: () => Promise<unknown>) {
    setBusy(key);
    try {
      await fn();
      setError(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Request failed");
    } finally {
      setBusy(null);
    }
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
    </section>
  );
}
