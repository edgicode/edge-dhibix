export const API_URL = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:8080").replace(/\/$/, "");
export type Server = { id:string; name:string; kind:string; host:string; os:string; status:string; last_seen?:string; created_at:string };
export async function api<T>(path:string, init?:RequestInit):Promise<T> {
  const res = await fetch(`${API_URL}/api/v1${path}`, { ...init, headers: { "Content-Type":"application/json", ...init?.headers }, cache:"no-store" });
  if (!res.ok) { const body = await res.json().catch(()=>({})); throw new Error(body.error || `API error ${res.status}`); }
  return res.json();
}
