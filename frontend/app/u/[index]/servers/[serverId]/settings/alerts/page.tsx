"use client";

import React, { use, useEffect, useState } from "react";
import { AlertTriangle, BellOff, Loader2, Save } from "lucide-react";
import { ModulePage } from "../../../../../../../components/module-page";
import { ErrorBanner, NoticeBanner, errMsg } from "../../../../../../../components/admin/admin-ui";
import { ServerAlertRulesConfig, getServerAlertRules, saveServerAlertRules, silenceServerAlerts } from "../../../../../../../lib/api";

type NumKey = { [K in keyof ServerAlertRulesConfig]: ServerAlertRulesConfig[K] extends number ? K : never }[keyof ServerAlertRulesConfig];
const GROUPS: { title: string; fields: { key: NumKey; label: string; pct?: boolean; min?: number; max?: number }[] }[] = [
  { title: "CPU", fields: [{ key: "cpu_warning_pct", label: "Warning %", pct: true }, { key: "cpu_critical_pct", label: "Critical %", pct: true }, { key: "cpu_duration_sec", label: "Sustained for (seconds)", min: 0, max: 86400 }] },
  { title: "RAM (Memory)", fields: [{ key: "memory_warning_pct", label: "Warning %", pct: true }, { key: "memory_critical_pct", label: "Critical %", pct: true }] },
  { title: "Storage (Disk)", fields: [{ key: "disk_warning_pct", label: "Warning %", pct: true }, { key: "disk_critical_pct", label: "Critical %", pct: true }, { key: "disk_min_free_gb", label: "Minimum free (GB)", min: 0, max: 100000 }] },
  { title: "Agent Heartbeat", fields: [{ key: "heartbeat_timeout_sec", label: "Offline alert after (seconds)", min: 30, max: 86400 }] },
];
const fmt = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return `${h ? `${h}h ` : ""}${m}m ${String(sec).padStart(2, "0")}s`;
};

export default function AlertThresholdsPage({ params }: { params: Promise<{ serverId: string }> }) {
  const { serverId } = use(params);
  const [rules, setRules] = useState<ServerAlertRulesConfig | null>(null);
  const [services, setServices] = useState("");
  const [saving, setSaving] = useState(false);
  const [silencing, setSilencing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const load = (r: ServerAlertRulesConfig) => { setRules(r); setServices(r.watchdog_services.join(", ")); };
  useEffect(() => { getServerAlertRules(serverId).then(load).catch((e) => setError(errMsg(e))); }, [serverId]);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);

  if (!rules) return <ModulePage serverId={serverId} title="Alert Thresholds"><ErrorBanner message={error} />{!error && <p className="muted">Loading…</p>}</ModulePage>;

  const custom = !rules.inherit_global;
  const remaining = rules.silenced_until ? new Date(rules.silenced_until).getTime() - now : 0;
  const silenced = remaining > 0;

  const silence = async (minutes: number) => {
    setSilencing(true); setError(null);
    try { const r = await silenceServerAlerts(serverId, minutes); setRules((cur) => (cur ? { ...cur, silenced_until: r.silenced_until } : r)); setNotice(minutes ? `Alerts silenced for ${minutes >= 60 ? `${minutes / 60}h` : `${minutes}m`}.` : "Alerts unsilenced."); }
    catch (e) { setError(errMsg(e)); }
    finally { setSilencing(false); }
  };

  const save = async () => {
    setSaving(true); setError(null); setNotice(null);
    try {
      const out = await saveServerAlertRules(serverId, { ...rules, watchdog_services: services.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean) });
      load(out); setNotice("Alert thresholds saved.");
    } catch (e) { setError(errMsg(e)); }
    finally { setSaving(false); }
  };

  return (
    <ModulePage serverId={serverId} title="Alert Thresholds">
      <ErrorBanner message={error} />
      <NoticeBanner message={notice} onClose={() => setNotice(null)} />

      <div className="card" style={{ marginBottom: 16, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", borderColor: silenced ? "#f59e0b" : undefined }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <BellOff size={18} color={silenced ? "#f59e0b" : "#c0c0c0"} />
          <div>
            <div style={{ fontWeight: 600 }}>{silenced ? `Alerts silenced — ${fmt(remaining)} remaining` : "Alerts are active"}</div>
            <div className="muted" style={{ fontSize: 12 }}>Mute alerts during maintenance.</div>
          </div>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {[30, 60, 240].map((m) => (
            <button key={m} type="button" className="btn secondary touch" disabled={silencing} onClick={() => silence(m)}>Silence for {m < 60 ? `${m}m` : `${m / 60}h`}</button>
          ))}
          {silenced && <button type="button" className="btn danger touch" disabled={silencing} onClick={() => silence(0)}>Unsilence</button>}
        </div>
      </div>

      <div className="card" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginBottom: 16 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <AlertTriangle size={18} color="#ef4444" />
          <div style={{ fontWeight: 600 }}>{custom ? "Custom Thresholds for this Server" : "Inherit Global Alert Rules"}</div>
        </div>
        <button type="button" role="switch" aria-checked={custom} aria-label="Use custom thresholds" onClick={() => setRules({ ...rules, inherit_global: custom })}
          style={{ width: 42, height: 24, borderRadius: 99, border: "1px solid #262626", background: custom ? "#2864bd" : "#1f1f1f", position: "relative", cursor: "pointer" }}>
          <span style={{ position: "absolute", top: 2, left: custom ? 20 : 2, width: 18, height: 18, borderRadius: 99, background: "#ffffff", transition: "left .15s" }} />
        </button>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 16, marginBottom: 16, opacity: custom ? 1 : 0.55 }}>
        {GROUPS.map((g) => (
          <div key={g.title} className="card">
            <h2 style={{ fontSize: 16, margin: "0 0 12px" }}>{g.title}</h2>
            {g.fields.map((f) => (
              <label key={f.key} style={{ display: "block", marginBottom: 12 }}>
                <span className="muted" style={{ fontSize: 12 }}>{f.label}</span>
                <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                  {f.pct && <input type="range" min={0} max={100} disabled={!custom} value={rules[f.key]} style={{ flex: 1 }}
                    onChange={(e) => setRules({ ...rules, [f.key]: Number(e.target.value) })} />}
                  <input className="input" type="number" disabled={!custom} min={f.pct ? 0 : f.min} max={f.pct ? 100 : f.max} value={rules[f.key]}
                    style={{ width: f.pct ? 80 : "100%" }} onChange={(e) => setRules({ ...rules, [f.key]: Number(e.target.value) })} />
                </div>
              </label>
            ))}
          </div>
        ))}
      </div>

      <div className="card" style={{ marginBottom: 16, opacity: custom ? 1 : 0.55 }}>
        <h2 style={{ fontSize: 16, margin: "0 0 8px" }}>Critical Service Watchdogs</h2>
        <p className="muted" style={{ fontSize: 12, marginTop: 0 }}>Comma-separated systemd or Docker services to monitor.</p>
        <input className="input" disabled={!custom} placeholder="postgresql, docker, nginx" value={services} onChange={(e) => setServices(e.target.value)} />
      </div>

      <button type="button" className="btn touch" disabled={saving} onClick={save}>
        {saving ? <Loader2 size={13} className="spin" /> : <Save size={13} />} {saving ? "Saving…" : "Save Thresholds"}
      </button>
    </ModulePage>
  );
}
