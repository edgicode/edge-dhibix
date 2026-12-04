"use client";

import React, { useEffect, useState } from "react";
import { useTabRouter } from "../tab-link";
import {
  RebootEvent, SERVER_RESTRICTIONS, ServerSettings, cancelPower, deleteServer, disconnectAgent, fetchPowerEvents, fetchServerSettings, isActivePower,
  requestPower, updateServerSettings,
} from "../../lib/api";
import { ConfirmDialog, ConfirmSpec, ErrorBanner, Modal, NoticeBanner, errMsg, pillFor, useAgentData } from "./admin-ui";

const eventTone = (s: string) => (s === "completed" ? "ok" : s === "failed" || s === "timed_out" ? "bad" : isActivePower(s) ? "warn" : "idle");
const split = (s: string) => s.split(/[\s,]+/).map((t) => t.trim()).filter(Boolean);

export function SettingsManager({ serverId }: { serverId: string }) {
  const settings = useAgentData(() => fetchServerSettings(serverId), [serverId]);
  const power = useAgentData(() => fetchPowerEvents(serverId), [serverId]);
  const [form, setForm] = useState<ServerSettings | null>(null);
  const [tags, setTags] = useState("");
  const [lists, setLists] = useState({ extra_ips: "", file_roots: "" });
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<ConfirmSpec | null>(null);
  const [powerDlg, setPowerDlg] = useState<"reboot" | "shutdown" | null>(null);
  const router = useTabRouter();

  useEffect(() => {
    if (settings.data) {
      setForm(settings.data);
      setTags(settings.data.tags.join(", "));
      setLists({
        extra_ips: (settings.data.extra_ips ?? []).join(", "),
        file_roots: (settings.data.file_roots ?? []).join(", "),
      });
    }
  }, [settings.data]);

  const set = <K extends keyof ServerSettings>(k: K, v: ServerSettings[K]) =>
    setForm((f) => (f ? { ...f, [k]: v } : f));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    setSaving(true);
    setError(null);
    try {
      const out = await updateServerSettings(serverId, {
        ...form,
        tags: split(tags),
        extra_ips: split(lists.extra_ips),
        file_roots: split(lists.file_roots),
        restrictions: form.restrictions ?? [],
      });
      settings.setData(out);
      setNotice("Settings saved.");
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setSaving(false);
    }
  };

  const events = power.data?.events ?? [];
  const active = events.find((e) => isActivePower(e.status));

  return (
    <div>
      <NoticeBanner message={notice} onClose={() => setNotice(null)} />
      <ErrorBanner message={error || settings.error} />
      {active && (
        <PowerTracker
          ev={active}
          onCancel={() =>
            setConfirm({
              title: `Cancel scheduled ${active.type}?`,
              body: <p style={{ margin: 0 }}>The pending {active.type} will be cancelled if it has not started yet.</p>,
              confirmLabel: "Cancel it",
              run: async () => {
                await cancelPower(serverId);
                power.reload();
                return "Cancellation requested.";
              },
            })
          }
        />
      )}

      {form && (
        <form className="fm-form" onSubmit={save} style={{ marginBottom: 16 }}>
          {/* General Card */}
          <section className="card" style={{ marginBottom: 16 }} aria-labelledby="general-settings-title">
            <h2 id="general-settings-title" style={{ fontSize: 15, margin: "0 0 12px" }}>General</h2>
            <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12 }}>
              <label className="fm-field">
                Display name
                <input
                  className="input"
                  value={form.name}
                  maxLength={100}
                  onChange={(e) => set("name", e.target.value)}
                  required
                />
              </label>
              <label className="fm-field">
                Environment
                <select
                  className="input"
                  value={form.environment}
                  onChange={(e) => set("environment", e.target.value)}
                >
                  <option value="production">Production</option>
                  <option value="staging">Staging</option>
                  <option value="development">Development</option>
                </select>
              </label>
              <label className="fm-field">
                Tags (comma separated)
                <input
                  className="input"
                  value={tags}
                  onChange={(e) => setTags(e.target.value)}
                  placeholder="mail, eu-west"
                />
              </label>
            </div>
            <label className="fm-field" style={{ marginTop: 12 }}>
              Description
              <input
                className="input"
                value={form.description}
                maxLength={500}
                onChange={(e) => set("description", e.target.value)}
              />
            </label>
            <label className="fm-field" style={{ marginTop: 12 }}>
              Notes
              <textarea
                className="input"
                rows={4}
                value={form.notes}
                maxLength={5000}
                onChange={(e) => set("notes", e.target.value)}
              />
            </label>
          </section>

          {/* Server Profile Card */}
          <section className="card" style={{ marginBottom: 16 }} aria-labelledby="profile-settings-title">
            <h2 id="profile-settings-title" style={{ fontSize: 15, margin: "0 0 12px" }}>Server profile</h2>
            <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12 }}>
              <label className="fm-field">
                Hostname
                <input
                  className="input mono"
                  value={form.hostname ?? ""}
                  maxLength={253}
                  onChange={(e) => set("hostname", e.target.value)}
                  placeholder="mail-1.example.com"
                />
              </label>
              <label className="fm-field">
                Purpose
                <input
                  className="input"
                  value={form.purpose ?? ""}
                  maxLength={100}
                  onChange={(e) => set("purpose", e.target.value)}
                  placeholder="Mail server"
                />
              </label>
              <label className="fm-field">
                Server group
                <input
                  className="input"
                  value={form.server_group ?? ""}
                  maxLength={100}
                  onChange={(e) => set("server_group", e.target.value)}
                />
              </label>
              <label className="fm-field">
                Provider
                <input
                  className="input"
                  value={form.provider ?? ""}
                  maxLength={100}
                  onChange={(e) => set("provider", e.target.value)}
                  placeholder="Hetzner, AWS…"
                />
              </label>
              <label className="fm-field">
                Datacenter / location
                <input
                  className="input"
                  value={form.location ?? ""}
                  maxLength={100}
                  onChange={(e) => set("location", e.target.value)}
                />
              </label>
              <label className="fm-field">
                Time zone
                <input
                  className="input"
                  value={form.timezone ?? ""}
                  onChange={(e) => set("timezone", e.target.value)}
                  placeholder="Africa/Kampala"
                />
              </label>
            </div>
            <label className="fm-field" style={{ marginTop: 12 }}>
              Extra IP addresses (comma separated)
              <input
                className="input mono"
                value={lists.extra_ips}
                onChange={(e) => setLists({ ...lists, extra_ips: e.target.value })}
                placeholder="203.0.113.10, 10.0.0.0/24"
              />
            </label>
          </section>

          {/* Access & Restrictions Card */}
          <section className="card" style={{ marginBottom: 16 }} aria-labelledby="access-settings-title">
            <h2 id="access-settings-title" style={{ fontSize: 15, margin: "0 0 12px" }}>Access &amp; restrictions</h2>
            <label className="fm-field">
              Filesystem access roots (comma separated, empty = agent default)
              <input
                className="input mono"
                value={lists.file_roots}
                onChange={(e) => setLists({ ...lists, file_roots: e.target.value })}
                placeholder="/srv, /var/www"
              />
            </label>
            <div style={{ display: "flex", gap: 14, flexWrap: "wrap", marginTop: 12 }}>
              {SERVER_RESTRICTIONS.map((r) => {
                const on = (form.restrictions ?? []).includes(r.key);
                return (
                  <label key={r.key} style={{ fontSize: 13, display: "flex", gap: 6, alignItems: "center" }}>
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={() =>
                        set(
                          "restrictions",
                          on
                            ? form.restrictions.filter((x) => x !== r.key)
                            : [...(form.restrictions ?? []), r.key]
                        )
                      }
                    />{" "}
                    {r.label}
                  </label>
                );
              })}
            </div>
          </section>

          {/* Save Bar */}
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 16 }}>
            <span className="muted" style={{ fontSize: 12 }}>
              {form.settings_updated_at ? `Last saved ${new Date(form.settings_updated_at).toLocaleString()}` : "Never edited"}
            </span>
            <button type="submit" className="btn touch" disabled={saving}>
              {saving ? "Saving…" : "Save settings"}
            </button>
          </div>
        </form>
      )}

      {/* Power History Card */}
      <div className="card" style={{ marginBottom: 16 }}>
        <h2 style={{ fontSize: 15, margin: "0 0 12px" }}>Power history</h2>
        {events.length === 0 ? (
          <p className="muted" style={{ margin: 0, fontSize: 13 }}>
            No reboots or shutdowns requested yet.
          </p>
        ) : (
          <div className="table-wrap">
            <table className="table table-stack">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Action</th>
                  <th>Reason</th>
                  <th>By</th>
                  <th>Status</th>
                  <th>Detail</th>
                </tr>
              </thead>
              <tbody>
                {events.map((e) => (
                  <tr key={e.id}>
                    <td data-label="When">{new Date(e.created_at).toLocaleString()}</td>
                    <td data-label="Action">{e.type}</td>
                    <td data-label="Reason" className="wrap-anywhere">{e.reason || "—"}</td>
                    <td data-label="By">{e.initiated_by}</td>
                    <td data-label="Status">
                      <span className={pillFor(eventTone(e.status))}>{e.status}</span>
                    </td>
                    <td data-label="Detail" className="wrap-anywhere" style={{ fontSize: 12 }}>
                      {e.message || e.phase}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Danger Zone Card */}
      <div className="card" style={{ borderColor: "#5a2a30" }}>
        <h2 style={{ fontSize: 15, margin: "0 0 12px" }}>Danger zone</h2>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button type="button" className="btn danger" disabled={!!active} onClick={() => setPowerDlg("reboot")}>
            Reboot…
          </button>
          <button type="button" className="btn danger" disabled={!!active} onClick={() => setPowerDlg("shutdown")}>
            Shut down…
          </button>
          <button
            type="button"
            className="btn danger"
            onClick={() =>
              setConfirm({
                title: "Disconnect agent?",
                danger: true,
                body: (
                  <p style={{ margin: 0 }}>
                    The agent&apos;s credential is revoked immediately. The server and its history stay in Edgicode; generate a new agent token to reconnect.
                  </p>
                ),
                confirmLabel: "Disconnect",
                run: async () => {
                  await disconnectAgent(serverId);
                  return "Agent disconnected.";
                },
              })
            }
          >
            Disconnect server…
          </button>
          <button
            type="button"
            className="btn danger"
            onClick={() =>
              setConfirm({
                title: "Remove server from management?",
                danger: true,
                typeToConfirm: form?.name || "",
                body: (
                  <p style={{ margin: 0 }}>
                    This deletes the server and all its history from Edgicode. The machine itself is not touched, but its agent will stop reporting.
                  </p>
                ),
                confirmLabel: "Remove server",
                run: async () => {
                  await deleteServer(serverId, form?.name || "");
                  router.push("/servers");
                  return "Server removed.";
                },
              })
            }
          >
            Remove server…
          </button>
        </div>
      </div>

      {powerDlg && (
        <PowerDialog
          action={powerDlg}
          onClose={() => setPowerDlg(null)}
          onDone={(m) => {
            setNotice(m);
            power.reload();
          }}
          serverId={serverId}
        />
      )}
      <ConfirmDialog spec={confirm} onClose={() => setConfirm(null)} onDone={setNotice} />
    </div>
  );
}

function PowerTracker({ ev, onCancel }: { ev: RebootEvent; onCancel: () => void }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const at = ev.scheduled_for ? new Date(ev.scheduled_for).getTime() : 0;
  const left = at ? Math.max(0, Math.round((at - now) / 1000)) : 0;
  return (
    <div className="card" role="status" style={{ marginBottom: 14, borderColor: "#5d381c" }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <div>
          <strong>{ev.type === "reboot" ? "Reboot" : "Shutdown"} in progress</strong> <span className={pillFor("warn")}>{ev.phase}</span>
          <p className="muted" style={{ margin: "4px 0 0", fontSize: 13 }}>
            {left > 0 ? `Starts in ${Math.floor(left / 60)}m ${left % 60}s (${new Date(at).toLocaleString()}). ` : ""}
            {ev.message || "Waiting for the agent to disconnect and come back."}
          </p>
        </div>
        {left > 0 && (
          <button type="button" className="btn secondary" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </div>
  );
}

function PowerDialog({
  serverId,
  action,
  onClose,
  onDone,
}: {
  serverId: string;
  action: "reboot" | "shutdown";
  onClose: () => void;
  onDone: (m: string) => void;
}) {
  const [delay, setDelay] = useState(0);
  const [reason, setReason] = useState("");
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const word = action.toUpperCase();

  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      await requestPower(serverId, action, delay * 60, reason.trim());
      onDone(`${action === "reboot" ? "Reboot" : "Shutdown"} requested. Progress is tracked above.`);
      onClose();
    } catch (e) {
      setError(errMsg(e));
      setBusy(false);
    }
  };

  return (
    <Modal
      title={action === "reboot" ? "Reboot server" : "Shut down server"}
      onClose={busy ? () => {} : onClose}
      actions={
        <>
          <button type="button" className="btn secondary" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className="btn danger" onClick={go} disabled={busy || !reason.trim() || typed !== word}>
            {busy ? "Sending…" : action === "reboot" ? "Reboot" : "Shut down"}
          </button>
        </>
      }
    >
      <div className="fm-form">
        <p style={{ margin: 0, fontSize: 13 }}>
          {action === "reboot"
            ? "The agent will disconnect and the server is only marked done once it reconnects with a new boot time."
            : "The server will power off. You will need provider console access to start it again."}
        </p>
        <label className="fm-field">
          When
          <select className="input" value={delay} onChange={(e) => setDelay(Number(e.target.value))}>
            <option value={0}>Now</option>
            <option value={1}>In 1 minute</option>
            <option value={5}>In 5 minutes</option>
            <option value={15}>In 15 minutes</option>
            <option value={60}>In 1 hour</option>
          </select>
        </label>
        <label className="fm-field">
          Reason (required)
          <input
            className="input"
            value={reason}
            maxLength={200}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Kernel update"
          />
        </label>
        <label className="fm-field">
          Type <strong className="mono">{word}</strong> to confirm
          <input className="input mono" value={typed} onChange={(e) => setTyped(e.target.value)} />
        </label>
        {error && <p className="danger-text" style={{ fontSize: 13 }}>{error}</p>}
      </div>
    </Modal>
  );
}
