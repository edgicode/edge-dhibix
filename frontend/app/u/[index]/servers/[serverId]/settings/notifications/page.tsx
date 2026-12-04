"use client";

import React, { use, useEffect, useState } from "react";
import { Bell, Send, Save, Loader2 } from "lucide-react";
import { ModulePage } from "../../../../../../../components/module-page";
import { ErrorBanner, NoticeBanner, errMsg } from "../../../../../../../components/admin/admin-ui";
import {
  ServerChannel, ServerNotificationsConfig, getServerNotifications, saveServerNotifications, testServerNotificationChannel,
} from "../../../../../../../lib/api";

type ChannelType = "telegram" | "discord" | "slack" | "email" | "webhook";
const CHANNELS: { type: ChannelType; label: string; fields: { key: string; label: string; placeholder: string; secret?: boolean }[] }[] = [
  { type: "telegram", label: "Telegram", fields: [
    { key: "bot_token", label: "Bot Token", placeholder: "123456789:AA...", secret: true },
    { key: "chat_id", label: "Chat ID", placeholder: "-1001234567890" }] },
  { type: "discord", label: "Discord", fields: [{ key: "webhook_url", label: "Webhook URL", placeholder: "https://discord.com/api/webhooks/...", secret: true }] },
  { type: "slack", label: "Slack", fields: [{ key: "webhook_url", label: "Webhook URL", placeholder: "https://hooks.slack.com/services/...", secret: true }] },
  { type: "email", label: "Email", fields: [{ key: "emails", label: "Email addresses", placeholder: "ops@example.com, oncall@example.com" }] },
  { type: "webhook", label: "Webhook", fields: [{ key: "webhook_url", label: "Webhook URL", placeholder: "https://example.com/hooks/alerts", secret: true }] },
];
const EVENTS: { key: keyof ServerNotificationsConfig["events"]; label: string }[] = [
  { key: "critical", label: "Critical Incidents" },
  { key: "warning", label: "Warning Alerts" },
  { key: "backups", label: "Backup/Restore Results" },
  { key: "lifecycle", label: "Server Reboot/Power" },
  { key: "reports", label: "Weekly Digest" },
];
type PingState = { state: "idle" | "sending" | "ok" | "bad"; msg?: string };

function Toggle({ on, onChange, disabled, label }: { on: boolean; onChange: (v: boolean) => void; disabled?: boolean; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)}
      style={{ width: 42, height: 24, borderRadius: 99, border: "1px solid #262626", background: on ? "#2864bd" : "#1f1f1f", position: "relative", cursor: disabled ? "not-allowed" : "pointer", opacity: disabled ? 0.5 : 1, flexShrink: 0 }}>
      <span style={{ position: "absolute", top: 2, left: on ? 20 : 2, width: 18, height: 18, borderRadius: 99, background: "#ffffff", transition: "left .15s" }} />
    </button>
  );
}

export default function NotificationsPage({ params }: { params: Promise<{ serverId: string }> }) {
  const { serverId } = use(params);
  const [cfg, setCfg] = useState<ServerNotificationsConfig | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pings, setPings] = useState<Record<string, PingState>>({});

  useEffect(() => {
    getServerNotifications(serverId).then(setCfg).catch((e) => setError(errMsg(e)));
  }, [serverId]);

  if (!cfg) return <ModulePage serverId={serverId} title="Notifications"><ErrorBanner message={error} />{!error && <p className="muted">Loading…</p>}</ModulePage>;

  const custom = !cfg.inherit_global;
  const channel = (t: ChannelType): ServerChannel => cfg.channels.find((c) => c.type === t) ?? { type: t, enabled: false, config: {} };
  const updateChannel = (t: ChannelType, patch: Partial<ServerChannel>) => setCfg((c) => {
    if (!c) return c;
    const cur = c.channels.find((x) => x.type === t) ?? { type: t, enabled: false, config: {} };
    const next = { ...cur, ...patch };
    return { ...c, channels: [...c.channels.filter((x) => x.type !== t), next] };
  });

  const ping = async (t: ChannelType) => {
    setPings((p) => ({ ...p, [t]: { state: "sending" } }));
    try {
      const r = await testServerNotificationChannel(serverId, { ...channel(t), enabled: true });
      setPings((p) => ({ ...p, [t]: { state: "ok", msg: r.message } }));
    } catch (e) {
      setPings((p) => ({ ...p, [t]: { state: "bad", msg: errMsg(e) } }));
    }
  };

  const save = async () => {
    setSaving(true); setError(null); setNotice(null);
    try { setCfg(await saveServerNotifications(serverId, cfg)); setNotice("Notification settings saved."); }
    catch (e) { setError(errMsg(e)); }
    finally { setSaving(false); }
  };

  return (
    <ModulePage serverId={serverId} title="Notifications">
      <ErrorBanner message={error} />
      <NoticeBanner message={notice} onClose={() => setNotice(null)} />

      <div className="card" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginBottom: 16 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <Bell size={18} color="#f59e0b" />
          <div>
            <div style={{ fontWeight: 600 }}>{custom ? "Use Custom Channels for this Server" : "Inherit Global Notification Settings"}</div>
            <div className="muted" style={{ fontSize: 12 }}>{custom ? "Alerts for this server go to the enabled channels below. If none are enabled, global channels are used." : "Custom channels are kept but not used while inheriting."}</div>
          </div>
        </div>
        <Toggle label="Use custom channels" on={custom} onChange={(v) => setCfg({ ...cfg, inherit_global: !v })} />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 16, marginBottom: 16, opacity: custom ? 1 : 0.55 }}>
        {CHANNELS.map((def) => {
          const ch = channel(def.type);
          const p = pings[def.type] ?? { state: "idle" };
          return (
            <div key={def.type} className="card">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
                <h2 style={{ fontSize: 16, margin: 0 }}>{def.label}</h2>
                <Toggle label={`Enable ${def.label}`} disabled={!custom} on={ch.enabled} onChange={(v) => updateChannel(def.type, { enabled: v })} />
              </div>
              {def.fields.map((f) => (
                <label key={f.key} style={{ display: "block", marginBottom: 10 }}>
                  <span className="muted" style={{ fontSize: 12 }}>{f.label}</span>
                  <input className="input" type={f.secret ? "password" : "text"} autoComplete="off" disabled={!custom} placeholder={f.placeholder}
                    value={ch.config[f.key] ?? ""} onChange={(e) => updateChannel(def.type, { config: { ...ch.config, [f.key]: e.target.value } })} />
                </label>
              ))}
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <button type="button" className="btn secondary touch" disabled={!custom || p.state === "sending"} onClick={() => ping(def.type)}>
                  {p.state === "sending" ? <Loader2 size={13} className="spin" /> : <Send size={13} />} Send Test Ping
                </button>
                {p.state === "ok" && <span className="pill">{p.msg}</span>}
                {p.state === "bad" && <span className="pill pill-bad wrap-anywhere">{p.msg}</span>}
              </div>
            </div>
          );
        })}
      </div>

      <div className="card" style={{ marginBottom: 16, opacity: custom ? 1 : 0.55 }}>
        <h2 style={{ fontSize: 16, margin: "0 0 12px" }}>Event Subscriptions</h2>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 10 }}>
          {EVENTS.map((ev) => (
            <label key={ev.key} style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <input type="checkbox" disabled={!custom} checked={cfg.events[ev.key]} onChange={(e) => setCfg({ ...cfg, events: { ...cfg.events, [ev.key]: e.target.checked } })} />
              {ev.label}
            </label>
          ))}
        </div>
      </div>

      <button type="button" className="btn touch" disabled={saving} onClick={save}>
        {saving ? <Loader2 size={13} className="spin" /> : <Save size={13} />} {saving ? "Saving…" : "Save Changes"}
      </button>
    </ModulePage>
  );
}
