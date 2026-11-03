"use client";

import { useEffect, useState } from "react";
import { X, ShieldCheck, ShieldAlert, Eye, EyeOff } from "lucide-react";
import {
  getSSHConfig, updateSSHConfig, scanHostKey, trustHostKey, untrustHostKey, testSSH,
  type SSHAuthMethod, type SSHConfigResponse, type HostKeyScan,
} from "../../lib/api";

function Modal({ title, onClose, children }: { title:string; onClose():void; children:React.ReactNode }) {
  useEffect(() => {
    const k = (e:KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="fm-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="card fm-modal" role="dialog" aria-modal="true" aria-label={title}>
        <div className="fm-modal-head"><h2>{title}</h2><button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><X size={16} /></button></div>
        {children}
      </div>
    </div>
  );
}

/**
 * Accepts OpenSSH ("BEGIN OPENSSH PRIVATE KEY") and PEM ("BEGIN PRIVATE KEY",
 * "BEGIN RSA/EC PRIVATE KEY") keys. Blank lines, CRLF, indentation or a
 * single-line paste are tolerated; the API normalises the key before storing.
 */
export function isPrivateKeyArmor(secret:string):boolean {
  const m = /-----BEGIN ((?:[A-Z0-9]+ )*PRIVATE KEY)-----([\s\S]*?)-----END ((?:[A-Z0-9]+ )*PRIVATE KEY)-----/.exec(secret);
  return !!m && m[1] === m[3] && m[2].trim().length > 0;
}

/** Client-side checks mirroring the API's validateSSHInput. */
export function validateSSHForm(f:{ host:string; port:string; username:string; auth_method:SSHAuthMethod; secret:string }, hasStored:boolean, storedMethod?:SSHAuthMethod):string|null {
  const host = f.host.trim(), user = f.username.trim(), port = Number(f.port || 22);
  if (!host || host.length > 253 || /[\s/\\@]/.test(host)) return "Enter a valid host name or IP address";
  if (!Number.isInteger(port) || port < 1 || port > 65535) return "Port must be between 1 and 65535";
  if (!user || user.length > 64 || /[\s:@/\\]/.test(user)) return "Enter a valid SSH username";
  if (!f.secret && (!hasStored || storedMethod !== f.auth_method)) return f.auth_method === "password" ? "Password is required" : "Private key is required";
  if (f.secret && f.auth_method === "private_key" && !isPrivateKeyArmor(f.secret)) return "Private key must be in OpenSSH (BEGIN OPENSSH PRIVATE KEY) or PEM (BEGIN PRIVATE KEY) format";
  if (f.secret.length > 16384) return "Credential is too large";
  return null;
}

export function SSHSettingsDialog({ serverId, canManage, onClose, onSaved }: { serverId:string; canManage:boolean; onClose():void; onSaved():void }) {
  const [cfg, setCfg] = useState<SSHConfigResponse|null>(null);
  const [form, setForm] = useState({ host:"", port:"22", username:"", auth_method:"password" as SSHAuthMethod, secret:"" });
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string|null>(null);
  const [msg, setMsg] = useState<string|null>(null);

  useEffect(() => {
    getSSHConfig(serverId).then((r) => {
      setCfg(r);
      if (r.config) setForm({ host:r.config.host, port:String(r.config.port), username:r.config.username, auth_method:r.config.auth_method, secret:"" });
    }).catch((e) => setErr((e as Error).message));
  }, [serverId]);

  const stored = cfg?.config;
  const save = async () => {
    const v = validateSSHForm(form, !!stored, stored?.auth_method);
    if (v) { setErr(v); return; }
    setBusy(true); setErr(null); setMsg(null);
    try {
      const r = await updateSSHConfig(serverId, { host:form.host.trim(), port:Number(form.port || 22), username:form.username.trim(), auth_method:form.auth_method, secret:form.secret || undefined });
      setCfg(r); setForm((f) => ({ ...f, secret:"" }));
      setMsg(r.config?.host_key_fingerprint ? "Saved." : "Saved. Verify and trust the host key before connecting.");
      onSaved();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const test = async () => {
    setBusy(true); setErr(null); setMsg(null);
    try { const r = await testSSH(serverId); if (r.ok) setMsg(`Connection OK (${r.latency_ms} ms, ${r.server_version})`); else setErr(r.error ?? "Test failed"); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <Modal title="SSH connection" onClose={onClose}>
      {cfg && !cfg.credential_key_configured && <p className="term-alert bad">SSH_CREDENTIAL_KEY is not set on the API; credentials cannot be stored.</p>}
      {!canManage && <p className="muted">Only administrators can change SSH settings.</p>}
      <form className="term-form" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="term-form-row">
          <label className="term-field grow">Host<input className="input mono" value={form.host} onChange={(e) => setForm({ ...form, host:e.target.value })} placeholder="203.0.113.10" disabled={!canManage} autoComplete="off" /></label>
          <label className="term-field port">Port<input className="input mono" inputMode="numeric" value={form.port} onChange={(e) => setForm({ ...form, port:e.target.value.replace(/\D/g, "") })} disabled={!canManage} /></label>
        </div>
        <label className="term-field">Username<input className="input mono" value={form.username} onChange={(e) => setForm({ ...form, username:e.target.value })} placeholder="root" disabled={!canManage} autoComplete="off" /></label>
        <div className="term-field">Authentication
          <div className="term-seg">
            {(["password", "private_key"] as const).map((m) => (
              <button key={m} type="button" className={`btn ${form.auth_method === m ? "" : "secondary"}`} disabled={!canManage} onClick={() => setForm({ ...form, auth_method:m, secret:"" })}>
                {m === "password" ? "Password" : "Private key (Ed25519/RSA/ECDSA)"}
              </button>
            ))}
          </div>
        </div>
        <label className="term-field">
          {form.auth_method === "password" ? "Password" : "Private key (OpenSSH or PEM)"}
          {stored && stored.auth_method === form.auth_method && <span className="muted"> — leave empty to keep the stored credential</span>}
          <div className="term-secret">
            {form.auth_method === "password"
              ? <input className="input mono" type={show ? "text" : "password"} value={form.secret} onChange={(e) => setForm({ ...form, secret:e.target.value })} disabled={!canManage} autoComplete="new-password" />
              : <textarea className="input mono" rows={5} value={form.secret} onChange={(e) => setForm({ ...form, secret:e.target.value })} disabled={!canManage} spellCheck={false}
                  placeholder={"-----BEGIN OPENSSH PRIVATE KEY-----\nor\n-----BEGIN PRIVATE KEY-----"} style={show ? undefined : ({ WebkitTextSecurity:"disc" } as React.CSSProperties)} />}
            <button type="button" className="icon-btn" onClick={() => setShow((s) => !s)} aria-label={show ? "Hide credential" : "Show credential"}>{show ? <EyeOff size={16} /> : <Eye size={16} />}</button>
          </div>
        </label>
        {stored && (
          <p className="muted term-fp">
            Host key: {stored.host_key_fingerprint
              ? <><ShieldCheck size={14} /> <code>{stored.host_key_fingerprint}</code> (trusted by {stored.host_key_trusted_by})</>
              : <><ShieldAlert size={14} /> not trusted yet</>}
          </p>
        )}
        {err && <p className="term-alert bad">{err}</p>}
        {msg && <p className="term-alert ok">{msg}</p>}
        <div className="fm-modal-actions">
          {stored && <button type="button" className="btn secondary" onClick={() => void test()} disabled={busy}>Test connection</button>}
          <button type="button" className="btn secondary" onClick={onClose}>Close</button>
          {canManage && <button type="submit" className="btn" disabled={busy || !cfg?.credential_key_configured}>{busy ? "Saving…" : "Save"}</button>}
        </div>
      </form>
    </Modal>
  );
}

/** Scans the server's current host key and lets an admin pin it explicitly. */
export function HostKeyDialog({ serverId, canManage, reason, onClose, onTrusted }: { serverId:string; canManage:boolean; reason?:string; onClose():void; onTrusted():void }) {
  const [scan, setScan] = useState<HostKeyScan|null>(null);
  const [err, setErr] = useState<string|null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const mismatch = !!reason && /MISMATCH/i.test(reason);

  const rescan = () => { setErr(null); setScan(null); setConfirmed(false); scanHostKey(serverId).then(setScan).catch((e) => setErr((e as Error).message)); };
  useEffect(rescan, [serverId]); // eslint-disable-line react-hooks/exhaustive-deps

  const trust = async () => {
    if (!scan) return;
    setBusy(true); setErr(null);
    try {
      if (scan.pinned && !scan.matches_pinned) await untrustHostKey(serverId);
      await trustHostKey(serverId, scan.host_key.fingerprint);
      onTrusted();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <Modal title={mismatch ? "Host key changed" : "Verify host key"} onClose={onClose}>
      {mismatch
        ? <p className="term-alert bad">The server presented a different host key than the one pinned. This can indicate a man-in-the-middle attack or a reinstalled server. Only re-trust after verifying out of band.</p>
        : <p className="muted">This server&apos;s SSH host key is not trusted yet. Compare the fingerprint below with the output of <code>ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub</code> on the server before trusting it.</p>}
      {!scan && !err && <p className="muted">Scanning host key…</p>}
      {scan && (
        <div className="term-fp-box">
          <div className="muted">{scan.host_key.algorithm}</div>
          <code className="mono">{scan.host_key.fingerprint}</code>
          {scan.pinned && <div className="muted">Pinned: <code>{scan.pinned}</code> {scan.matches_pinned ? "(matches)" : "(DIFFERENT)"}</div>}
        </div>
      )}
      {err && <p className="term-alert bad">{err}</p>}
      {!canManage && <p className="muted">Ask an administrator to trust this host key.</p>}
      {canManage && scan && !scan.matches_pinned && (
        <label className="term-check"><input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} /> I verified this fingerprint matches the server</label>
      )}
      <div className="fm-modal-actions">
        <button type="button" className="btn secondary" onClick={rescan}>Re-scan</button>
        <button type="button" className="btn secondary" onClick={onClose}>Cancel</button>
        {canManage && scan && !scan.matches_pinned && <button type="button" className="btn" disabled={!confirmed || busy} onClick={() => void trust()}>{busy ? "Trusting…" : "Trust & pin key"}</button>}
      </div>
    </Modal>
  );
}
