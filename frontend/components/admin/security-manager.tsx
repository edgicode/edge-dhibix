"use client";

// Phase 5 security: firewall (UFW / nftables / iptables) and local users &
// groups. The agent refuses changes that would cut the management
// connection and rolls firewall changes back automatically if it does.

import React, { useState } from "react";
import {
  FirewallRuleInput, SystemGroup, SystemUser, firewallAddRule, firewallDeleteRule, firewallRules, firewallStatus, firewallToggle,
  groupCreate, groupList, groupModifyMembers, userCreate, userDelete, userList, userLock, userUnlock,
} from "../../lib/api";
import { ConfirmDialog, ConfirmSpec, ErrorBanner, Modal, NoticeBanner, RefreshButton, Tabs, errMsg, pillFor, useAgentData } from "./admin-ui";

type Tab = "firewall" | "users" | "groups";

export function SecurityManager({ serverId }: { serverId: string }) {
  const [tab, setTab] = useState<Tab>("firewall");
  const [notice, setNotice] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<ConfirmSpec | null>(null);
  return (
    <div>
      <NoticeBanner message={notice} onClose={() => setNotice(null)} />
      <div style={{ marginBottom: 12 }}>
        <Tabs tabs={[{ key: "firewall", label: "Firewall" }, { key: "users", label: "Users" }, { key: "groups", label: "Groups" }]} value={tab} onChange={setTab} />
      </div>
      {tab === "firewall" && <Firewall serverId={serverId} setConfirm={setConfirm} setNotice={setNotice} />}
      {tab === "users" && <Users serverId={serverId} setConfirm={setConfirm} setNotice={setNotice} />}
      {tab === "groups" && <Groups serverId={serverId} setConfirm={setConfirm} setNotice={setNotice} />}
      <ConfirmDialog spec={confirm} onClose={() => setConfirm(null)} onDone={setNotice} />
    </div>
  );
}

type Ctx = { serverId: string; setConfirm: (s: ConfirmSpec) => void; setNotice: (m: string) => void };

function Firewall({ serverId, setConfirm, setNotice }: Ctx) {
  const status = useAgentData(() => firewallStatus(serverId), [serverId]);
  const rules = useAgentData(() => firewallRules(serverId), [serverId]);
  const [adding, setAdding] = useState(false);
  const s = status.data;
  const reload = () => { status.reload(); rules.reload(); };
  const policy = s?.default_policy ? (typeof s.default_policy === "string" ? s.default_policy : JSON.stringify(s.default_policy)) : "—";

  const toggle = (enabled: boolean, override = false) => setConfirm({
    title: enabled ? "Enable firewall?" : "Disable firewall?", danger: !enabled || override,
    body: <p style={{ margin: 0 }}>{enabled
      ? "Traffic not allowed by a rule will be blocked. The agent checks that SSH stays allowed and rolls back if the management connection is lost."
      : "All traffic will be allowed through. Only do this for troubleshooting."}</p>,
    confirmLabel: enabled ? "Enable" : "Disable",
    run: async () => { await firewallToggle(serverId, enabled, override); reload(); return enabled ? "Firewall enabled; management connection verified." : "Firewall disabled."; },
  });

  return (
    <>
      <ErrorBanner message={status.error || rules.error} />
      <section className="grid metric-grid" style={{ marginBottom: 14 }}>
        <div className="card"><div className="muted" style={{ fontSize: 12 }}>Firewall</div><div className="metric metric-sm">{s?.engine || "—"}</div></div>
        <div className="card"><div className="muted" style={{ fontSize: 12 }}>Status</div><div className="metric metric-sm">
          {s ? <span className={pillFor(s.enabled ? "ok" : "warn")}>{s.enabled ? "enabled" : "disabled"}</span> : "—"}</div></div>
        <div className="card"><div className="muted" style={{ fontSize: 12 }}>Default policy</div><div className="mono wrap-anywhere" style={{ fontSize: 13 }}>{policy}</div></div>
        <div className="card"><div className="muted" style={{ fontSize: 12 }}>SSH ports</div><div className="metric metric-sm">{s?.ssh_ports?.join(", ") || "—"}</div></div>
      </section>
      {s?.message && <p className="muted" style={{ fontSize: 13 }}>{s.message}</p>}
      {s && !s.manageable && <p className="muted" style={{ fontSize: 13 }}>This firewall is shown read-only. Rule changes are supported for UFW.</p>}

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
        <RefreshButton loading={status.loading || rules.loading} onClick={reload} />
        {s?.manageable && <>
          <button type="button" className="btn" onClick={() => setAdding(true)}>Add rule</button>
          <button type="button" className={`btn ${s.enabled ? "danger" : "secondary"}`} onClick={() => toggle(!s.enabled)}>{s.enabled ? "Disable firewall" : "Enable firewall"}</button>
        </>}
      </div>

      <div className="card">
        {rules.loading && !rules.data ? <p className="muted" style={{ margin: 0 }}>Loading rules…</p>
        : !(rules.data?.rules ?? []).length ? <p className="muted" style={{ margin: 0 }}>No rules.</p> : (
          <div className="table-wrap"><table className="table table-stack">
            <thead><tr><th>#</th><th>Action</th><th>Direction</th><th>Protocol</th><th>Port</th><th>Source</th><th>Comment</th><th /></tr></thead>
            <tbody>{rules.data!.rules.map((r) => (
              <tr key={r.id}>
                <td data-label="#" className="mono">{r.id}</td>
                <td data-label="Action"><span className={pillFor(r.action === "allow" ? "ok" : "bad")}>{r.action}</span></td>
                <td data-label="Direction">{r.direction}</td><td data-label="Protocol">{r.proto}</td>
                <td data-label="Port" className="mono">{r.port || "any"}{r.affects_ssh && <> <span className={pillFor("warn")}>SSH</span></>}</td>
                <td data-label="Source" className="mono">{r.source || "anywhere"}</td>
                <td data-label="Comment" className="wrap-anywhere">{r.comment || <span className="mono muted" style={{ fontSize: 11 }}>{r.raw}</span>}</td>
                <td className="row-action">{s?.manageable && <button type="button" className="btn secondary" onClick={() => setConfirm({
                  title: `Delete rule ${r.id}?`, danger: true, typeToConfirm: r.affects_ssh ? "DELETE SSH RULE" : undefined,
                  body: <p style={{ margin: 0 }}>{r.affects_ssh ? "This rule allows SSH. Removing it could lock you out; the agent will roll back automatically if the management connection drops." : "The rule will be removed."}</p>,
                  confirmLabel: "Delete rule", run: async () => { await firewallDeleteRule(serverId, r.id, r.affects_ssh); reload(); return `Rule ${r.id} deleted.`; },
                })}>Delete</button>}</td>
              </tr>))}
            </tbody>
          </table></div>
        )}
      </div>
      {adding && <AddRule serverId={serverId} onClose={() => setAdding(false)} onDone={(m) => { setNotice(m); reload(); }} />}
    </>
  );
}

function AddRule({ serverId, onClose, onDone }: { serverId: string; onClose: () => void; onDone: (m: string) => void }) {
  const [r, setR] = useState<FirewallRuleInput>({ action: "allow", direction: "in", proto: "tcp", port: "", source: "", comment: "" });
  const [override, setOverride] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof FirewallRuleInput>(k: K, v: FirewallRuleInput[K]) => setR((x) => ({ ...x, [k]: v }));
  const go = async () => {
    setBusy(true); setError(null);
    try {
      await firewallAddRule(serverId, { ...r, port: r.port || undefined, source: r.source || undefined, comment: r.comment || undefined, override: override || undefined, rollback_seconds: 60 });
      onDone("Rule added; management connection verified."); onClose();
    } catch (e) { setError(errMsg(e)); setBusy(false); }
  };
  return (
    <Modal title="Add firewall rule" onClose={busy ? () => {} : onClose} actions={<>
      <button type="button" className="btn secondary" onClick={onClose} disabled={busy}>Cancel</button>
      <button type="button" className="btn" onClick={go} disabled={busy}>{busy ? "Applying & verifying…" : "Add rule"}</button>
    </>}>
      <div className="fm-form">
        <div className="grid" style={{ gridTemplateColumns: "repeat(3,minmax(0,1fr))", gap: 10 }}>
          <label className="fm-field">Action<select className="input" value={r.action} onChange={(e) => set("action", e.target.value as FirewallRuleInput["action"])}><option>allow</option><option>deny</option><option>reject</option></select></label>
          <label className="fm-field">Direction<select className="input" value={r.direction} onChange={(e) => set("direction", e.target.value as FirewallRuleInput["direction"])}><option value="in">in</option><option value="out">out</option></select></label>
          <label className="fm-field">Protocol<select className="input" value={r.proto} onChange={(e) => set("proto", e.target.value as FirewallRuleInput["proto"])}><option>tcp</option><option>udp</option><option>any</option></select></label>
        </div>
        <label className="fm-field">Port or range<input className="input mono" value={r.port} onChange={(e) => set("port", e.target.value)} placeholder="443 or 8000:8100" /></label>
        <label className="fm-field">Source (IP or CIDR, blank = anywhere)<input className="input mono" value={r.source} onChange={(e) => set("source", e.target.value)} placeholder="203.0.113.0/24" /></label>
        <label className="fm-field">Comment<input className="input" value={r.comment} maxLength={100} onChange={(e) => set("comment", e.target.value)} /></label>
        {r.action !== "allow" && (
          <label style={{ fontSize: 13, display: "flex", gap: 6, alignItems: "flex-start" }}>
            <input type="checkbox" checked={override} onChange={(e) => setOverride(e.target.checked)} />
            <span>I understand this may block SSH or the management connection. The change is rolled back automatically after 60 seconds if the agent loses contact.</span>
          </label>
        )}
        {error && <p className="danger-text" style={{ fontSize: 13 }}>{error}</p>}
      </div>
    </Modal>
  );
}

function Users({ serverId, setConfirm, setNotice }: Ctx) {
  const { data, loading, error, reload } = useAgentData(() => userList(serverId), [serverId]);
  const [showSystem, setShowSystem] = useState(false);
  const [creating, setCreating] = useState(false);
  const [detail, setDetail] = useState<SystemUser | null>(null);
  const rows = (data?.users ?? []).filter((u) => showSystem || !u.system);
  const guard = (u: SystemUser) => u.protected || u.logged_in;
  return (
    <>
      <ErrorBanner message={error} />
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 10 }}>
        <RefreshButton loading={loading} onClick={reload} />
        <button type="button" className="btn" onClick={() => setCreating(true)}>Create user</button>
        <label style={{ fontSize: 13, display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" checked={showSystem} onChange={(e) => setShowSystem(e.target.checked)} /> Show system accounts</label>
      </div>
      <div className="card">
        {loading && !data ? <p className="muted" style={{ margin: 0 }}>Loading users…</p> : rows.length === 0 ? <p className="muted" style={{ margin: 0 }}>No users.</p> : (
          <div className="table-wrap"><table className="table table-stack">
            <thead><tr><th>User</th><th>UID</th><th>Groups</th><th>Shell</th><th>State</th><th /></tr></thead>
            <tbody>{rows.map((u) => (
              <tr key={u.username}>
                <td data-label="User"><button type="button" className="link-btn mono" style={{ background: "none", border: 0, padding: 0, color: "inherit", cursor: "pointer", textDecoration: "underline" }} onClick={() => setDetail(u)}>{u.username}</button>{u.comment && <div className="muted" style={{ fontSize: 12 }}>{u.comment}</div>}</td>
                <td data-label="UID">{u.uid}</td>
                <td data-label="Groups" className="wrap-anywhere" style={{ fontSize: 12 }}>{(u.groups ?? []).join(", ") || "—"}</td>
                <td data-label="Shell" className="mono" style={{ fontSize: 12 }}>{u.shell}</td>
                <td data-label="State" style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                  {u.locked ? <span className={pillFor("bad")}>locked</span> : <span className={pillFor("ok")}>active</span>}
                  {u.sudo && <span className={pillFor("warn")}>sudo</span>}
                  {u.logged_in && <span className={pillFor("idle")}>logged in</span>}
                  {u.protected && <span className={pillFor("idle")}>protected</span>}
                </td>
                <td className="row-action" style={{ whiteSpace: "nowrap" }}>
                  {u.locked
                    ? <button type="button" className="btn secondary" onClick={() => setConfirm({ title: `Unlock ${u.username}?`, body: <p style={{ margin: 0 }}>The user can sign in with their password again.</p>, confirmLabel: "Unlock",
                        run: async () => { await userUnlock(serverId, u.username); reload(); return `${u.username} unlocked.`; } })}>Unlock</button>
                    : <button type="button" className="btn secondary" disabled={guard(u)} title={guard(u) ? "Protected or currently logged in" : ""} onClick={() => setConfirm({ title: `Lock ${u.username}?`, danger: true, body: <p style={{ margin: 0 }}>Password sign-in will be disabled for this account.</p>, confirmLabel: "Lock",
                        run: async () => { await userLock(serverId, u.username); reload(); return `${u.username} locked.`; } })}>Lock</button>}
                  {" "}
                  <button type="button" className="btn danger" disabled={guard(u)} onClick={() => setConfirm({ title: `Delete ${u.username}?`, danger: true, typeToConfirm: u.username,
                    body: <p style={{ margin: 0 }}>The account will be removed. Its home directory ({u.home}) is kept.</p>, confirmLabel: "Delete user",
                    run: async () => { await userDelete(serverId, u.username); reload(); return `${u.username} deleted.`; } })}>Delete</button>
                </td>
              </tr>))}
            </tbody>
          </table></div>
        )}
      </div>
      {detail && <UserDetails user={detail} onClose={() => setDetail(null)} />}
      {creating && <CreateUser serverId={serverId} onClose={() => setCreating(false)} onDone={(m) => { setNotice(m); reload(); }} />}
    </>
  );
}

function UserDetails({ user: u, onClose }: { user: SystemUser; onClose: () => void }) {
  const row = (k: string, v: React.ReactNode) => <tr key={k}><th style={{ textAlign: "left", width: 160 }}>{k}</th><td className="wrap-anywhere">{v}</td></tr>;
  return (
    <Modal title={`User ${u.username}`} onClose={onClose} actions={<button type="button" className="btn secondary" onClick={onClose}>Close</button>}>
      <table className="table"><tbody>
        {row("Username", <span className="mono">{u.username}</span>)}
        {row("Full name / comment", u.comment || "—")}
        {row("UID / GID", `${u.uid} / ${u.gid}`)}
        {row("Home directory", <span className="mono">{u.home}</span>)}
        {row("Shell", <span className="mono">{u.shell}</span>)}
        {row("Groups", (u.groups ?? []).join(", ") || "—")}
        {row("Account type", u.system ? "System account" : "Regular user")}
        {row("Administrator (sudo)", u.sudo ? "Yes" : "No")}
        {row("Password", u.password_state)}
        {row("Status", u.locked ? "Locked" : "Active")}
        {row("Logged in now", u.logged_in ? "Yes" : "No")}
        {row("Protected", u.protected ? "Yes — cannot be locked or deleted" : "No")}
      </tbody></table>
    </Modal>
  );
}

function CreateUser({ serverId, onClose, onDone }: { serverId: string; onClose: () => void; onDone: (m: string) => void }) {
  const [f, setF] = useState({ username: "", comment: "", shell: "/bin/bash", groups: "", ssh_key: "", create_home: true });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = async () => {
    setBusy(true); setError(null);
    try {
      await userCreate(serverId, { username: f.username.trim(), comment: f.comment || undefined, shell: f.shell, create_home: f.create_home,
        groups: f.groups.split(/[\s,]+/).filter(Boolean), ssh_key: f.ssh_key.trim() || undefined });
      onDone(`User ${f.username} created.`); onClose();
    } catch (e) { setError(errMsg(e)); setBusy(false); }
  };
  return (
    <Modal title="Create user" onClose={busy ? () => {} : onClose} actions={<>
      <button type="button" className="btn secondary" onClick={onClose} disabled={busy}>Cancel</button>
      <button type="button" className="btn" onClick={go} disabled={busy || !f.username.trim()}>{busy ? "Creating…" : "Create"}</button>
    </>}>
      <div className="fm-form">
        <label className="fm-field">Username<input className="input mono" value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} autoFocus /></label>
        <label className="fm-field">Full name / comment<input className="input" value={f.comment} onChange={(e) => setF({ ...f, comment: e.target.value })} /></label>
        <label className="fm-field">Shell<select className="input" value={f.shell} onChange={(e) => setF({ ...f, shell: e.target.value })}>
          {["/bin/bash", "/bin/sh", "/usr/bin/zsh", "/usr/sbin/nologin"].map((s) => <option key={s}>{s}</option>)}</select></label>
        <label className="fm-field">Extra groups (comma separated)<input className="input mono" value={f.groups} onChange={(e) => setF({ ...f, groups: e.target.value })} placeholder="docker, www-data" /></label>
        <label className="fm-field">SSH public key (optional)<textarea className="input mono" rows={3} value={f.ssh_key} onChange={(e) => setF({ ...f, ssh_key: e.target.value })} placeholder="ssh-ed25519 AAAA…" /></label>
        <label style={{ fontSize: 13, display: "flex", gap: 6 }}><input type="checkbox" checked={f.create_home} onChange={(e) => setF({ ...f, create_home: e.target.checked })} /> Create home directory</label>
        <p className="muted" style={{ fontSize: 12, margin: 0 }}>Adding a user to sudo, wheel or admin grants full control of the server.</p>
        {error && <p className="danger-text" style={{ fontSize: 13 }}>{error}</p>}
      </div>
    </Modal>
  );
}

function Groups({ serverId, setConfirm, setNotice }: Ctx) {
  const { data, loading, error, reload } = useAgentData(() => groupList(serverId), [serverId]);
  const [showSystem, setShowSystem] = useState(false);
  const [name, setName] = useState("");
  const [edit, setEdit] = useState<SystemGroup | null>(null);
  const rows = (data?.groups ?? []).filter((g) => showSystem || !g.system);
  const create = (e: React.FormEvent) => {
    e.preventDefault();
    const n = name.trim();
    if (!n) return;
    setConfirm({ title: `Create group ${n}?`, body: <p style={{ margin: 0 }}>A new local group will be created.</p>, confirmLabel: "Create",
      run: async () => { await groupCreate(serverId, n); setName(""); reload(); return `Group ${n} created.`; } });
  };
  return (
    <>
      <ErrorBanner message={error} />
      <form onSubmit={create} style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 10 }}>
        <RefreshButton loading={loading} onClick={reload} />
        <input className="input mono" style={{ minWidth: 160 }} value={name} onChange={(e) => setName(e.target.value)} placeholder="new group name" aria-label="New group name" />
        <button type="submit" className="btn" disabled={!name.trim()}>Create group</button>
        <label style={{ fontSize: 13, display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" checked={showSystem} onChange={(e) => setShowSystem(e.target.checked)} /> Show system groups</label>
      </form>
      <div className="card">
        {loading && !data ? <p className="muted" style={{ margin: 0 }}>Loading groups…</p> : rows.length === 0 ? <p className="muted" style={{ margin: 0 }}>No groups.</p> : (
          <div className="table-wrap"><table className="table table-stack">
            <thead><tr><th>Group</th><th>GID</th><th>Members</th><th /></tr></thead>
            <tbody>{rows.map((g) => (
              <tr key={g.name}>
                <td data-label="Group" className="mono">{g.name}</td><td data-label="GID">{g.gid}</td>
                <td data-label="Members" className="wrap-anywhere" style={{ fontSize: 12 }}>{(g.members ?? []).join(", ") || "—"}</td>
                <td className="row-action"><button type="button" className="btn secondary" onClick={() => setEdit(g)}>Members…</button></td>
              </tr>))}
            </tbody>
          </table></div>
        )}
      </div>
      {edit && <EditMembers serverId={serverId} group={edit} onClose={() => setEdit(null)} onDone={(m) => { setNotice(m); reload(); }} />}
    </>
  );
}

function EditMembers({ serverId, group, onClose, onDone }: { serverId: string; group: SystemGroup; onClose: () => void; onDone: (m: string) => void }) {
  const current = group.members ?? [];
  const [members, setMembers] = useState(current.join(", "));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const next = members.split(/[\s,]+/).filter(Boolean);
  const add = next.filter((m) => !current.includes(m));
  const remove = current.filter((m) => !next.includes(m));
  const privileged = ["sudo", "wheel", "admin", "root"].includes(group.name);
  const go = async () => {
    setBusy(true); setError(null);
    try { await groupModifyMembers(serverId, group.name, add, remove); onDone(`Updated members of ${group.name}.`); onClose(); }
    catch (e) { setError(errMsg(e)); setBusy(false); }
  };
  return (
    <Modal title={`Members of ${group.name}`} onClose={busy ? () => {} : onClose} actions={<>
      <button type="button" className="btn secondary" onClick={onClose} disabled={busy}>Cancel</button>
      <button type="button" className={`btn ${privileged ? "danger" : ""}`} onClick={go} disabled={busy || (!add.length && !remove.length)}>{busy ? "Saving…" : "Save"}</button>
    </>}>
      <div className="fm-form">
        <label className="fm-field">Members (comma separated)<input className="input mono" value={members} onChange={(e) => setMembers(e.target.value)} /></label>
        {(add.length > 0 || remove.length > 0) && <p style={{ fontSize: 13, margin: 0 }}>{add.length ? `Add: ${add.join(", ")}. ` : ""}{remove.length ? `Remove: ${remove.join(", ")}.` : ""}</p>}
        {privileged && <p className="danger-text" style={{ fontSize: 13, margin: 0 }}>This is a privileged group. Members get administrator access.</p>}
        {error && <p className="danger-text" style={{ fontSize: 13 }}>{error}</p>}
      </div>
    </Modal>
  );
}
