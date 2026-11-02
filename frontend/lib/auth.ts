export interface User {
  id: string;
  username: string;
  email: string;
  given_name: string;
  surname: string;
  role: string;
  must_change_password: boolean;
}

export interface LoginResponse {
  token: string;
  expires_at: string;
  expires_in_seconds: number;
  user: User;
}

const TOKEN_KEY = "server_admin_token";
const USER_KEY = "server_admin_user";
const EXP_KEY = "server_admin_expires_at";

export function getStoredToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(TOKEN_KEY) || getCookie(TOKEN_KEY);
}

export function getStoredUser(): User | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function getStoredExpiresAt(): number | null {
  if (typeof window === "undefined") return null;
  const raw = localStorage.getItem(EXP_KEY);
  if (!raw) return null;
  const num = parseInt(raw, 10);
  return isNaN(num) ? null : num;
}

export function isSessionExpired(): boolean {
  const exp = getStoredExpiresAt();
  if (!exp) return true;
  return Date.now() >= exp;
}

export function setStoredAuth(token: string, user: User, expiresAtIso: string): void {
  if (typeof window === "undefined") return;
  const expMs = new Date(expiresAtIso).getTime() || Date.now() + 3600 * 1000;
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
  localStorage.setItem(EXP_KEY, expMs.toString());

  // Store 1-hour cookie for SSR / Next.js middleware
  const maxAge = Math.max(0, Math.floor((expMs - Date.now()) / 1000));
  document.cookie = `${TOKEN_KEY}=${encodeURIComponent(token)}; Path=/; Max-Age=${maxAge}; SameSite=Lax`;
}

export function updateStoredUser(updates: Partial<User>): User | null {
  if (typeof window === "undefined") return null;
  const current = getStoredUser();
  if (!current) return null;
  const updated = { ...current, ...updates };
  localStorage.setItem(USER_KEY, JSON.stringify(updated));
  return updated;
}

export function clearStoredAuth(): void {
  if (typeof window === "undefined") return;
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
  localStorage.removeItem(EXP_KEY);
  document.cookie = `${TOKEN_KEY}=; Path=/; Max-Age=0; SameSite=Lax`;
}

function getCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie.match(new RegExp("(^|;\\s*)(" + name + ")=([^;]*)"));
  return match ? decodeURIComponent(match[3]) : null;
}
