export const API_URL = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:8080").replace(/\/$/, "");
export type Server = { id:string; name:string; kind:string; host:string; os:string; status:string; last_seen?:string; created_at:string };
export async function api<T>(path:string, init?:RequestInit):Promise<T> {
  const res = await fetch(`${API_URL}/api/v1${path}`, { ...init, headers: { "Content-Type":"application/json", ...init?.headers }, cache:"no-store" });
  if (!res.ok) { const body = await res.json().catch(()=>({})); throw new Error(body.error || `API error ${res.status}`); }
  return res.json();
}

export type DiskMetric = { device:string; mount_point:string; fs_type:string; total_bytes:number; used_bytes:number; available_bytes:number; used_percent:number };
export type InterfaceMetric = { name:string; addresses?:string[]; rx_bytes:number; tx_bytes:number; rx_packets:number; tx_packets:number; rx_errors:number; tx_errors:number; rx_bytes_per_sec:number; tx_bytes_per_sec:number };
export type Snapshot = {
  collected_at:string;
  cpu:{ usage_percent:number; cores:number; per_core_percent?:number[] };
  memory:{ total_bytes:number; used_bytes:number; available_bytes:number; free_bytes:number; cached_bytes:number; buffers_bytes:number; used_percent:number };
  swap:{ total_bytes:number; used_bytes:number; available_bytes:number; used_percent:number };
  disks:DiskMetric[];
  network:{ interfaces:InterfaceMetric[]; rx_bytes_per_sec:number; tx_bytes_per_sec:number; rate_valid:boolean };
  system:{ hostname:string; os:string; kernel:string; arch:string; cpu_model:string; logical_cores:number; load1:number; load5:number; load15:number; uptime_seconds:number; boot_time:number };
  errors?:string[];
};
export type LatestMetrics = { collected_at:string; received_at:string; agent_version:string; status:string; stale:boolean; age_seconds:number; metrics:Snapshot };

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
