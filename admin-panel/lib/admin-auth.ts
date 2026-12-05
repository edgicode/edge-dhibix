export type AdminRole = "super_admin" | "admin" | "auditor";
export type AdminPrincipal = { admin_id: string; username: string; role: AdminRole };
export const API_BASE = (process.env.NEXT_PUBLIC_API_BASE_URL || "https://dhibix-api.edgicode.com").replace(/\/$/, "");
export const CENTRAL_SERVER = (process.env.NEXT_PUBLIC_CENTRAL_SERVER_URL || "https://server.edgicode.com").replace(/\/$/, "");

export function loginURL(next: string): string {
 const url = new URL("https://company-admin.edgicode.com/login");
 url.searchParams.set("next", next);
 return url.toString();
}

export function parsePrincipal(value: unknown): AdminPrincipal {
 if (!value || typeof value !== "object") throw new Error("Invalid administrator response.");
 const p = value as Record<string, unknown>;
 if (typeof p.admin_id !== "string" || !p.admin_id.trim() || typeof p.username !== "string" || !p.username.trim() ||
     (p.role !== "super_admin" && p.role !== "admin" && p.role !== "auditor")) throw new Error("Invalid administrator response.");
 return { admin_id: p.admin_id, username: p.username, role: p.role };
}

export class SessionError extends Error {
 constructor(public status: number, message: string) { super(message); }
}

export async function currentAdmin(signal?: AbortSignal): Promise<AdminPrincipal> {
 const res = await fetch(`${API_BASE}/api/v1/admin/auth/me`, { credentials: "include", cache: "no-store", ...(signal ? { signal } : {}) });
 if (res.status === 401) throw new SessionError(401, "Administrator sign-in required.");
 if (!res.ok) throw new SessionError(res.status, res.status === 403 ? "Administrator access denied." : "Unable to verify your session. Please retry.");
 return parsePrincipal(await res.json());
}

export async function logoutAdmin(): Promise<void> {
 // Central owns the HttpOnly domain cookie and session revocation; JavaScript cannot clear it.
 const res = await fetch(`${CENTRAL_SERVER}/api/v1/admin/auth/logout`, {
  method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: "{}",
 });
 if (res.status === 401) return; // Already expired or revoked.
 if (!res.ok) throw new Error("Sign out failed. Please retry.");
 const body = await res.json();
 if (body?.success === false || body?.data?.logged_out !== true) throw new Error("Sign out was not confirmed. Please retry.");
}
