import { getStoredToken, clearStoredAuth } from "./auth";
export const API_URL = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:8080").replace(/\/$/, "");
export type ServerStatus = "pending" | "online" | "stale" | "offline" | "disconnected";
export type Server = { id:string; name:string; kind:string; host:string; os:string; status:ServerStatus|string; last_seen?:string; created_at:string; hostname?:string; kernel?:string; arch?:string; cpu_model?:string; logical_cores?:number; memory_total_bytes?:number; boot_time?:string; agent_version?:string; last_collected_at?:string; heartbeat_age_seconds?:number; agent_disconnected?:boolean };
export async function api<T>(path:string, init?:RequestInit):Promise<T> {
  const token = typeof window !== "undefined" ? getStoredToken() : null;
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(init?.headers as Record<string, string>),
  };
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }
  const res = await fetch(`${API_URL}/api/v1${path}`, {
    ...init,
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
    if (res.status === 401 && typeof window !== "undefined" && !path.startsWith("/auth/login")) {
      clearStoredAuth();
      const current = window.location.pathname + window.location.search;
      if (!current.startsWith("/auth")) {
        window.location.href = `/auth?next=${encodeURIComponent(current)}`;
      }
    }
    throw new Error(errorMsg);
  }
  return res.json();
}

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
