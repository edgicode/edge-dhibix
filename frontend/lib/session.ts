export interface BrowserAccount {
  user_id: string;
  session_id: string;
  slot_index: number;
  email: string;
  username: string;
  display_name: string;
  avatar_url?: string;
  status: string;
  must_change_password?: boolean;
  last_active: string;
  expires_at: string;
  is_current?: boolean;
}

export interface OAuthUser {
  id: string;
  central_user_id?: string | null;
  username: string;
  email: string;
  display_name?: string;
  given_name: string;
  surname: string;
  role: string;
  active: boolean;
}

export interface OAuthRefreshResult {
  accessToken: string;
  expiresIn?: number;
  scope?: string;
  user: OAuthUser;
}

export const API_URL = (
  process.env.NEXT_PUBLIC_API_URL ?? "https://dhibix-api.edgicode.com"
).replace(/\/$/, "");

export const ACCOUNTS_UI = (
  process.env.NEXT_PUBLIC_ACCOUNTS_BASE_URL ??
  process.env.NEXT_PUBLIC_EDGICODE_ACCOUNTS_URL ??
  "https://accounts.edgicode.com"
).replace(/\/$/, "");

// Keep short-lived OAuth access tokens strictly in JS memory (never localStorage/sessionStorage).
let memoryAccessToken: string | null = null;
let memoryRefreshPromise: Promise<OAuthRefreshResult | null> | null = null;

export function getAccessToken(): string | null {
  return memoryAccessToken;
}

export function setAccessToken(token: string | null) {
  memoryAccessToken = token && token.trim() ? token.trim() : null;
}

export function clearOAuthSession() {
  memoryAccessToken = null;
}

export function toBrowserAccount(user: OAuthUser, slotIndex = 0): BrowserAccount {
  const now = new Date().toISOString();
  return {
    user_id: user.id,
    session_id: "oauth",
    slot_index: slotIndex,
    email: user.email,
    username: user.username,
    display_name: user.display_name || [user.given_name, user.surname].filter(Boolean).join(" ") || user.email,
    status: user.active ? "active" : "inactive",
    last_active: now,
    expires_at: now,
    is_current: true,
  };
}

/** Refreshes the OAuth access token via the backend's HttpOnly `dhibix_rt` cookie. */
export async function refreshOAuthSession(): Promise<OAuthRefreshResult | null> {
  if (memoryRefreshPromise) return memoryRefreshPromise;
  memoryRefreshPromise = (async () => {
    try {
      const res = await fetch(`${API_URL}/api/v1/auth/refresh`, {
        method: "POST",
        credentials: "include",
        headers: { Accept: "application/json" },
        cache: "no-store",
      });
      if (!res.ok) {
        clearOAuthSession();
        return null;
      }
      const data = (await res.json()) as OAuthRefreshResult;
      if (data?.accessToken) {
        setAccessToken(data.accessToken);
      }
      return data;
    } catch {
      return null;
    } finally {
      memoryRefreshPromise = null;
    }
  })();
  return memoryRefreshPromise;
}

/** Revokes the refresh token on the backend and clears in-memory auth state. */
export async function logoutOAuth(): Promise<void> {
  try {
    await fetch(`${API_URL}/api/v1/auth/logout`, {
      method: "POST",
      credentials: "include",
      cache: "no-store",
    });
  } finally {
    clearOAuthSession();
  }
}

/** Redirects the browser to start Edgicode OAuth 2.0 PKCE sign-in via the API backend. */
export function redirectToSignIn(returnTo?: string) {
  if (typeof window === "undefined") return;
  const target = returnTo || window.location.href;
  const params = new URLSearchParams({ return_to: target });
  window.location.replace(`${API_URL}/api/v1/auth/login?${params.toString()}`);
}
