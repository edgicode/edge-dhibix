import { getTabContextToken } from "./session";
import type { User } from "./auth";

export const API_URL = (process.env.NEXT_PUBLIC_API_URL || "https://dhibix-api.edgicode.com").replace(/\/$/, "");

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

function buildAuthHeaders(extra?: HeadersInit): Record<string, string> {
  const token = typeof window !== "undefined" ? getTabContextToken() : null;
  const headers: Record<string, string> = {
    Accept: "application/json",
    ...(extra as Record<string, string>),
  };
  if (token && !headers["X-Account-Context"]) {
    headers["X-Account-Context"] = token;
  }
  return headers;
}

export type ServerStatus = "pending" | "online" | "stale" | "offline" | "disconnected";
export type Server = { id:string; name:string; kind:string; host:string; os:string; status:ServerStatus|string; last_seen?:string; created_at:string; hostname?:string; kernel?:string; arch?:string; cpu_model?:string; logical_cores?:number; memory_total_bytes?:number; boot_time?:string; agent_version?:string; last_collected_at?:string; heartbeat_age_seconds?:number; agent_disconnected?:boolean; in_maintenance?:boolean };

export async function api<T>(path:string, init?:RequestInit):Promise<T> {
  const headers = buildAuthHeaders({
    "Content-Type": "application/json",
    ...(init?.headers as Record<string, string>),
  });

  const res = await fetch(`${API_URL}/api/v1${path}`, {
    ...init,
    credentials: "include",
    headers,
    cache: "no-store",
  });
  if (!res.ok) {
    let errorMsg = `API error ${res.status}`;
    try {
      const contentType = res.headers.get("content-type") || "";
      if (contentType.includes("application/json")) {
        const body = await res.json();
        if (body?.error) errorMsg = body.error;
      } else {
        const text = await res.text();
        if (text) errorMsg = text;
      }
    } catch {
      // ignore parse failure
    }
    if (res.status === 401 && typeof window !== "undefined") {
      window.dispatchEvent(new Event("edgicode:auth-expired"));
    }
    throw new ApiError(res.status, errorMsg);
  }
  if (res.status === 204) return undefined as T;
  return res.json();
}

export async function fetchDhibixMe(): Promise<User> {
  const res = await api<{ user: User }>("/auth/me");
  return res.user;
}

export type AdminUser = {
  id: string;
  central_user_id?: string | null;
  username: string;
  email: string;
  display_name?: string;
  given_name: string;
  surname: string;
  role: string;
  active: boolean;
  created_at: string;
};

export type CreateUserPayload = {
  central_user_id?: string | null;
  username?: string;
  email: string;
  display_name?: string;
  given_name?: string;
  surname?: string;
  role?: string;
  active?: boolean;
};

export const listUsers = () => api<AdminUser[]>("/users");
export const createUser = (u: CreateUserPayload) =>
  api<AdminUser>("/users", { method: "POST", body: JSON.stringify(u) });

export type UpdateUserPayload = {
  central_user_id?: string | null;
  username?: string;
  email?: string;
  display_name?: string;
  given_name?: string;
  surname?: string;
  role?: string;
  active?: boolean;
};

export const getUser = (id: string) => api<AdminUser>("/users/" + encodeURIComponent(id));
export const updateUser = (id: string, u: UpdateUserPayload) =>
  api<AdminUser>("/users/" + encodeURIComponent(id), {
    method: "PUT",
    body: JSON.stringify(u),
  });
export const deleteUser = (id: string) =>
  api<{ status: string; message: string }>("/users/" + encodeURIComponent(id), { method: "DELETE" });


export type DiskMetric = { device:string; mount_point:string; fs_type:string; total_bytes:number; used_bytes:number; available_bytes:number; used_percent:number };
export type InterfaceMetric = { name:string; addresses?:string[]; rx_bytes:number; tx_bytes:number; rx_packets:number; tx_packets:number; rx_errors:number; tx_errors:number; rx_bytes_per_sec:number; tx_bytes_per_sec:number; rx_packets_per_sec?:number; tx_packets_per_sec?:number; virtual?:boolean; up?:boolean; mtu?:number };
export type Snapshot = {
  collected_at:string;
  cpu:{ usage_percent:number; user_percent?:number; system_percent?:number; iowait_percent?:number; steal_percent?:number; idle_percent?:number; cores:number; per_core_percent?:number[]; sample_seconds?:number };
  memory:{ total_bytes:number; used_bytes:number; available_bytes:number; free_bytes:number; cached_bytes:number; buffers_bytes:number; used_percent:number };
  swap:{ total_bytes:number; used_bytes:number; available_bytes:number; used_percent:number };
  disks:DiskMetric[];
  network:{ interfaces:InterfaceMetric[]; rx_bytes_per_sec:number; tx_bytes_per_sec:number; rx_packets_per_sec?:number; tx_packets_per_sec?:number; rate_valid:boolean; totals_scope?:string; interval_seconds?:number };
  system:{ hostname:string; os:string; kernel:string; arch:string; cpu_model:string; logical_cores:number; load1:number; load5:number; load15:number; uptime_seconds:number; boot_time:number };
  errors?:string[];
};
export type IPAddresses = { public_ips:string[]; private_ips:string[]; primary_public_ip?:string; primary_private_ip?:string };
export type LatestMetrics = { collected_at:string; received_at:string; agent_version:string; status:string; stale:boolean; age_seconds:number; metrics:Snapshot; ip_addresses?:IPAddresses };
export type FleetLatest = { servers:{ server:Server; metrics:LatestMetrics|null }[]; total:number; status_count:Record<string,number>; generated_at:string };

export function formatBytes(n:number):string {
  if (!n) return "0 B";
  const u = ["B","KB","MB","GB","TB","PB"]; let i = 0; let v = n;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return `${v.toFixed(v >= 100 || i === 0 ? 0 : 1)} ${u[i]}`;
}
export function formatBitsPerSec(bytesPerSec:number):string {
  const bits = bytesPerSec * 8;
  if (bits >= 1e9) return `${(bits/1e9).toFixed(2)} Gbps`;
  if (bits >= 1e6) return `${(bits/1e6).toFixed(2)} Mbps`;
  return `${(bits/1e3).toFixed(1)} Kbps`;
}

export function formatBytesPerSec(bytesPerSec:number):string { return `${formatBytes(bytesPerSec)}/s`; }
export function formatDuration(totalSeconds:number):string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const d = Math.floor(s/86400), h = Math.floor((s%86400)/3600), m = Math.floor((s%3600)/60);
  if (d) return `${d}d ${h}h ${m}m`;
  if (h) return `${h}h ${m}m`;
  return `${m}m ${s%60}s`;
}
/** Human label and pill tone for a server status derived by the API from heartbeat freshness. */
export function statusInfo(status:string):{ label:string; tone:"ok"|"warn"|"bad"|"idle" } {
  switch (status) {
    case "online": return { label:"Online", tone:"ok" };
    case "stale": return { label:"Stale", tone:"warn" };
    case "offline": return { label:"Offline", tone:"bad" };
    case "disconnected": return { label:"Agent disconnected", tone:"bad" };
    default: return { label:"Waiting for agent", tone:"idle" };
  }
}
/** Loads the latest snapshot; returns null when the agent has not reported yet. */
export async function fleetLatest():Promise<FleetLatest|null> {
  try { return await api<FleetLatest>(`/metrics/latest`); } catch { return null; }
}

export async function latestMetrics(serverId:string):Promise<LatestMetrics|null> {
  try { return await api<LatestMetrics>(`/servers/${serverId}/metrics/latest`); } catch { return null; }
}

// ---------------------------------------------------------------------------
// Operations channel & audit (Phase 1)

export type OperationStatus = "queued" | "dispatched" | "running" | "succeeded" | "failed" | "cancelled" | "timed_out" | string;
export type OperationType = { type:string; title:string; description:string; default_timeout_seconds:number; max_timeout_seconds:number; destructive:boolean; privileged:boolean };
export type Operation = {
  id:string; server_id:string; type:string; params:unknown; status:OperationStatus; progress:number; message:string;
  requested_by:string; requested_by_user_id?:string; timeout_seconds:number; attempt:number; retry_of?:string;
  created_at:string; updated_at:string; dispatched_at?:string; started_at?:string; completed_at?:string; deadline_at:string;
  cancel_requested_at?:string; cancel_requested_by?:string; output_summary?:string; result?:unknown; error?:string;
};
export type OperationEvent = { id:number; created_at:string; kind:string; status?:string; progress?:number; message:string; actor:string };
export type HostFacts = { os_id?:string; os_version_id?:string; os_pretty_name?:string; os_family?:string; kernel?:string; arch?:string; init_system?:string; package_managers:string[]|null; firewalls:string[]|null; container_runtimes:string[]|null; tools:string[]|null; in_container:boolean };
export type AgentCapabilities = { protocol_version:number; agent_version:string; operations:string[]; running_as_root:boolean; privileged_helper:boolean; max_concurrent:number; host:HostFacts; detected_at:string };
export type ServerCapabilities = {
  protocol_version:number; capabilities:AgentCapabilities|null; capabilities_updated_at?:string; last_poll_at?:string;
  agent_version:string; agent_disconnected:boolean; available:OperationType[]; unavailable:(OperationType & { reason:string })[];
};
export type AuditEvent = { id:number; actor:string; action:string; server_id?:string; metadata:Record<string, unknown>|null; created_at:string };
export type AuditPage = { events:AuditEvent[]; next_before?:number };
export type AuditQuery = { server_id?:string; action_prefix?:string; operation_id?:string; limit?:number; before?:number };

function qs(q:Record<string, string|number|undefined>):string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== "") p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : "";
}

export const fetchOperationTypes = () => api<{ protocol_version:number; types:OperationType[] }>(`/operations/types`);
export const fetchServerCapabilities = (serverId:string) => api<ServerCapabilities>(`/servers/${serverId}/capabilities`);
export const fetchServerOperations = (serverId:string, q:{ status?:string; type?:string; limit?:number; before?:string } = {}) =>
  api<{ operations:Operation[] }>(`/servers/${serverId}/operations${qs(q)}`);
export const fetchOperation = (serverId:string, opId:string) =>
  api<{ operation:Operation; events:OperationEvent[] }>(`/servers/${serverId}/operations/${opId}`);
export function createOperation(serverId:string, input:{ type:string; params?:unknown; timeout_seconds?:number; confirm?:boolean }, idempotencyKey?:string) {
  const headers:Record<string,string> = {};
  if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;
  return api<Operation>(`/servers/${serverId}/operations`, { method:"POST", body:JSON.stringify(input), headers });
}
export const cancelOperation = (serverId:string, opId:string) => api<Operation>(`/servers/${serverId}/operations/${opId}/cancel`, { method:"POST", body:"{}" });
export const retryOperation = (serverId:string, opId:string, confirm = false) =>
  api<Operation>(`/servers/${serverId}/operations/${opId}/retry`, { method:"POST", body:JSON.stringify({ confirm }) });
export const fetchGlobalAudit = (q:AuditQuery = {}) => api<AuditPage>(`/audit${qs(q)}`);
export const fetchServerAudit = (serverId:string, q:Omit<AuditQuery, "server_id"> = {}) => api<AuditPage>(`/servers/${serverId}/audit${qs(q)}`);

/** Pill tone for an operation status. */
export function operationTone(status:string):"ok"|"warn"|"bad"|"idle" {
  switch (status) {
    case "succeeded": return "ok";
    case "running": case "dispatched": return "warn";
    case "failed": case "timed_out": return "bad";
    default: return "idle";
  }
}
export const isActiveOperation = (s:string) => s === "queued" || s === "dispatched" || s === "running";

// ---------------------------------------------------------------------------
// File manager (Phase 2). Every file action is an operation executed by the
// agent; these helpers enqueue it, poll until it finishes and return its result.

export type FileEntry = {
  name:string; path:string; type:"file"|"dir"|"symlink"|"other"|string; size:number; mode:string; permissions:string;
  uid:number; gid:number; owner?:string; group?:string; mod_time:string; symlink_target?:string; target_is_dir?:boolean;
  access?:"allowed"|"browse"|"denied" };
export type FileListResult = { path:string; parent:string; entries:FileEntry[]; truncated:boolean; hidden_count:number; self:FileEntry; roots:string[]; offset?:number; total?:number; page_size?:number; browse_only?:boolean; writable?:boolean };
export type FileDirSizeResult = { path:string; size:number; files:number; dirs:number; other:number; skipped:number; truncated:boolean };
export type FileArchiveResult = { path:string; format:string; files:number; input_bytes:number; size:number; skipped:number };
export type FileExtractResult = { path:string; dest:string; format:string; files:number; dirs:number; bytes:number; skipped:number };
export type ArchiveFormat = "zip" | "tar" | "tar.gz";
export type FileStatResult = { entry:FileEntry; sha256?:string };
export type FileReadResult = { path:string; size:number; offset:number; length:number; eof:boolean; mode:string; mod_time:string; sha256?:string; encoding:"utf-8"|"base64"; content:string };

/** Limits enforced by the API and agent; mirrored here for early feedback. */
export const FILE_MAX_WRITE = 64 << 10;
/** Raw bytes per file.upload chunk (base64 must fit in the 96 KiB params limit). */
export const FILE_UPLOAD_CHUNK = 60 << 10;
export const FILE_MAX_UPLOAD = 256 << 20;
export const FILE_LIST_PAGE = 250;
export const FILE_MAX_READ = 64 << 10;

const TERMINAL = new Set(["succeeded", "failed", "cancelled", "timed_out"]);

export class OperationFailedError extends Error {
  constructor(message:string, public operation:Operation) { super(message); this.name = "OperationFailedError"; }
}

/** Enqueues an operation and waits for it to reach a terminal status. */
export async function executeOperation<T = unknown>(
  serverId:string, type:string, params:unknown,
  opts:{ confirm?:boolean; timeoutMs?:number; intervalMs?:number; signal?:AbortSignal } = {},
):Promise<T> {
  const key = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
  let op = await createOperation(serverId, { type, params, confirm: opts.confirm }, key);
  const deadline = Date.now() + (opts.timeoutMs ?? 120_000);
  let wait = opts.intervalMs ?? 400;
  while (!TERMINAL.has(op.status)) {
    if (opts.signal?.aborted) throw new Error("Cancelled");
    if (Date.now() > deadline) throw new OperationFailedError("Timed out waiting for the agent", op);
    await new Promise((r) => setTimeout(r, wait));
    wait = Math.min(wait * 1.5, 2000);
    op = (await fetchOperation(serverId, op.id)).operation;
  }
  if (op.status !== "succeeded") {
    const msg = op.error || op.message || (op.status === "timed_out" ? "The operation timed out" : `Operation ${op.status}`);
    throw new OperationFailedError(msg, op);
  }
  return op.result as T;
}

export const fileList = (serverId:string, path:string, showHidden = false, offset = 0) =>
  executeOperation<FileListResult>(serverId, "file.list", { path, show_hidden: showHidden, offset: offset || undefined });
export const fileDirSize = (serverId:string, path:string) =>
  executeOperation<FileDirSizeResult>(serverId, "file.dirsize", { path }, { timeoutMs: 10 * 60_000 });
export const fileArchive = (serverId:string, sources:string[], dest:string, format:ArchiveFormat, overwrite = false) =>
  executeOperation<FileArchiveResult>(serverId, "file.archive", { sources, dest, format, overwrite: overwrite || undefined }, { timeoutMs: 30 * 60_000 });
export const fileExtract = (serverId:string, path:string, dest:string, overwrite = false) =>
  executeOperation<FileExtractResult>(serverId, "file.extract", { path, dest, overwrite: overwrite || undefined }, { timeoutMs: 30 * 60_000 });

export function newUploadId():string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/**
 * Uploads a file in FILE_UPLOAD_CHUNK pieces through file.upload. The agent
 * stages the chunks and atomically installs the file after verifying the
 * total size and SHA-256 on the final chunk.
 */
export async function fileUpload(
  serverId:string, path:string, file:Blob,
  opts:{ overwrite?:boolean; signal?:AbortSignal; onProgress?:(sent:number, total:number) => void } = {},
):Promise<{ path:string; size:number; sha256:string }> {
  if (file.size > FILE_MAX_UPLOAD) throw new Error(`Uploads are limited to ${formatBytes(FILE_MAX_UPLOAD)}`);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const sha256 = await sha256Hex(bytes);
  const uploadId = newUploadId();
  let offset = 0;
  opts.onProgress?.(0, bytes.length);
  do {
    if (opts.signal?.aborted) throw new Error("Upload cancelled");
    const chunk = bytes.subarray(offset, offset + FILE_UPLOAD_CHUNK);
    const final = offset + chunk.length >= bytes.length;
    await executeOperation(serverId, "file.upload", {
      path, upload_id: uploadId, offset, content_base64: bytesToBase64(chunk), final: final || undefined,
      total_size: final ? bytes.length : undefined, sha256: final ? sha256 : undefined, overwrite: final && opts.overwrite ? true : undefined,
    }, { signal: opts.signal, intervalMs: 150 });
    offset += chunk.length;
    opts.onProgress?.(offset, bytes.length);
  } while (offset < bytes.length);
  return { path, size: bytes.length, sha256 };
}
export const fileStat = (serverId:string, path:string) => executeOperation<FileStatResult>(serverId, "file.stat", { path });
export const fileRead = (serverId:string, path:string, offset = 0, length = FILE_MAX_READ) =>
  executeOperation<FileReadResult>(serverId, "file.read", { path, offset, length });
export const fileWrite = (serverId:string, path:string, contentBase64:string, opts:{ ifMatchSha256?:string; createOnly?:boolean } = {}) =>
  executeOperation(serverId, "file.write", { path, content_base64: contentBase64, if_match_sha256: opts.ifMatchSha256 || undefined, create_only: opts.createOnly || undefined });
export const fileMkdir = (serverId:string, path:string, parents = false) => executeOperation(serverId, "file.mkdir", { path, parents });
export const fileRename = (serverId:string, from:string, to:string, overwrite = false) => executeOperation(serverId, "file.rename", { from, to, overwrite });
export const fileCopy = (serverId:string, from:string, to:string, overwrite = false) => executeOperation(serverId, "file.copy", { from, to, overwrite });
export const fileDelete = (serverId:string, path:string, recursive = false) => executeOperation(serverId, "file.delete", { path, recursive }, { confirm: true });
export const fileChmod = (serverId:string, path:string, mode:string, recursive = false) => executeOperation(serverId, "file.chmod", { path, mode, recursive });
export const fileChown = (serverId:string, path:string, owner:string, group:string, recursive = false) =>
  executeOperation(serverId, "file.chown", { path, owner: owner || undefined, group: group || undefined, recursive });

/** UTF-8 string → base64 (browser-safe). */
export function utf8ToBase64(s:string):string {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
export function bytesToBase64(bytes:Uint8Array):string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
export function base64ToBytes(b64:string):Uint8Array {
  const bin = atob(b64); const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
export async function sha256Hex(bytes:Uint8Array):Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return Array.from(new Uint8Array(d)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
/** Joins a directory and a single entry name into an absolute path. */
export function joinPath(dir:string, name:string):string {
  return dir === "/" ? `/${name}` : `${dir.replace(/\/+$/, "")}/${name}`;
}
/** Valid single path component (no slashes, not . or .., no control chars). */
export function validName(n:string):string|null {
  if (!n.trim()) return "Name is required";
  if (n === "." || n === "..") return "Invalid name";
  if (n.includes("/")) return "Name must not contain '/'";
  if (/[\x00-\x1f\x7f]/.test(n)) return "Name must not contain control characters";
  if (new TextEncoder().encode(n).length > 255) return "Name is too long";
  return null;
}

// ---- Phase 3: SSH broker & web terminal ----
export type SSHAuthMethod = "password" | "private_key";
export type SSHConfig = { server_id:string; host:string; port:number; username:string; auth_method:SSHAuthMethod; host_key_algorithm?:string; host_key_fingerprint?:string; host_key_trusted_by?:string; host_key_trusted_at?:string; updated_by:string; updated_at:string };
export type SSHConfigResponse = { configured:boolean; config?:SSHConfig; credential_key_configured:boolean };
export type SSHConfigInput = { host:string; port:number; username:string; auth_method:SSHAuthMethod; secret?:string };
export type HostKeyScan = { host_key:{ algorithm:string; fingerprint:string }; pinned:string; matches_pinned:boolean };
export type TerminalStatus = {
  server:{ id:string; name:string; host:string };
  agent:{ status:string; last_seen?:string; version?:string };
  ssh:{ configured:boolean; host?:string; port?:number; username?:string; host_key_trusted?:boolean; fingerprint?:string; reachable?:boolean };
  credential_key_configured:boolean; active_sessions:number;
  limits:{ max_sessions_per_user:number; max_sessions_per_server:number; max_output_bytes:number; idle_timeout_seconds:number; max_duration_seconds:number };
  can_open:boolean; can_manage:boolean; actor:string;
};
export type TerminalTicket = { ticket:string; expires_at:string; path:string };
export type TerminalSession = { id:string; server_id:string; actor:string; remote_addr:string; started_at:string; ended_at?:string; end_reason?:string; bytes_in:number; bytes_out:number; live:boolean };

const sid = (id:string) => `/servers/${encodeURIComponent(id)}`;
export const getSSHConfig = (serverId:string) => api<SSHConfigResponse>(`${sid(serverId)}/ssh`);
export const updateSSHConfig = (serverId:string, input:SSHConfigInput) => api<SSHConfigResponse>(`${sid(serverId)}/ssh`, { method:"PUT", body:JSON.stringify(input) });
export const deleteSSHConfig = (serverId:string) => api<{ deleted:boolean }>(`${sid(serverId)}/ssh`, { method:"DELETE" });
export const scanHostKey = (serverId:string) => api<HostKeyScan>(`${sid(serverId)}/ssh/scan`, { method:"POST" });
export const trustHostKey = (serverId:string, fingerprint:string) => api<SSHConfigResponse>(`${sid(serverId)}/ssh/trust`, { method:"POST", body:JSON.stringify({ fingerprint }) });
export const untrustHostKey = (serverId:string) => api<SSHConfigResponse>(`${sid(serverId)}/ssh/trust`, { method:"DELETE" });
export const testSSH = (serverId:string) => api<{ ok:boolean; error?:string; latency_ms?:number; server_version?:string }>(`${sid(serverId)}/ssh/test`, { method:"POST" });
export const getTerminalStatus = (serverId:string) => api<TerminalStatus>(`${sid(serverId)}/terminal/status`);
export const issueTerminalTicket = (serverId:string) => api<TerminalTicket>(`${sid(serverId)}/terminal/tickets`, { method:"POST" });
export const listTerminalSessions = (serverId:string) => api<{ sessions:TerminalSession[] }>(`${sid(serverId)}/terminal/sessions`);
export const terminateSession = (serverId:string, sessionId:string) =>
  api<{ terminated:boolean }>(`${sid(serverId)}/terminal/sessions/${encodeURIComponent(sessionId)}/terminate`, { method:"POST" });
/** WebSocket URL for a ticket; the ticket is the only credential sent. */
export function terminalWsUrl(path:string, ticket:string, cols:number, rows:number):string {
  const base = API_URL.replace(/^http/, "ws");
  return `${base}${path}?ticket=${encodeURIComponent(ticket)}&cols=${cols}&rows=${rows}`;
}

// ---------------------------------------------------------------------------
// Phase 4: processes, services, Docker, logs and networking administration.
// Every call is an allowlisted, audited operation executed by the agent.
// Destructive actions (signal, service/container action, image removal)
// must be sent with confirm:true after explicit user confirmation.

export type ProcessInfo = {
  pid:number; ppid:number; name:string; state:string; user:string; uid:number;
  cpu_percent:number; mem_percent:number; rss_bytes:number; threads:number;
  started_at?:string; runtime_seconds:number; command:string; self?:boolean;
};
export type ProcessListResult = { processes:ProcessInfo[]; total:number; truncated:boolean; memory_total_bytes:number; collected_at:string; agent_pid?:number };
export type ProcessSignal = "TERM" | "KILL" | "HUP" | "INT";
export const processList = (serverId:string) => executeOperation<ProcessListResult>(serverId, "process.list", {});
export const processSignal = (serverId:string, pid:number, signal:ProcessSignal) =>
  executeOperation<{ pid:number; signal:string; name:string; exited:boolean }>(serverId, "process.signal", { pid, signal }, { confirm: true });

export type ServiceInfo = { unit:string; load:string; active:string; sub:string; description:string; enabled:string };
export type ServiceAction = "start" | "stop" | "restart" | "reload" | "enable" | "disable";
export const serviceList = (serverId:string) => executeOperation<{ services:ServiceInfo[] }>(serverId, "service.list", {});
export const serviceStatus = (serverId:string, unit:string) =>
  executeOperation<{ unit:string; properties:Record<string,string>; uptime_seconds?:number }>(serverId, "service.status", { unit });
export const serviceConfig = (serverId:string, unit:string) =>
  executeOperation<{ unit:string; content:string; truncated:boolean }>(serverId, "service.config", { unit });
export const serviceLogs = (serverId:string, unit:string, lines = 200) =>
  executeOperation<{ unit:string; lines:string[]; truncated:boolean }>(serverId, "service.logs", { unit, lines });
export const serviceAction = (serverId:string, unit:string, action:ServiceAction) =>
  executeOperation<{ unit:string; action:string; active:string; sub:string; enabled:string }>(serverId, "service.action", { unit, action }, { confirm: true, timeoutMs: 5 * 60_000 });

export type DockerInfoResult = { available:boolean; error?:string; info?:Record<string,unknown>; version?:Record<string,unknown>; disk_usage?:Record<string,unknown> };
export type DockerContainer = { id:string; full_id:string; name:string; image:string; command:string; created:string; state:string; status:string; ports:string[]; compose_project?:string };
export type DockerStats = { cpu_percent:number; memory_bytes:number; memory_limit_bytes:number; memory_percent:number; net_rx_bytes:number; net_tx_bytes:number; block_read_bytes:number; block_write_bytes:number; pids:number };
export type DockerImage = { id:string; full_id:string; tags:string[]|null; size:number; created:string; containers:number };
export type DockerVolume = { name:string; driver:string; mountpoint:string; created:string; scope:string };
export type DockerNetwork = { id:string; name:string; driver:string; scope:string; internal:boolean; subnets:string[]|null; containers:number };
export type DockerEvent = { time:string; type:string; action:string; [k:string]:unknown };
export type ContainerAction = "start" | "stop" | "restart" | "pause" | "unpause";
export const dockerInfo = (serverId:string) => executeOperation<DockerInfoResult>(serverId, "docker.info", {});
export const dockerContainers = (serverId:string, all = true) => executeOperation<{ containers:DockerContainer[] }>(serverId, "docker.containers", { all });
export const dockerInspect = (serverId:string, id:string) => executeOperation<{ container:Record<string,unknown> }>(serverId, "docker.inspect", { id });
export const dockerStats = (serverId:string, id:string) => executeOperation<DockerStats>(serverId, "docker.stats", { id });
export const dockerLogs = (serverId:string, id:string, lines = 200) => executeOperation<{ id:string; lines:string[]; truncated:boolean }>(serverId, "docker.logs", { id, lines });
export const dockerImages = (serverId:string) => executeOperation<{ images:DockerImage[] }>(serverId, "docker.images", {});
export const dockerVolumes = (serverId:string) => executeOperation<{ volumes:DockerVolume[] }>(serverId, "docker.volumes", {});
export const dockerNetworks = (serverId:string) => executeOperation<{ networks:DockerNetwork[] }>(serverId, "docker.networks", {});
export const dockerEvents = (serverId:string, sinceMinutes = 60) => executeOperation<{ events:DockerEvent[]; truncated:boolean; since_minutes:number }>(serverId, "docker.events", { since_minutes: sinceMinutes });
export const dockerAction = (serverId:string, id:string, action:ContainerAction) =>
  executeOperation<{ id:string; action:string; state:string }>(serverId, "docker.action", { id, action }, { confirm: true, timeoutMs: 5 * 60_000 });
export const dockerImagePull = (serverId:string, image:string) =>
  executeOperation<{ image:string; status:string }>(serverId, "docker.image_pull", { image }, { timeoutMs: 10 * 60_000 });
export const dockerImageRemove = (serverId:string, id:string, force = false) =>
  executeOperation<{ id:string; removed:number }>(serverId, "docker.image_remove", { id, force }, { confirm: true, timeoutMs: 10 * 60_000 });

export type LogFile = { path:string; size:number; mod_time:string };
export type LogPriority = "emerg" | "alert" | "crit" | "err" | "warning" | "notice" | "info" | "debug";
export type LogQuery = { source:"journal"|"file"; unit?:string; path?:string; lines?:number; grep?:string; priority?:LogPriority; since_hours?:number };
export const logSources = (serverId:string) => executeOperation<{ journal:boolean; files:LogFile[] }>(serverId, "log.sources", {});
export const logQuery = (serverId:string, q:LogQuery) => {
  const params:Record<string,unknown> = { source: q.source };
  for (const [k, v] of Object.entries(q)) if (k !== "source" && v !== undefined && v !== "" && v !== 0) params[k] = v;
  return executeOperation<{ source:string; lines:string[]; truncated:boolean }>(serverId, "log.query", params);
};

export type NetInterface = { name:string; mac:string; mtu:number; up:boolean; loopback:boolean; addresses:string[] };
export type NetRoute = { iface:string; destination:string; gateway:string; mask:string; metric:number; default:boolean };
export type ListenSocket = { proto:string; address:string; port:number; pid?:number; process?:string };
export type NetInfoResult = { hostname:string; interfaces:NetInterface[]; routes:NetRoute[]; dns:{ servers:string[]; search:string[] }; listening:ListenSocket[]|null; container_namespace:boolean };
export type NetCheckResult = { host:string; resolved:boolean; addresses?:string[]; dns_ms?:number; dns_error?:string; port?:number; reachable?:boolean; connect_ms?:number; connect_error?:string };
export const netInfo = (serverId:string) => executeOperation<NetInfoResult>(serverId, "net.info", {});
export const netCheck = (serverId:string, host:string, port?:number) =>
  executeOperation<NetCheckResult>(serverId, "net.check", port ? { host, port } : { host });

// ---------------------------------------------------------------------------
// Phase 5: server settings, power lifecycle, packages, users/groups, firewall.

export type ServerSettings = {
  server_id:string; name:string; tags:string[]; environment:string; description:string; notes:string;
  telemetry_interval_seconds:number; agent_log_level:string; cpu_alert_percent:number; memory_alert_percent:number;
  disk_alert_percent:number; settings_updated_at?:string;
  hostname:string; purpose:string; server_group:string; provider:string; location:string; extra_ips:string[]; timezone:string;
  file_roots:string[]; restrictions:string[]; maintenance_window:string; backup_preference:string;
};
export const SERVER_RESTRICTIONS: { key:string; label:string }[] = [
  { key:"no_reboot", label:"No reboot / shutdown" }, { key:"no_package_changes", label:"No package changes" },
  { key:"no_user_changes", label:"No user or group changes" }, { key:"no_firewall_changes", label:"No firewall changes" },
  { key:"read_only_files", label:"File manager read-only" },
];
export const disconnectAgent = (id:string) => api<{ status:string }>(`/servers/${id}/agent-token`, { method:"DELETE" });
const PACKAGE_CHANGE_TYPES = ["package.install", "package.remove", "package.upgrade"];
// Package update history: every install/remove/upgrade is an audited operation.
export const fetchPackageHistory = async (id:string) => {
  const lists = await Promise.all(PACKAGE_CHANGE_TYPES.map((type) => fetchServerOperations(id, { type, limit: 50 })));
  return lists.flatMap((l) => l.operations).sort((x, y) => y.created_at.localeCompare(x.created_at));
};
export type RebootEvent = {
  id:string; server_id:string; type:"reboot"|"shutdown"|string; reason:string; initiated_by:string; operation_id?:string;
  delay_seconds:number; status:string; phase:string; message:string; boot_time_before?:string; boot_time_after?:string;
  scheduled_for?:string; created_at:string; updated_at:string; offline_at?:string; reconnected_at?:string; completed_at?:string;
};
export const fetchServerSettings = (id:string) => api<ServerSettings>(`/servers/${id}/settings`);
export const updateServerSettings = (id:string, s:ServerSettings) => api<ServerSettings>(`/servers/${id}/settings`, { method:"PUT", body:JSON.stringify(s) });
export const deleteServer = (id:string, confirmName:string) => api<{ deleted:boolean }>(`/servers/${id}`, { method:"DELETE", body:JSON.stringify({ confirm_name: confirmName }) });
export const fetchPowerEvents = (id:string) => api<{ events:RebootEvent[]; server_time:string }>(`/servers/${id}/power`);
export const requestPower = (id:string, action:"reboot"|"shutdown", delaySeconds:number, reason:string) =>
  api<{ event:RebootEvent; operation:Operation }>(`/servers/${id}/power`, { method:"POST", body:JSON.stringify({ action, delay_seconds: delaySeconds, reason, confirm: true }) });
export const cancelPower = (id:string) => api<{ event:RebootEvent; operation:Operation }>(`/servers/${id}/power/cancel`, { method:"POST", body:"{}" });
export const isActivePower = (s:string) => s === "pending" || s === "rebooting" || s === "verifying";
export const restartAgent = (id:string) => executeOperation(id, "agent.restart", {}, { confirm: true, timeoutMs: 60_000 });

export type PackageInfo = { name:string; version:string; arch?:string; summary?:string };
export type PackageUpdate = { name:string; current?:string; available:string; repository?:string; security:boolean };
export const packageList = (id:string) => executeOperation<{ manager:string; packages:PackageInfo[]; total:number }>(id, "package.list", {}, { timeoutMs: 3 * 60_000 });
export const packageCheckUpdates = (id:string) =>
  executeOperation<{ manager:string; updates:PackageUpdate[]; total:number; security:number; reboot_required:boolean }>(id, "package.check_updates", {}, { timeoutMs: 6 * 60_000 });
export const packageRebootRequired = (id:string) => executeOperation<{ reboot_required:boolean; packages?:string[] }>(id, "package.reboot_required", {});
type PkgResult = { manager:string; action:string; packages:string[]; reboot_required:boolean };
export const packageInstall = (id:string, packages:string[]) => executeOperation<PkgResult>(id, "package.install", { packages }, { confirm: true, timeoutMs: 30 * 60_000 });
export const packageRemove = (id:string, packages:string[], purge = false) => executeOperation<PkgResult>(id, "package.remove", { packages, purge: purge || undefined }, { confirm: true, timeoutMs: 30 * 60_000 });
export const packageUpgrade = (id:string, packages:string[] = []) => executeOperation<PkgResult>(id, "package.upgrade", { packages }, { confirm: true, timeoutMs: 60 * 60_000 });

export type SystemUser = { username:string; uid:number; gid:number; comment:string; home:string; shell:string; groups:string[]|null; system:boolean; sudo:boolean; locked:boolean; password_state:string; logged_in:boolean; protected:boolean };
export type SystemGroup = { name:string; gid:number; members:string[]|null; system:boolean };
export const userList = (id:string) => executeOperation<{ users:SystemUser[] }>(id, "user.list", {});
export const groupList = (id:string) => executeOperation<{ groups:SystemGroup[] }>(id, "group.list", {});
export const userCreate = (id:string, p:{ username:string; comment?:string; shell:string; create_home:boolean; primary_group?:string; groups?:string[]; ssh_key?:string }) =>
  executeOperation(id, "user.create", p, { confirm: true });
export const userDelete = (id:string, username:string, removeHome = false) => executeOperation(id, "user.delete", { username, remove_home: removeHome || undefined }, { confirm: true });
export const userLock = (id:string, username:string) => executeOperation(id, "user.lock", { username }, { confirm: true });
export const userUnlock = (id:string, username:string) => executeOperation(id, "user.unlock", { username }, { confirm: true });
export const groupCreate = (id:string, name:string, gid?:number) => executeOperation(id, "group.create", { name, gid: gid || undefined }, { confirm: true });
export const groupModifyMembers = (id:string, group:string, add:string[], remove:string[]) =>
  executeOperation(id, "group.modify_members", { group, add: add.length ? add : undefined, remove: remove.length ? remove : undefined }, { confirm: true });

export type FirewallStatus = { engine:string; enabled?:boolean; default_policy?:unknown; message?:string; ssh_ports?:number[]; manageable:boolean };
export type FirewallRule = { id:string; engine:string; action:string; direction:string; proto:string; port:string; source:string; comment:string; raw:string; affects_ssh:boolean };
export type FirewallRuleInput = { action:"allow"|"deny"|"reject"; direction:"in"|"out"; proto:"tcp"|"udp"|"any"; port?:string; source?:string; comment?:string; override?:boolean; rollback_seconds?:number };
export const firewallStatus = (id:string) => executeOperation<FirewallStatus>(id, "firewall.status", {});
export const firewallRules = (id:string) => executeOperation<{ engine:string; rules:FirewallRule[] }>(id, "firewall.rules", {});
export const firewallAddRule = (id:string, r:FirewallRuleInput) => executeOperation(id, "firewall.add_rule", r, { confirm: true, timeoutMs: 10 * 60_000 });
export const firewallDeleteRule = (id:string, ruleId:string, override = false) =>
  executeOperation(id, "firewall.delete_rule", { id: ruleId, override: override || undefined }, { confirm: true, timeoutMs: 10 * 60_000 });
export const firewallToggle = (id:string, enabled:boolean, override = false) =>
  executeOperation(id, "firewall.toggle", { enabled, override: override || undefined }, { confirm: true, timeoutMs: 10 * 60_000 });

// ---------------------------------------------------------------- Phase 6: maintenance
export type MaintStep = { kind:string; unit?:string; image?:string; container?:string; packages?:string[]; journal_days?:number; docker_prune?:boolean; operation?:string; params?:unknown; note?:string };
export type MaintKind = { kind:string; title:string; description:string; available:boolean; reason?:string };
export type Occurrence = { start:string; end:string };
export type MaintenanceWindow = { id:string; title:string; description:string; procedure:string; timezone:string; starts_at:string; ends_at:string;
  recurrence:"none"|"daily"|"weekly"|"monthly"|string; recurrence_until?:string; server_ids:string[]; group_ids:string[]; responsible:string[];
  steps:MaintStep[]; suppress_alerts:boolean; notify_before_minutes:number; status:string; created_by:string; created_at:string; updated_at:string; next_occurrence?:Occurrence };
export type MaintenanceRun = { id:string; window_id:string; window_title:string; occurrence_start:string; occurrence_end:string; status:string;
  server_ids:string[]; suppress_alerts:boolean; message:string; started_at:string; finished_at?:string };
export type MaintRunStep = { id:string; run_id:string; server_id:string; step_index:number; kind:string; label:string; operation_type:string;
  operation_id?:string; status:string; message:string; started_at?:string; finished_at?:string };
export type ServerGroup = { id:string; name:string; description:string; server_ids:string[] };
export type MaintNotification = { id:string; window_id:string; run_id?:string; kind:string; title:string; message:string; recipients:string[]; created_at:string; read_at?:string };
export type WindowInput = { title:string; description:string; procedure:string; timezone:string; start:string; end:string; recurrence:string; until:string;
  server_ids:string[]; group_ids:string[]; responsible:string[]; steps:MaintStep[]; suppress_alerts:boolean; notify_before_minutes:number; confirm?:boolean };
const j = (b:unknown) => ({ method:"POST", body:JSON.stringify(b) });
export const maint = {
  kinds: () => api<{kinds:MaintKind[]}>("/maintenance/kinds"),
  windows: (status="") => api<{windows:MaintenanceWindow[]}>(`/maintenance/windows${status?`?status=${status}`:""}`),
  window: (id:string) => api<{window:MaintenanceWindow; targets:string[]; runs:MaintenanceRun[]; upcoming:Occurrence[]}>(`/maintenance/windows/${id}`),
  preview: (w:WindowInput) => api<{occurrences:Occurrence[]; targets:string[]; actions:{label:string;type:string}[]}>("/maintenance/preview", j(w)),
  save: (w:WindowInput, id?:string) => api<MaintenanceWindow>(id?`/maintenance/windows/${id}`:"/maintenance/windows", { method:id?"PUT":"POST", body:JSON.stringify(w) }),
  cancel: (id:string) => api(`/maintenance/windows/${id}/cancel`, j({})),
  remove: (id:string) => api(`/maintenance/windows/${id}`, { method:"DELETE" }),
  runs: (q:Record<string,string>={}) => api<{runs:MaintenanceRun[]}>(`/maintenance/runs?${new URLSearchParams(q)}`),
  run: (id:string) => api<{run:MaintenanceRun; steps:MaintRunStep[]}>(`/maintenance/runs/${id}`),
  abort: (id:string) => api(`/maintenance/runs/${id}/abort`, j({})),
  notifications: (unread=false) => api<{notifications:MaintNotification[]}>(`/maintenance/notifications${unread?"?unread=true":""}`),
  markRead: (ids:string[]) => api("/maintenance/notifications/read", j({ ids })),
  groups: () => api<{groups:ServerGroup[]}>("/server-groups"),
  saveGroup: (g:{name:string;description:string;server_ids:string[]}, id?:string) => api<ServerGroup>(id?`/server-groups/${id}`:"/server-groups", { method:id?"PUT":"POST", body:JSON.stringify(g) }),
  removeGroup: (id:string) => api(`/server-groups/${id}`, { method:"DELETE" }),
  forServer: (id:string) => api<{in_maintenance:boolean; active:MaintenanceRun[]; upcoming:{window_id:string;title:string;next:Occurrence}[]; history:MaintenanceRun[]}>(`/servers/${id}/maintenance`),
};

// ---------------------------------------------------------------- Phase 7: backups
export type BackupDestKind = "s3"|"r2"|"b2"|"gcs"|"sftp"|"rest";
export type BackupDestConfig = { endpoint?:string; bucket?:string; prefix?:string; region?:string; host?:string; port?:number; user?:string; path?:string; url?:string; account_id?:string };
export type BackupDestSecrets = { access_key_id?:string; secret_access_key?:string; b2_account_id?:string; b2_account_key?:string; google_project_id?:string;
  google_credentials_json?:string; sftp_private_key?:string; sftp_known_hosts?:string; rest_user?:string; rest_password?:string };
export type BackupDestination = { id:string; name:string; kind:BackupDestKind; config:BackupDestConfig; has_credentials:boolean; is_default:boolean; object_lock:boolean;
  status:string; last_tested_at?:string; last_error:string; used_bytes:number; created_by:string; created_at:string; updated_at:string; secrets_set:Record<string,boolean> };
export type BackupPolicy = { id:string; name:string; description:string; kind:string; server_ids:string[]; group_ids:string[]; destination_ids:string[];
  include_paths:string[]; exclude_paths:string[]; targets:string[]; schedule:string; schedule_time:string; timezone:string; window_minutes:number;
  max_concurrent:number; max_retries:number; retry_delay_minutes:number; bandwidth_kbps:number; priority:number;
  keep_last:number; keep_hourly:number; keep_daily:number; keep_weekly:number; keep_monthly:number; keep_yearly:number;
  verify_after:boolean; notify_on_failure:boolean; enabled:boolean; last_scheduled_at?:string; next_run?:string; created_at:string; updated_at:string };
export type BackupPolicyInput = { name:string; description:string; kind:string; server_ids:string[]; group_ids:string[]; destination_ids:string[];
  include_paths:string[]; exclude_paths:string[]; targets:string[]; schedule:string; schedule_time:string; timezone:string; window_minutes:number;
  max_concurrent:number; max_retries:number; retry_delay_minutes:number; bandwidth_kbps:number; priority:number;
  keep_last:number; keep_hourly:number; keep_daily:number; keep_weekly:number; keep_monthly:number; keep_yearly:number; verify_after:boolean; notify_on_failure:boolean; enabled:boolean };
export type BackupJob = { id:string; policy_id?:string; server_id:string; destination_id:string; kind:string; trigger:string; status:string; priority:number; attempt:number;
  retry_after?:string; operation_id?:string; verify_operation_id?:string; progress:number; message:string; error:string; snapshot_id:string;
  files_new:number; files_total:number; bytes_added:number; bytes_processed:number; requested_by:string; created_at:string; started_at?:string; finished_at?:string };
export type RecoveryPoint = { id:string; job_id?:string; policy_id?:string; server_id:string; destination_id:string; snapshot_id:string; kind:string; paths:string[];
  size_bytes:number; added_bytes:number; file_count:number; verification:"unverified"|"integrity_ok"|"restore_tested"|"failed"; verified_at?:string;
  locked:boolean; lock_reason:string; locked_by:string; status:string; created_at:string };
export type BackupNotification = { id:string; job_id?:string; server_id?:string; kind:string; title:string; message:string; created_at:string; read_at?:string };
export type BackupStats = { destinations:number; policies:number; recovery_points:number; stored_bytes:number; running:number; failed_24h:number; succeeded_24h:number; last_success_at?:string };
const bq = (q:Record<string,string|undefined>) => { const u = new URLSearchParams(); for (const [k,v] of Object.entries(q)) if (v) u.set(k,v); const s = u.toString(); return s ? `?${s}` : ""; };
export const backup = {
  kinds: () => api<{kinds:Record<string,string>; encryption_configured:boolean}>("/backups/kinds"),
  stats: (serverId?:string) => api<{stats:BackupStats; next_scheduled?:string}>(`/backups/stats${bq({ server_id: serverId })}`),
  destinations: () => api<{destinations:BackupDestination[]}>("/backups/destinations"),
  saveDestination: (d:{name:string; kind:BackupDestKind; config:BackupDestConfig; secrets:BackupDestSecrets; is_default:boolean; object_lock:boolean}, id?:string) =>
    api<BackupDestination>(id ? `/backups/destinations/${id}` : "/backups/destinations", { method: id ? "PUT" : "POST", body: JSON.stringify(d) }),
  removeDestination: (id:string) => api(`/backups/destinations/${id}`, { method:"DELETE" }),
  testDestination: (id:string, serverId:string) => api<{operation:Operation}>(`/backups/destinations/${id}/test`, j({ server_id: serverId })),
  policies: () => api<{policies:BackupPolicy[]}>("/backups/policies"),
  savePolicy: (p:BackupPolicyInput, id?:string) => api<BackupPolicy>(id ? `/backups/policies/${id}` : "/backups/policies", { method: id ? "PUT" : "POST", body: JSON.stringify(p) }),
  removePolicy: (id:string) => api(`/backups/policies/${id}`, { method:"DELETE" }),
  runPolicy: (id:string, serverId?:string) => api<{jobs:BackupJob[]}>(`/backups/policies/${id}/run`, j(serverId ? { server_id: serverId } : {})),
  jobs: (q:{server_id?:string; policy_id?:string; status?:string; limit?:string} = {}) => api<{jobs:BackupJob[]}>(`/backups/jobs${bq(q)}`),
  job: (id:string) => api<{job:BackupJob; operation?:Operation; verify_operation?:Operation}>(`/backups/jobs/${id}`),
  cancelJob: (id:string) => api(`/backups/jobs/${id}/cancel`, j({})),
  recoveryPoints: (q:{server_id?:string; destination_id?:string; policy_id?:string; limit?:string} = {}) => api<{recovery_points:RecoveryPoint[]}>(`/backups/recovery-points${bq(q)}`),
  lock: (id:string, locked:boolean, reason = "") => api<RecoveryPoint>(`/backups/recovery-points/${id}/lock`, j({ locked, reason })),
  verify: (id:string) => api<{operation:Operation}>(`/backups/recovery-points/${id}/verify`, j({})),
  retentionPreview: (policyId:string) => api<{keep:Record<string,string>; delete:string[]}>(`/backups/retention-preview?policy_id=${policyId}`),
  notifications: () => api<{notifications:BackupNotification[]}>("/backups/notifications"),
  markRead: () => api("/backups/notifications/read", j({})),
  forServer: (id:string) => api<{stats:BackupStats; jobs:BackupJob[]; recovery_points:RecoveryPoint[]; policies:BackupPolicy[]; next_scheduled?:string}>(`/servers/${id}/backups`),
};

// ---------------------------------------------------------------- Phase 8: restore, snapshots, disaster recovery
export type RestoreJob = { id:string; recovery_point_id:string; source_server_id:string; target_server_id:string; destination_id:string; snapshot_id:string;
  kind:string; mode:"original"|"alternate"; target_path:string; paths:string[]; targets:string[]; target_database:string; overwrite:boolean; operation_id?:string;
  status:string; progress:number; message:string; error:string; output:string; files_restored:number; bytes_restored:number; preflight:Record<string,unknown>;
  requested_by:string; confirmed_by:string; created_at:string; started_at?:string; finished_at?:string };
export type RestoreTest = { id:string; recovery_point_id:string; policy_id?:string; server_id:string; destination_id:string; snapshot_id:string; kind:string;
  trigger:string; status:string; operation_id?:string; integrity_ok:boolean; files_verified:number; bytes_verified:number; db_consistent?:boolean;
  duration_seconds:number; backup_age_seconds:number; details:Record<string,unknown>; error:string; requested_by:string; created_at:string; finished_at?:string };
export type RestoreRequest = { target_server_id?:string; mode:"original"|"alternate"; target_path?:string; paths?:string[]; targets?:string[];
  target_database?:string; overwrite?:boolean; dry_run?:boolean };
export type ServerSnapshot = { id:string; server_id:string; name:string; kind:string; provider:string; volume:string; external_id:string; size_bytes:number;
  status:string; operation_id?:string; description:string; error:string; expires_at?:string; created_by:string; created_at:string; updated_at:string };
export type PlanStep = { title:string; detail:string; server_id?:string; kind?:string };
export type PlanContact = { name:string; role:string; phone?:string; email?:string };
export type RecoveryPlan = { id:string; name:string; description:string; tier:"tier1"|"tier2"|"tier3"; server_ids:string[]; group_ids:string[];
  rpo_minutes:number; rto_minutes:number; priority:number; depends_on:string[]; steps:PlanStep[]; contacts:PlanContact[]; notes:string;
  created_by:string; created_at:string; updated_at:string };
export type RunStepState = PlanStep & { done:boolean; done_at?:string; done_by?:string; note?:string };
export type RecoveryRun = { id:string; plan_id:string; kind:"drill"|"incident"; status:string; steps:RunStepState[]; rpo_minutes:number; rto_minutes:number;
  data_loss_seconds?:number; notes?:string; started_by:string; started_at:string; finished_at?:string };
export type ServerRPO = { server_id:string; name:string; tier:string; rpo_minutes:number; last_backup_at?:string; age_seconds?:number; compliant:boolean;
  verification:string; last_restore_test_at?:string; last_restore_test_passed?:boolean };
export type DRHub = { server_count:number; rpo_compliant:number; rpo_compliance_pct:number; tiers:Record<string,number>; active_drills:number;
  active_incidents:number; unverified_points:number; restore_tests_30d:number; restore_passed_30d:number; plans:number; servers:ServerRPO[] };
export const restore = {
  run: (serverId:string, rpId:string, r:RestoreRequest) => api<{job?:RestoreJob; operation:Operation; dry_run?:boolean}>(`/servers/${serverId}/backups/recovery-points/${rpId}/restore`, j(r)),
  test: (serverId:string, rpId:string) => api<{test:RestoreTest; operation:Operation}>(`/servers/${serverId}/backups/recovery-points/${rpId}/test`, j({})),
  jobs: (q:{server_id?:string; status?:string; limit?:string} = {}) => api<{jobs:RestoreJob[]}>(`/restore/jobs${bq(q)}`),
  job: (id:string) => api<RestoreJob | {job:RestoreJob; operation?:Operation}>(`/restore/jobs/${id}`),
  cancel: (id:string) => api(`/restore/jobs/${id}/cancel`, j({})),
  tests: (q:{server_id?:string; policy_id?:string; limit?:string} = {}) => api<{tests:RestoreTest[]}>(`/restore/tests${bq(q)}`),
  intervals: () => api<{intervals:Record<string,number> | {policy_id:string; days:number}[]}>("/backups/policies/restore-test-intervals"),
  setInterval: (policyId:string, days:number) => api<{days:number}>(`/backups/policies/${policyId}/restore-test-interval`, { method:"PUT", body: JSON.stringify({ days }) }),
};
export const snapshots = {
  list: (serverId:string, kind = "") => api<{snapshots:ServerSnapshot[]}>(`/servers/${serverId}/snapshots${bq({ kind })}`),
  create: (serverId:string, s:{kind:string; provider:string; volume:string; name:string; description:string}) =>
    api<{snapshot:ServerSnapshot; operation:Operation}>(`/servers/${serverId}/snapshots`, j(s)),
  discover: (serverId:string) => api<{operation:Operation}>(`/servers/${serverId}/snapshots/discover`, j({})),
  rollback: (serverId:string, id:string) => api<{operation:Operation}>(`/servers/${serverId}/snapshots/${id}/rollback`, j({})),
  remove: (serverId:string, id:string) => api(`/servers/${serverId}/snapshots/${id}`, { method:"DELETE" }),
};
export const dr = {
  hub: () => api<DRHub>("/disaster-recovery/hub"),
  plans: () => api<{plans:RecoveryPlan[]; runs:RecoveryRun[]}>("/disaster-recovery/plans"),
  plan: (id:string) => api<{plan:RecoveryPlan; runs:RecoveryRun[]}>(`/disaster-recovery/plans/${id}`),
  savePlan: (p:Partial<RecoveryPlan>, id?:string) => api<RecoveryPlan>(id ? `/disaster-recovery/plans/${id}` : "/disaster-recovery/plans", { method: id ? "PUT" : "POST", body: JSON.stringify(p) }),
  removePlan: (id:string) => api(`/disaster-recovery/plans/${id}`, { method:"DELETE" }),
  startRun: (planId:string, kind:"drill"|"incident") => api<RecoveryRun>(`/disaster-recovery/plans/${planId}/runs`, j({ kind })),
  run: (id:string) => api<{run:RecoveryRun; plan?:RecoveryPlan}>(`/disaster-recovery/runs/${id}`),
  step: (runId:string, idx:number, done:boolean, note = "") => api<RecoveryRun>(`/disaster-recovery/runs/${runId}/steps/${idx}`, j({ done, note })),
  finish: (runId:string, status:"passed"|"failed"|"aborted", notes = "") => api<RecoveryRun>(`/disaster-recovery/runs/${runId}/finish`, j({ status, notes })),
  /** Downloads the Markdown report (not JSON, so it bypasses api()). */
  exportRun: async (runId:string) => {
    const res = await fetch(`${API_URL}/api/v1/disaster-recovery/runs/${runId}/export`, {
      credentials: "include",
      headers: buildAuthHeaders(),
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`Export failed (${res.status})`);
    return res.text();
  },
};

// Per-server notification channels and alert threshold overrides.
export interface ServerChannel {
  type: "telegram" | "discord" | "slack" | "email" | "webhook" | "pagerduty";
  enabled: boolean;
  config: Record<string, string>;
}
export interface ServerNotificationsConfig {
  inherit_global: boolean;
  channels: ServerChannel[];
  events: { critical: boolean; warning: boolean; backups: boolean; lifecycle: boolean; reports: boolean };
}
export interface ServerAlertRulesConfig {
  inherit_global: boolean;
  cpu_warning_pct: number;
  cpu_critical_pct: number;
  cpu_duration_sec: number;
  memory_warning_pct: number;
  memory_critical_pct: number;
  disk_warning_pct: number;
  disk_critical_pct: number;
  disk_min_free_gb: number;
  heartbeat_timeout_sec: number;
  watchdog_services: string[];
  silenced_until: string | null;
}
export const getServerNotifications = (serverId:string) => api<ServerNotificationsConfig>(`/servers/${serverId}/notifications`);
export const saveServerNotifications = (serverId:string, config:ServerNotificationsConfig) => api<ServerNotificationsConfig>(`/servers/${serverId}/notifications`, { method:"PUT", body:JSON.stringify(config) });
export const testServerNotificationChannel = (serverId:string, channel:ServerChannel) => api<{success:boolean; message:string}>(`/servers/${serverId}/notifications/test`, { method:"POST", body:JSON.stringify(channel) });
export const getServerAlertRules = (serverId:string) => api<ServerAlertRulesConfig>(`/servers/${serverId}/alert-rules`);
export const saveServerAlertRules = (serverId:string, rules:ServerAlertRulesConfig) => {
  const { silenced_until: _s, ...body } = rules;
  void _s;
  return api<ServerAlertRulesConfig>(`/servers/${serverId}/alert-rules`, { method:"PUT", body:JSON.stringify(body) });
};
export const silenceServerAlerts = (serverId:string, minutes:number) => api<ServerAlertRulesConfig>(`/servers/${serverId}/silence`, { method:"POST", body:JSON.stringify({ duration_minutes: minutes }) });

// ---------------------------------------------------------------- Phase 9: global infrastructure & observability
export type AlertMetric = "cpu" | "memory" | "disk" | "agent_offline" | "backup_failure" | "restore_failure" | "maintenance_failure";
export type AlertSeverity = "critical" | "warning" | "info";
export type AlertStatus = "active" | "acknowledged" | "resolved";
export type Alert = { id:string; server_id?:string; server_name?:string; server_host?:string; rule_id?:string; metric:string; severity:AlertSeverity|string; title:string; message:string; value?:number; threshold?:number; status:AlertStatus|string; created_at:string; acknowledged_at?:string; acknowledged_by?:string; resolved_at?:string; assigned_to?:string; assigned_at?:string; escalation_level?:number; escalated_at?:string };
export type AlertSummary = { active:number; critical:number; warning:number; info:number; acknowledged:number; resolved_today:number };
export type AlertRule = { id?:string; name:string; metric:AlertMetric|string; operator:"gt"|"lt"|"eq"|string; threshold:number; duration_seconds:number; severity:AlertSeverity|string; enabled:boolean; created_at?:string };
export const ALERT_METRICS: { value:AlertMetric; label:string }[] = [
  { value:"cpu", label:"CPU usage %" }, { value:"memory", label:"Memory usage %" }, { value:"disk", label:"Disk usage %" },
  { value:"agent_offline", label:"Agent offline (seconds)" }, { value:"backup_failure", label:"Backup failures" },
  { value:"restore_failure", label:"Restore test failures" }, { value:"maintenance_failure", label:"Maintenance failures" },
  { value:"disk_health" as AlertMetric, label:"Fullest filesystem %" }, { value:"network" as AlertMetric, label:"Network throughput (Mbit/s)" },
  { value:"service_failure" as AlertMetric, label:"Failed systemd services" }, { value:"certificate_expiry" as AlertMetric, label:"TLS certificate days left" },
];
export type NotificationChannelType = "slack" | "discord" | "telegram" | "email" | "webhook";
export type NotificationChannel = { id?:string; name:string; type:NotificationChannelType|string; config_json:Record<string, unknown>; enabled:boolean; created_at?:string };
export const CHANNEL_TYPES: { value:NotificationChannelType; label:string; secretKeys:string[] }[] = [
  { value:"slack", label:"Slack", secretKeys:[] },
  { value:"discord", label:"Discord", secretKeys:[] },
  { value:"telegram", label:"Telegram", secretKeys:["bot_token"] },
  { value:"email", label:"Email (SMTP)", secretKeys:["smtp_password"] },
  { value:"webhook", label:"Generic webhook", secretKeys:["secret"] },
];
export type IntegrationType = "prometheus" | "grafana" | "loki" | "alertmanager" | "opentelemetry" | "alloy" | "node_exporter" | "cadvisor";
export type ObservabilityIntegration = { id?:string; name:string; type:IntegrationType|string; url:string; api_token?:string; has_token:boolean; config_json:Record<string, unknown>; enabled:boolean; health_status:"healthy"|"degraded"|"down"|"unknown"|string; last_checked_at?:string; created_at?:string };
export const INTEGRATION_TYPES: { value:IntegrationType; label:string }[] = [
  { value:"prometheus", label:"Prometheus" }, { value:"grafana", label:"Grafana" }, { value:"loki", label:"Loki" },
  { value:"alertmanager", label:"Alertmanager" }, { value:"opentelemetry", label:"OpenTelemetry" },
  { value:"alloy", label:"Grafana Alloy" }, { value:"node_exporter", label:"Node Exporter" }, { value:"cadvisor", label:"cAdvisor" },
];
export type FleetGroup = { id:string; name:string; description:string; color:string; server_count:number; created_at:string };
export type ServerEnvironment = "production" | "staging" | "development" | "testing";
export const ENVIRONMENTS: ServerEnvironment[] = ["production", "staging", "development", "testing"];
export type ServerPlacement = { server_id:string; group_id?:string; environment:ServerEnvironment|string; role?:string; tags?:string[] };
export const SERVER_ROLES = ["general","web","api","application","database","storage","mail","worker"];
export type BulkAction = "set_role"|"add_tag"|"remove_tag"|"set_tags"|"set_environment"|"set_group";
export type HistoryPoint = { t:string; cpu_avg?:number|null; memory_avg?:number|null };
export type PromTargetGroup = { targets:string[]; labels:Record<string, string> };
export type ChannelTestResult = { ok:boolean; status_code?:number; error?:string };
export type IntegrationTestResult = { health_status:string; status_code:number; latency_ms:number; message:string };

const alertsQ = (q:Record<string, string|number|undefined>) => { const u = new URLSearchParams(); for (const [k,v] of Object.entries(q)) if (v !== undefined && v !== "") u.set(k, String(v)); const s = u.toString(); return s ? `?${s}` : ""; };

export const alerts = {
  list: (q:{ status?:string; severity?:string; server_id?:string; limit?:number; offset?:number } = {}) => api<{ alerts:Alert[] }>(`/alerts${alertsQ(q)}`),
  summary: () => api<AlertSummary>("/alerts/summary"),
  ack: (id:string) => api<{ status:string }>(`/alerts/${id}/ack`, j({})),
  resolve: (id:string) => api<{ status:string }>(`/alerts/${id}/resolve`, j({})),
  rules: () => api<{ rules:AlertRule[] }>("/alert-rules"),
  saveRule: (rule:AlertRule, id?:string) =>
    api<AlertRule>(id ? `/alert-rules/${encodeURIComponent(id)}` : "/alert-rules", { method: id ? "PUT" : "POST", body: JSON.stringify(rule) }),
  deleteRule: (id:string) => api(`/alert-rules/${encodeURIComponent(id)}`, { method:"DELETE" }),
  assign: (id:string, assignee:string) => api<{ status:string; assigned_to:string }>(`/alerts/${id}/assign`, j({ assignee })),
};
export const notifications = {
  channels: () => api<{ channels:NotificationChannel[] }>("/notifications/channels"),
  saveChannel: (ch:NotificationChannel, id?:string) =>
    api<NotificationChannel>(id ? `/notifications/channels/${encodeURIComponent(id)}` : "/notifications/channels", { method: id ? "PUT" : "POST", body: JSON.stringify(ch) }),
  deleteChannel: (id:string) => api(`/notifications/channels/${encodeURIComponent(id)}`, { method:"DELETE" }),
  testChannel: (id:string) => api<ChannelTestResult>(`/notifications/channels/${encodeURIComponent(id)}/test`, j({})),
};
export const observability = {
  integrations: () => api<{ integrations:ObservabilityIntegration[] }>("/observability/integrations"),
  saveIntegration: (o:ObservabilityIntegration, id?:string) =>
    api<ObservabilityIntegration>(id ? `/observability/integrations/${encodeURIComponent(id)}` : "/observability/integrations", { method: id ? "PUT" : "POST", body: JSON.stringify(o) }),
  deleteIntegration: (id:string) => api(`/observability/integrations/${encodeURIComponent(id)}`, { method:"DELETE" }),
  testIntegration: (id:string) => api<IntegrationTestResult>(`/observability/integrations/${encodeURIComponent(id)}/test`, j({})),
  prometheusTargets: () => api<PromTargetGroup[]>("/observability/prometheus/targets"),
};
export const globalSettings = {
  get: async (key:string):Promise<Record<string, unknown>> => {
    const v = await api<Record<string, unknown>>(`/settings/global/${encodeURIComponent(key)}`);
    return v ?? {};
  },
  put: (key:string, value:Record<string, unknown>) =>
    api<Record<string, unknown>>(`/settings/global/${encodeURIComponent(key)}`, { method:"PUT", body: JSON.stringify(value) }),
};
export const fleet = {
  groups: () => api<{ groups:FleetGroup[] }>("/fleet/groups"),
  createGroup: (name:string, description = "", color = "#3b82f6") => api<FleetGroup>("/fleet/groups", j({ name, description, color })),
  deleteGroup: (id:string) => api(`/fleet/groups/${encodeURIComponent(id)}`, { method:"DELETE" }),
  placements: () => api<{ placements:ServerPlacement[] }>("/fleet/placements"),
  assign: (serverId:string, groupId:string|null, environment:ServerEnvironment|string) =>
    api(`/servers/${encodeURIComponent(serverId)}/group`, { method:"PUT", body: JSON.stringify({ group_id: groupId, environment }) }),
  bulk: (serverIds:string[], action:BulkAction, value:unknown) =>
    api<{ results:{server_id:string; ok:boolean; error?:string}[]; succeeded:number; failed:number }>("/fleet/bulk", j({ server_ids: serverIds, action, value })),
  history: (serverIds:string[], range:string) =>
    api<{ range:string; series:Record<string, { points:HistoryPoint[] }> }>(`/fleet/metrics/history?server_ids=${serverIds.join(",")}&range=${encodeURIComponent(range)}`),
};
export async function downloadAuditExport(format:"csv"|"json", q:{ server_id?:string; action_prefix?:string } = {}) {
  const u = new URLSearchParams({ format }); if (q.server_id) u.set("server_id", q.server_id); if (q.action_prefix) u.set("action_prefix", q.action_prefix);
  const res = await fetch(`${API_URL}/api/v1/audit/export?${u}`, {
    credentials: "include",
    headers: buildAuthHeaders(),
  });
  if (!res.ok) throw new Error(`Export failed (${res.status})`);
  const blob = await res.blob(); const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = `activity-${new Date().toISOString().slice(0,19).replace(/[:T]/g,"")}.${format}`; a.click(); URL.revokeObjectURL(a.href);
}

// ---------------------------------------------------------------- Agent self-update
export type AgentRelease = { tag:string; version:string; name:string; notes:string; prerelease:boolean; published_at:string; url:string; checksums:Record<string,string> };
export type AgentReleasesResponse = { current_version:string; arch:string; repo:string; releases:AgentRelease[]; latest?:AgentRelease; update_available:boolean; error?:string };
export const getAgentReleases = (serverId:string, refresh = false) =>
  api<AgentReleasesResponse>(`/servers/${encodeURIComponent(serverId)}/agent/releases${refresh ? "?refresh=1" : ""}`);
export const requestAgentUpdate = (serverId:string, version:string) =>
  api<Operation>(`/servers/${encodeURIComponent(serverId)}/agent/update`, { method:"POST", body:JSON.stringify({ version, confirm:true }) });
