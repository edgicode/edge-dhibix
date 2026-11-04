"use client";

// Phase 7: add or edit an off-server backup destination. Secrets are write-only:
// the API never returns them, it only reports which ones are set.

import React, { useState } from "react";
import { backup, BackupDestConfig, BackupDestination, BackupDestKind, BackupDestSecrets } from "../../lib/api";
import { Modal, errMsg } from "../admin/admin-ui";

const KINDS: { k: BackupDestKind; label: string }[] = [
  { k: "s3", label: "S3-compatible / AWS S3" }, { k: "r2", label: "Cloudflare R2" }, { k: "b2", label: "Backblaze B2" },
  { k: "gcs", label: "Google Cloud Storage" }, { k: "sftp", label: "Remote SFTP" }, { k: "rest", label: "Restic REST server" },
];

export function DestinationEditor({ dest, onClose, onSaved }: { dest: BackupDestination | null; onClose: () => void; onSaved: (m: string) => void }) {
  const [name, setName] = useState(dest?.name || "");
  const [kind, setKind] = useState<BackupDestKind>(dest?.kind || "s3");
  const [cfg, setCfg] = useState<BackupDestConfig>(dest?.config || {});
  const [sec, setSec] = useState<BackupDestSecrets>({});
  const [isDefault, setDefault] = useState(dest?.is_default || false);
  const [objectLock, setLock] = useState(dest?.object_lock || false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = dest?.secrets_set || {};

  const c = (k: keyof BackupDestConfig, label: string, ph = "", type = "text") => (
    <label className="fm-field">{label}<input className="input" type={type} placeholder={ph} value={(cfg[k] as string | number | undefined) ?? ""}
      onChange={(e) => setCfg({ ...cfg, [k]: type === "number" ? (Number(e.target.value) || undefined) : e.target.value })} /></label>
  );
  const s = (k: keyof BackupDestSecrets, label: string, multiline = false) => {
    const ph = set[k] ? "•••••• stored (leave blank to keep)" : "";
    return (
      <label className="fm-field">{label}{multiline
        ? <textarea className="input mono" rows={4} placeholder={ph} value={sec[k] || ""} onChange={(e) => setSec({ ...sec, [k]: e.target.value })} />
        : <input className="input" type="password" autoComplete="new-password" placeholder={ph} value={sec[k] || ""} onChange={(e) => setSec({ ...sec, [k]: e.target.value })} />}
      </label>
    );
  };

  const save = async () => {
    setBusy(true); setErr(null);
    try {
      const clean = Object.fromEntries(Object.entries(sec).filter(([, v]) => v)) as BackupDestSecrets;
      await backup.saveDestination({ name, kind, config: cfg, secrets: clean, is_default: isDefault, object_lock: objectLock }, dest?.id);
      onSaved(dest ? "Destination updated." : "Destination added. Run a connection test from a server before relying on it.");
      onClose();
    } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };

  return (
    <Modal title={dest ? `Edit ${dest.name}` : "Add backup destination"} onClose={onClose} wide actions={<>
      <button type="button" className="btn secondary" onClick={onClose}>Cancel</button>
      <button type="button" className="btn" onClick={save} disabled={busy || !name.trim()}>{busy ? "Saving…" : "Save"}</button>
    </>}>
      <div className="fm-form" style={{ display: "grid", gap: 10 }}>
        {err && <p className="danger-text" style={{ fontSize: 13 }}>{err}</p>}
        <label className="fm-field">Name<input className="input" value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label className="fm-field">Provider
          <select className="input" value={kind} disabled={!!dest} onChange={(e) => { setKind(e.target.value as BackupDestKind); setCfg({}); }}>
            {KINDS.map((k) => <option key={k.k} value={k.k}>{k.label}</option>)}
          </select>
          {dest && <span className="muted" style={{ fontSize: 11 }}>The provider cannot change after creation: the encrypted repository is tied to it.</span>}
        </label>
        {(kind === "s3" || kind === "r2") && <>
          {kind === "r2" ? c("account_id", "Cloudflare account ID") : c("endpoint", "Endpoint (blank for AWS)", "https://s3.eu-central-1.wasabisys.com")}
          {c("bucket", "Bucket")}{kind === "s3" && c("region", "Region", "us-east-1")}{c("prefix", "Prefix (optional)", "edgicode")}
          {s("access_key_id", "Access key ID")}{s("secret_access_key", "Secret access key")}
        </>}
        {kind === "b2" && <>{c("bucket", "Bucket")}{c("prefix", "Prefix (optional)")}{s("b2_account_id", "Key ID")}{s("b2_account_key", "Application key")}</>}
        {kind === "gcs" && <>{c("bucket", "Bucket")}{c("prefix", "Prefix (optional)")}{s("google_project_id", "Project ID")}{s("google_credentials_json", "Service account JSON", true)}</>}
        {kind === "sftp" && <>{c("host", "Host")}{c("port", "Port", "22", "number")}{c("user", "User")}{c("path", "Path", "/srv/backups")}
          {s("sftp_private_key", "Private key", true)}{s("sftp_known_hosts", "known_hosts line (host key pinning, required)", true)}</>}
        {kind === "rest" && <>{c("url", "REST server URL", "https://backup.example.com:8000/")}{s("rest_user", "User")}{s("rest_password", "Password")}</>}
        <label style={{ fontSize: 13, display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" checked={isDefault} onChange={(e) => setDefault(e.target.checked)} /> Default destination for new policies</label>
        <label style={{ fontSize: 13, display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" checked={objectLock} onChange={(e) => setLock(e.target.checked)} /> Bucket has object lock / immutability enabled</label>
        <p className="muted" style={{ fontSize: 12, margin: 0 }}>Credentials are encrypted at rest and are only released to a server's agent while it runs a backup for this destination. Data is encrypted on the server with a per-destination key before upload.</p>
      </div>
    </Modal>
  );
}
