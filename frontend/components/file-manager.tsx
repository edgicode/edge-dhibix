"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUp, ChevronRight, Copy, Download, Eye, EyeOff, File, FileCode, FileText, Folder, FolderPlus, Info,
  KeyRound, Link2, MoreVertical, Pencil, RefreshCw, Save, Search, Shield, Trash2, Upload, User, X,
} from "lucide-react";
import {
  FILE_MAX_READ, FILE_MAX_WRITE, FileEntry, FileListResult, FileStatResult, base64ToBytes, bytesToBase64,
  fileChmod, fileChown, fileCopy, fileDelete, fileList, fileMkdir, fileRead, fileRename, fileStat, fileWrite,
  formatBytes, joinPath, sha256Hex, utf8ToBase64, validName,
} from "../lib/api";

const QUICK_ROOTS = ["/var/www", "/srv", "/etc", "/home", "/opt", "/var/log", "/tmp"];
const DOWNLOAD_LIMIT = 1 << 20; // 16 sequential 64 KiB reads
const TEXT_EXT = /\.(txt|md|conf|cfg|ini|env|ya?ml|json|toml|xml|html?|css|scss|js|mjs|cjs|ts|tsx|jsx|php|py|rb|go|rs|java|c|h|cpp|sh|bash|zsh|sql|log|csv|service|socket|timer|lock|gitignore|htaccess)$/i;
const CODE_EXT = /\.(js|mjs|cjs|ts|tsx|jsx|php|py|rb|go|rs|java|c|h|cpp|sh|bash|sql|json|ya?ml|toml|html?|css)$/i;

type SortKey = "name" | "size" | "type" | "mod_time";
type Dialog =
  | { kind: "mkdir" } | { kind: "newfile" }
  | { kind: "rename"; entry: FileEntry } | { kind: "copy"; entry: FileEntry }
  | { kind: "chmod"; entry: FileEntry } | { kind: "chown"; entry: FileEntry }
  | { kind: "delete"; entries: FileEntry[] } | { kind: "move"; entries: FileEntry[] }
  | null;

const errMsg = (e: unknown) => (e instanceof Error ? e.message : "Request failed");
const isDir = (e: FileEntry) => e.type === "dir" || (e.type === "symlink" && !!e.target_is_dir);

function iconFor(e: FileEntry) {
  if (e.type === "symlink") return <Link2 size={18} />;
  if (isDir(e)) return <Folder size={18} />;
  if (CODE_EXT.test(e.name)) return <FileCode size={18} />;
  if (TEXT_EXT.test(e.name)) return <FileText size={18} />;
  return <File size={18} />;
}

export function FileManager({ serverId }: { serverId: string }) {
  const [path, setPath] = useState("/var/www");
  const [listing, setListing] = useState<FileListResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showHidden, setShowHidden] = useState(false);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; asc: boolean }>({ key: "name", asc: true });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [menu, setMenu] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [editing, setEditing] = useState<FileEntry | null>(null);
  const [props, setProps] = useState<FileEntry | null>(null);
  const [busy, setBusy] = useState(false);
  const uploadRef = useRef<HTMLInputElement>(null);
  const reqId = useRef(0);

  const load = useCallback(async (p: string, hidden: boolean) => {
    const id = ++reqId.current;
    setLoading(true);
    try {
      const res = await fileList(serverId, p, hidden);
      if (id !== reqId.current) return;
      setListing(res); setPath(res.path); setError(null); setSelected(new Set());
    } catch (e) {
      if (id === reqId.current) setError(errMsg(e));
    } finally {
      if (id === reqId.current) setLoading(false);
    }
  }, [serverId]);

  useEffect(() => { load(path, showHidden); }, [showHidden]); // eslint-disable-line react-hooks/exhaustive-deps

  const go = (p: string) => { setQuery(""); load(p, showHidden); };
  const refresh = () => load(path, showHidden);

  async function act(fn: () => Promise<unknown>, done: string) {
    setBusy(true);
    try { await fn(); setNotice(done); setError(null); setDialog(null); await load(path, showHidden); }
    catch (e) { setError(errMsg(e)); }
    finally { setBusy(false); }
  }

  const entries = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = (listing?.entries ?? []).filter((e) => !q || e.name.toLowerCase().includes(q));
    const dir = (e: FileEntry) => (isDir(e) ? 0 : 1);
    return [...list].sort((a, b) => {
      if (dir(a) !== dir(b)) return dir(a) - dir(b);
      let c = 0;
      if (sort.key === "size") c = a.size - b.size;
      else if (sort.key === "mod_time") c = new Date(a.mod_time).getTime() - new Date(b.mod_time).getTime();
      else if (sort.key === "type") c = (a.name.split(".").pop() || "").localeCompare(b.name.split(".").pop() || "");
      if (c === 0) c = a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
      return sort.asc ? c : -c;
    });
  }, [listing, query, sort]);

  const selectedEntries = entries.filter((e) => selected.has(e.path));
  const toggle = (p: string) => setSelected((s) => { const n = new Set(s); n.has(p) ? n.delete(p) : n.add(p); return n; });
  const allSelected = entries.length > 0 && selectedEntries.length === entries.length;

  const crumbs = useMemo(() => {
    const parts = path.split("/").filter(Boolean);
    return parts.map((name, i) => ({ name, path: "/" + parts.slice(0, i + 1).join("/") }));
  }, [path]);
  const roots = listing?.roots?.length ? listing.roots : QUICK_ROOTS;

  async function download(e: FileEntry) {
    if (e.size > DOWNLOAD_LIMIT) { setError(`Downloads are limited to ${formatBytes(DOWNLOAD_LIMIT)} through the agent channel.`); return; }
    setBusy(true);
    try {
      const chunks: Uint8Array[] = [];
      let offset = 0;
      for (;;) {
        const r = await fileRead(serverId, e.path, offset, FILE_MAX_READ);
        const bytes = r.encoding === "base64" ? base64ToBytes(r.content) : new TextEncoder().encode(r.content);
        chunks.push(bytes); offset += r.length;
        if (r.eof || r.length === 0) break;
      }
      const blob = new Blob(chunks as BlobPart[]);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = e.name; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice(`Downloaded ${e.name}`);
    } catch (err) { setError(errMsg(err)); }
    finally { setBusy(false); }
  }

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    const list = Array.from(files);
    const tooBig = list.filter((f) => f.size > FILE_MAX_WRITE);
    if (tooBig.length) { setError(`${tooBig.map((f) => f.name).join(", ")} exceed the ${formatBytes(FILE_MAX_WRITE)} upload limit.`); return; }
    for (const f of list) { const bad = validName(f.name); if (bad) { setError(`${f.name}: ${bad}`); return; } }
    await act(async () => {
      for (const f of list) {
        const b64 = bytesToBase64(new Uint8Array(await f.arrayBuffer()));
        await fileWrite(serverId, joinPath(path, f.name), b64, { createOnly: true });
      }
    }, `Uploaded ${list.length} file${list.length > 1 ? "s" : ""}`);
    if (uploadRef.current) uploadRef.current.value = "";
  }

  const sortBtn = (key: SortKey, label: string) => (
    <button type="button" className={`fm-sort${sort.key === key ? " active" : ""}`}
      onClick={() => setSort((s) => ({ key, asc: s.key === key ? !s.asc : true }))}>
      {label}{sort.key === key ? (sort.asc ? " ↑" : " ↓") : ""}
    </button>
  );

  return (
    <div className="fm-layout">
      <aside className="card fm-roots" aria-label="Allowed roots">
        <div className="muted fm-label">Locations</div>
        {roots.map((r) => (
          <button key={r} type="button" className={`fm-root${path === r || path.startsWith(r + "/") ? " active" : ""}`} onClick={() => go(r)}>
            <Folder size={14} /> {r}
          </button>
        ))}
      </aside>

      <div className="card fm-card">
        <div className="fm-toolbar">
          <nav className="fm-breadcrumbs" aria-label="Directory path">
            <button type="button" className="fm-crumb" onClick={() => go("/")} title="Filesystem root">/</button>
            {crumbs.map((c, i) => (
              <React.Fragment key={c.path}>
                {i > 0 && <ChevronRight size={13} className="muted" />}
                <button type="button" className="fm-crumb" onClick={() => go(c.path)} disabled={i === crumbs.length - 1}>{c.name}</button>
              </React.Fragment>
            ))}
          </nav>
          <div className="fm-actions">
            <button type="button" className="btn secondary touch" disabled={!listing?.parent || loading} onClick={() => listing?.parent && go(listing.parent)} title="Up one level"><ArrowUp size={14} /></button>
            <button type="button" className="btn secondary touch" onClick={refresh} disabled={loading} title="Refresh"><RefreshCw size={14} className={loading ? "spin" : ""} /></button>
            <button type="button" className="btn secondary touch" onClick={() => setShowHidden((v) => !v)} title={showHidden ? "Hide dotfiles" : "Show dotfiles"}>
              {showHidden ? <EyeOff size={14} /> : <Eye size={14} />}
            </button>
            <button type="button" className="btn secondary touch" onClick={() => setDialog({ kind: "mkdir" })} disabled={!listing}><FolderPlus size={14} /><span>Folder</span></button>
            <button type="button" className="btn secondary touch" onClick={() => setDialog({ kind: "newfile" })} disabled={!listing}><FileText size={14} /><span>File</span></button>
            <label className="btn touch fm-upload" aria-disabled={!listing || busy}>
              <Upload size={14} /><span>Upload</span>
              <input ref={uploadRef} type="file" multiple hidden disabled={!listing || busy} onChange={(e) => upload(e.target.files)} />
            </label>
          </div>
        </div>

        <div className="fm-filterbar">
          <label className="fm-search">
            <Search size={14} className="muted" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Filter this folder" aria-label="Filter entries" />
          </label>
          <div className="fm-sorts">{sortBtn("name", "Name")}{sortBtn("size", "Size")}{sortBtn("type", "Type")}{sortBtn("mod_time", "Modified")}</div>
        </div>

        {error && <div className="auth-banner error fm-banner"><span>{error}</span><button type="button" className="icon-btn" onClick={() => setError(null)} aria-label="Dismiss"><X size={14} /></button></div>}
        {notice && !error && <div className="auth-banner fm-banner"><span>{notice}</span><button type="button" className="icon-btn" onClick={() => setNotice(null)} aria-label="Dismiss"><X size={14} /></button></div>}

        {selectedEntries.length > 0 && (
          <div className="fm-bulk">
            <span>{selectedEntries.length} selected</span>
            <button type="button" className="btn secondary" onClick={() => setDialog({ kind: "move", entries: selectedEntries })}>Move</button>
            <button type="button" className="btn danger" onClick={() => setDialog({ kind: "delete", entries: selectedEntries })}><Trash2 size={13} /> Delete</button>
            <button type="button" className="btn secondary" onClick={() => setSelected(new Set())}>Clear</button>
          </div>
        )}

        <ul className="fm-list" aria-busy={loading}>
          <li className="fm-row fm-head">
            <input type="checkbox" aria-label="Select all" checked={allSelected} onChange={() => setSelected(allSelected ? new Set() : new Set(entries.map((e) => e.path)))} />
            <span className="fm-icon" />
            <span>Name</span>
            <span className="fm-col-size">Size</span>
            <span className="fm-col-perm">Permissions</span>
            <span className="fm-col-owner">Owner</span>
            <span className="fm-col-date">Modified</span>
            <span />
          </li>
          {!listing && loading && <li className="fm-empty muted">Loading…</li>}
          {listing && entries.length === 0 && <li className="fm-empty muted">{query ? "No matches" : "This folder is empty"}{!showHidden && listing.hidden_count > 0 ? ` (${listing.hidden_count} hidden)` : ""}</li>}
          {entries.map((e) => (
            <li key={e.path} className={`fm-row${selected.has(e.path) ? " selected" : ""}`}>
              <input type="checkbox" aria-label={`Select ${e.name}`} checked={selected.has(e.path)} onChange={() => toggle(e.path)} />
              <span className="fm-icon">{iconFor(e)}</span>
              <button type="button" className="fm-name" title={e.symlink_target ? `${e.name} → ${e.symlink_target}` : e.name}
                onClick={() => (isDir(e) ? go(e.path) : e.type === "file" ? setEditing(e) : setProps(e))}>
                {e.name}{e.symlink_target && <span className="muted"> → {e.symlink_target}</span>}
              </button>
              <span className="fm-col-size muted">{isDir(e) ? "—" : formatBytes(e.size)}</span>
              <span className="fm-col-perm mono muted" title={e.mode}>{e.permissions}</span>
              <span className="fm-col-owner muted">{e.owner || e.uid}:{e.group || e.gid}</span>
              <span className="fm-col-date muted">{new Date(e.mod_time).toLocaleString()}</span>
              <span className="fm-menu-wrap">
                <button type="button" className="icon-btn" aria-label={`Actions for ${e.name}`} onClick={() => setMenu(menu === e.path ? null : e.path)}><MoreVertical size={18} /></button>
                {menu === e.path && (
                  <div className="fm-menu" role="menu" onClick={() => setMenu(null)}>
                    {e.type === "file" && <button role="menuitem" onClick={() => setEditing(e)}><Pencil size={14} /> Open / edit</button>}
                    {e.type === "file" && <button role="menuitem" onClick={() => download(e)}><Download size={14} /> Download</button>}
                    <button role="menuitem" onClick={() => setDialog({ kind: "rename", entry: e })}><Pencil size={14} /> Rename / move</button>
                    <button role="menuitem" onClick={() => setDialog({ kind: "copy", entry: e })}><Copy size={14} /> Copy</button>
                    <button role="menuitem" onClick={() => setDialog({ kind: "chmod", entry: e })}><Shield size={14} /> Permissions</button>
                    <button role="menuitem" onClick={() => setDialog({ kind: "chown", entry: e })}><User size={14} /> Owner</button>
                    <button role="menuitem" onClick={() => setProps(e)}><Info size={14} /> Properties</button>
                    <button role="menuitem" className="danger-text" onClick={() => setDialog({ kind: "delete", entries: [e] })}><Trash2 size={14} /> Delete</button>
                  </div>
                )}
              </span>
            </li>
          ))}
        </ul>
        {listing?.truncated && <p className="muted fm-foot">Only the first 2,000 entries are shown.</p>}
      </div>

      {dialog && <ActionDialog dialog={dialog} dir={path} busy={busy} onClose={() => setDialog(null)} serverId={serverId} act={act} />}
      {editing && <Editor serverId={serverId} entry={editing} onClose={(changed) => { setEditing(null); if (changed) refresh(); }} />}
      {props && <Properties serverId={serverId} entry={props} onClose={() => setProps(null)} />}
    </div>
  );
}

// ---------------------------------------------------------------------------

function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="fm-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`card fm-modal${wide ? " wide" : ""}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="fm-modal-head"><h2>{title}</h2><button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><X size={16} /></button></div>
        {children}
      </div>
    </div>
  );
}

const OCTAL = /^[0-7]{3,4}$/;

function ActionDialog({ dialog, dir, busy, onClose, serverId, act }: {
  dialog: NonNullable<Dialog>; dir: string; busy: boolean; onClose: () => void; serverId: string;
  act: (fn: () => Promise<unknown>, done: string) => Promise<void>;
}) {
  const initial = (() => {
    switch (dialog.kind) {
      case "rename": return dialog.entry.path;
      case "copy": return joinPath(dir, `${dialog.entry.name}.copy`);
      case "chmod": return dialog.entry.mode;
      case "chown": return dialog.entry.owner || String(dialog.entry.uid);
      case "move": return dir;
      default: return "";
    }
  })();
  const [value, setValue] = useState(initial);
  const [value2, setValue2] = useState(dialog.kind === "chown" ? dialog.entry.group || String(dialog.entry.gid) : "");
  const [flag, setFlag] = useState(false);
  const [confirmText, setConfirmText] = useState("");

  let title = "", invalid: string | null = null, submit: () => void = () => {}, body: React.ReactNode = null, danger = false;
  const absErr = (p: string) => (!p.startsWith("/") ? "Path must be absolute" : p.split("/").includes("..") ? "Path must not contain '..'" : null);

  switch (dialog.kind) {
    case "mkdir":
      title = "New folder"; invalid = validName(value);
      submit = () => act(() => fileMkdir(serverId, joinPath(dir, value)), `Created folder ${value}`);
      body = <Field label="Folder name" value={value} onChange={setValue} autoFocus />;
      break;
    case "newfile":
      title = "New file"; invalid = validName(value);
      submit = () => act(() => fileWrite(serverId, joinPath(dir, value), "", { createOnly: true }), `Created ${value}`);
      body = <Field label="File name" value={value} onChange={setValue} autoFocus />;
      break;
    case "rename":
      title = `Rename or move ${dialog.entry.name}`; invalid = absErr(value) || (value === dialog.entry.path ? "Choose a new path" : null);
      submit = () => act(() => fileRename(serverId, dialog.entry.path, value, flag), "Renamed");
      body = <><Field label="New path" value={value} onChange={setValue} autoFocus mono /><Check label="Overwrite an existing file" checked={flag} onChange={setFlag} /></>;
      break;
    case "copy":
      title = `Copy ${dialog.entry.name}`; invalid = absErr(value) || (value === dialog.entry.path ? "Choose a different destination" : null);
      submit = () => act(() => fileCopy(serverId, dialog.entry.path, value, flag), "Copied");
      body = <><Field label="Destination path" value={value} onChange={setValue} autoFocus mono /><Check label="Overwrite if it exists" checked={flag} onChange={setFlag} /></>;
      break;
    case "move": {
      const n = dialog.entries.length;
      title = `Move ${n} item${n > 1 ? "s" : ""}`; invalid = absErr(value) || (value === dir ? "Choose a different folder" : null);
      submit = () => act(async () => { for (const e of dialog.entries) await fileRename(serverId, e.path, joinPath(value, e.name), flag); }, `Moved ${n} item${n > 1 ? "s" : ""}`);
      body = <><Field label="Destination folder" value={value} onChange={setValue} autoFocus mono /><Check label="Overwrite existing files" checked={flag} onChange={setFlag} /></>;
      break;
    }
    case "chmod": {
      title = `Permissions for ${dialog.entry.name}`; invalid = OCTAL.test(value) ? null : "Enter an octal mode like 644 or 0755";
      const m = OCTAL.test(value) ? parseInt(value, 8) : 0;
      const bit = (b: number) => (m & b) !== 0;
      const flip = (b: number) => setValue(((m ^ b) & 0o7777).toString(8).padStart(4, "0"));
      submit = () => act(() => fileChmod(serverId, dialog.entry.path, value, flag), "Permissions updated");
      body = (
        <>
          <Field label="Octal mode" value={value} onChange={setValue} autoFocus mono />
          <table className="fm-perm-grid"><thead><tr><th /><th>Read</th><th>Write</th><th>Execute</th></tr></thead>
            <tbody>{(["Owner", "Group", "Others"] as const).map((who, i) => (
              <tr key={who}><td>{who}</td>{[4, 2, 1].map((b) => { const v = b << (3 * (2 - i)); return <td key={b}><input type="checkbox" checked={bit(v)} onChange={() => flip(v)} aria-label={`${who} ${b}`} /></td>; })}</tr>
            ))}</tbody></table>
          {isDir(dialog.entry) && <Check label="Apply recursively" checked={flag} onChange={setFlag} />}
        </>
      );
      break;
    }
    case "chown":
      title = `Owner of ${dialog.entry.name}`; invalid = !value.trim() && !value2.trim() ? "Enter an owner or a group" : null;
      submit = () => act(() => fileChown(serverId, dialog.entry.path, value.trim(), value2.trim(), flag), "Owner updated");
      body = <><Field label="Owner (name or UID)" value={value} onChange={setValue} autoFocus /><Field label="Group (name or GID)" value={value2} onChange={setValue2} />
        {isDir(dialog.entry) && <Check label="Apply recursively" checked={flag} onChange={setFlag} />}</>;
      break;
    case "delete": {
      danger = true;
      const n = dialog.entries.length, dirs = dialog.entries.some(isDir);
      const word = n === 1 ? dialog.entries[0].name : `${n} items`;
      title = `Delete ${word}?`;
      invalid = dirs && confirmText !== "delete" ? "Type delete to confirm" : null;
      submit = () => act(async () => { for (const e of dialog.entries) await fileDelete(serverId, e.path, isDir(e)); }, `Deleted ${word}`);
      body = (
        <>
          <p>This permanently removes {n === 1 ? <code>{dialog.entries[0].path}</code> : `${n} items`} from the server. It cannot be undone.</p>
          {n > 1 && <ul className="fm-del-list">{dialog.entries.slice(0, 8).map((e) => <li key={e.path} className="mono">{e.path}</li>)}{n > 8 && <li className="muted">…and {n - 8} more</li>}</ul>}
          {dirs && <Field label="Folders are deleted with everything inside. Type delete to confirm" value={confirmText} onChange={setConfirmText} autoFocus />}
        </>
      );
      break;
    }
  }

  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); if (!invalid && !busy) submit(); }} className="fm-form">
        {body}
        {invalid && value !== "" && <p className="fm-hint">{invalid}</p>}
        <div className="fm-modal-actions">
          <button type="button" className="btn secondary" onClick={onClose}>Cancel</button>
          <button type="submit" className={`btn${danger ? " danger" : ""}`} disabled={!!invalid || busy}>{busy ? "Working…" : danger ? "Delete" : "Apply"}</button>
        </div>
      </form>
    </Modal>
  );
}

function Field({ label, value, onChange, autoFocus, mono }: { label: string; value: string; onChange: (v: string) => void; autoFocus?: boolean; mono?: boolean }) {
  return <label className="fm-field"><span className="muted">{label}</span><input className={`input${mono ? " mono" : ""}`} value={value} onChange={(e) => onChange(e.target.value)} autoFocus={autoFocus} spellCheck={false} /></label>;
}
function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return <label className="fm-check"><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} /> {label}</label>;
}

// ---------------------------------------------------------------------------

function Editor({ serverId, entry, onClose }: { serverId: string; entry: FileEntry; onClose: (changed: boolean) => void }) {
  const [state, setState] = useState<{ content: string; sha?: string; editable: boolean; reason?: string } | null>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const gutter = useRef<HTMLDivElement>(null);

  const open = useCallback(async () => {
    setState(null); setError(null); setConflict(false);
    try {
      const r = await fileRead(serverId, entry.path);
      let reason: string | undefined;
      if (r.encoding !== "utf-8") reason = "Binary file — shown read-only.";
      else if (!r.eof) reason = `Only the first ${formatBytes(FILE_MAX_READ)} of ${formatBytes(r.size)} is shown — read-only.`;
      else if (r.size > FILE_MAX_WRITE) reason = `Files larger than ${formatBytes(FILE_MAX_WRITE)} can't be saved through the agent — read-only.`;
      const content = r.encoding === "utf-8" ? r.content : "(binary content)";
      setState({ content, sha: r.sha256, editable: !reason, reason }); setText(content);
    } catch (e) { setError(errMsg(e)); }
  }, [serverId, entry.path]);
  useEffect(() => { open(); }, [open]);

  const dirty = !!state && text !== state.content;
  const bytes = useMemo(() => new TextEncoder().encode(text).length, [text]);
  const tooBig = bytes > FILE_MAX_WRITE;

  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  const close = () => { if (dirty && !window.confirm("Discard unsaved changes?")) return; onClose(saved); };

  async function save() {
    if (!state || !dirty || tooBig || saving) return;
    setSaving(true); setError(null);
    try {
      await fileWrite(serverId, entry.path, utf8ToBase64(text), { ifMatchSha256: state.sha });
      const sha = await sha256Hex(new TextEncoder().encode(text));
      setState({ ...state, content: text, sha }); setSaved(true); setConflict(false);
    } catch (e) {
      const m = errMsg(e);
      setError(m);
      if (/conflict|no longer exists/i.test(m)) setConflict(true);
    } finally { setSaving(false); }
  }

  const lines = text.split("\n").length;
  return (
    <Modal title={entry.path} onClose={close} wide>
      {!state && !error && <p className="muted">Loading…</p>}
      {error && <div className="auth-banner error fm-banner"><span>{error}</span>{conflict && <button type="button" className="btn secondary" onClick={() => { if (window.confirm("Reload from the server? Your edits will be lost.")) open(); }}>Reload</button>}</div>}
      {state && (
        <>
          {state.reason && <p className="muted fm-hint">{state.reason}</p>}
          <div className="fm-editor">
            <div className="fm-gutter mono" ref={gutter} aria-hidden>{Array.from({ length: lines }, (_, i) => <div key={i}>{i + 1}</div>)}</div>
            <textarea className="mono" value={text} readOnly={!state.editable} spellCheck={false} wrap="off"
              onChange={(e) => setText(e.target.value)}
              onScroll={(e) => { if (gutter.current) gutter.current.scrollTop = e.currentTarget.scrollTop; }}
              onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === "s") { e.preventDefault(); save(); } }} />
          </div>
          <div className="fm-modal-actions">
            <span className={`muted fm-status${tooBig ? " danger-text" : ""}`}>
              {dirty ? "● Unsaved changes" : saved ? "Saved" : "No changes"} · {formatBytes(bytes)}{state.editable ? ` / ${formatBytes(FILE_MAX_WRITE)}` : ""}
            </span>
            <button type="button" className="btn secondary" disabled={!dirty} onClick={() => setText(state.content)}>Discard</button>
            <button type="button" className="btn" disabled={!state.editable || !dirty || tooBig || saving} onClick={save}><Save size={13} /> {saving ? "Saving…" : "Save"}</button>
          </div>
        </>
      )}
    </Modal>
  );
}

function Properties({ serverId, entry, onClose }: { serverId: string; entry: FileEntry; onClose: () => void }) {
  const [stat, setStat] = useState<FileStatResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { fileStat(serverId, entry.path).then(setStat).catch((e) => setError(errMsg(e))); }, [serverId, entry.path]);
  const e = stat?.entry ?? entry;
  const rows: [string, React.ReactNode][] = [
    ["Path", <code key="p">{e.path}</code>], ["Type", e.type], ["Size", `${formatBytes(e.size)} (${e.size.toLocaleString()} bytes)`],
    ["Permissions", <span key="m" className="mono">{e.permissions} ({e.mode})</span>],
    ["Owner", `${e.owner || "?"} (${e.uid})`], ["Group", `${e.group || "?"} (${e.gid})`],
    ["Modified", new Date(e.mod_time).toLocaleString()],
  ];
  if (e.symlink_target) rows.push(["Link target", <code key="t">{e.symlink_target}</code>]);
  if (stat?.sha256) rows.push(["SHA-256", <code key="s" className="fm-break"><KeyRound size={12} /> {stat.sha256}</code>]);
  return (
    <Modal title={`Properties — ${entry.name}`} onClose={onClose}>
      {error && <div className="auth-banner error fm-banner"><span>{error}</span></div>}
      <dl className="fm-props">{rows.map(([k, v]) => <React.Fragment key={k}><dt className="muted">{k}</dt><dd>{v}</dd></React.Fragment>)}</dl>
      {!stat && !error && <p className="muted">Loading details…</p>}
    </Modal>
  );
}
