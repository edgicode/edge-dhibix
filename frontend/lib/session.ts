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

export interface SelectedAccountResult {
  id?: string;
  user_id?: string;
  session_id?: string;
  slot_index?: number;
  account_context?: {
    id: string;
    user_id: string;
    session_id: string;
    slot_index: number;
  };
  context?: { context_token: string; slot_index: number };
  context_token: string;
  tokens?: { access_token?: string; refresh_token?: string };
}

const SERVER_BASE = (
  process.env.NEXT_PUBLIC_SERVER_BASE_URL ?? "https://server.edgicode.com"
).replace(/\/$/, "");

export const ACCOUNTS_UI = (
  process.env.NEXT_PUBLIC_ACCOUNTS_BASE_URL ??
  process.env.NEXT_PUBLIC_EDGICODE_ACCOUNTS_URL ??
  "https://accounts.edgicode.com"
).replace(/\/$/, "");

const DHIBIX_BASE = (
  process.env.NEXT_PUBLIC_APP_URL ??
  process.env.NEXT_PUBLIC_DHIBIX_URL ??
  "https://dhibix.edgicode.com"
).replace(/\/$/, "");

const STORAGE_KEY_CTX = "edgicode_dhibix_context_token";
const STORAGE_KEY_UID = "edgicode_dhibix_user_id";

export function getTabContextToken(): string | null {
  return typeof window === "undefined" ? null : sessionStorage.getItem(STORAGE_KEY_CTX);
}

export function getTabUserId(): string | null {
  return typeof window === "undefined" ? null : sessionStorage.getItem(STORAGE_KEY_UID);
}

export function setTabSession(contextToken: string, userId?: string) {
  if (typeof window === "undefined") return;
  sessionStorage.setItem(STORAGE_KEY_CTX, contextToken);
  if (userId) {
    sessionStorage.setItem(STORAGE_KEY_UID, userId);
  }
}

export function clearTabSession() {
  if (typeof window === "undefined") return;
  sessionStorage.removeItem(STORAGE_KEY_CTX);
  sessionStorage.removeItem(STORAGE_KEY_UID);
}

async function readData<T>(res: Response): Promise<T> {
  const json = await res.json().catch(() => null);
  if (!res.ok || json?.success === false) {
    const error = new Error(json?.error?.message || json?.message || `Request failed (${res.status})`);
    Object.assign(error, { status: res.status });
    throw error;
  }
  return (json?.data ?? json) as T;
}

/** The browser cookie groups accounts; it is HttpOnly and shared by Edgicode subdomains. */
export async function fetchBrowserAccounts(): Promise<BrowserAccount[]> {
  const res = await fetch(`${SERVER_BASE}/api/v1/auth/accounts`, {
    credentials: "include",
    cache: "no-store",
    headers: { Accept: "application/json" },
  });
  if (res.status === 401) return [];
  const value = await readData<BrowserAccount[] | { accounts?: BrowserAccount[] }>(res);
  return Array.isArray(value) ? value : value.accounts ?? [];
}

/** Mint an isolated context for this tab; never put this token in localStorage or a cookie. */
export async function selectBrowserAccount(accountId: string): Promise<SelectedAccountResult> {
  const res = await fetch(`${SERVER_BASE}/api/v1/auth/accounts/select`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ account_id: accountId, application_id: "edgicode-dhibix", label: "dhibix-tab" }),
  });
  const result = await readData<SelectedAccountResult>(res);
  const token = result.context_token ?? result.context?.context_token;
  if (!token) throw new Error("The account service did not return a tab context.");
  const resolvedUserId = result.user_id ?? result.account_context?.user_id ?? accountId;
  const resolvedSlotIndex = result.slot_index ?? result.account_context?.slot_index ?? result.context?.slot_index;
  setTabSession(token, resolvedUserId);
  return {
    ...result,
    context_token: token,
    user_id: resolvedUserId,
    slot_index: resolvedSlotIndex,
  };
}

export function redirectToSignIn() {
  if (typeof window === "undefined") return;
  const continueUrl = encodeURIComponent(window.location.href);
  window.location.replace(`${ACCOUNTS_UI}/signin?continue=${continueUrl}`);
}

export function redirectToAccountsChooser() {
  if (typeof window === "undefined") return;
  const params = new URLSearchParams({
    continue: `${DHIBIX_BASE}/u/{slot}`,
  });
  window.location.replace(`${ACCOUNTS_UI}/choose-account?${params.toString()}`);
}

export function redirectToChangePassword(slotIndex?: number) {
  if (typeof window === "undefined") return;
  const params = new URLSearchParams({ continue: window.location.href });
  if (typeof slotIndex === "number" && !Number.isNaN(slotIndex)) {
    params.set("slot", String(slotIndex));
  }
  window.location.replace(`${ACCOUNTS_UI}/change-password?${params.toString()}`);
}

export async function validateTabContext(): Promise<boolean> {
  const token = getTabContextToken();
  if (!token) return false;
  const res = await fetch(`${SERVER_BASE}/api/v1/auth/me`, {
    credentials: "include",
    cache: "no-store",
    headers: { Accept: "application/json", "X-Account-Context": token },
  });
  return res.ok;
}
