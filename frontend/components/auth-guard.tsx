"use client";

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import {
  ACCOUNTS_UI,
  BrowserAccount,
  clearTabSession,
  fetchBrowserAccounts,
  getTabUserId,
  redirectToAccountsChooser,
  redirectToChangePassword,
  redirectToSignIn,
  selectBrowserAccount,
  validateTabContext,
} from "../lib/session";
import type { User } from "../lib/auth";
import { ApiError, fetchDhibixMe } from "../lib/api";
import { stripSlotPrefix } from "../lib/tab-path";

interface SessionContextType {
  accounts: BrowserAccount[];
  currentAccount: BrowserAccount | null;
  user: User | null;
  slotIndex: number;
  loading: boolean;
  accessError: string | null;
  switchAccount: (accountId: string) => void;
  addAccount: () => void;
  retrySession: () => Promise<void>;
}

const SessionContext = createContext<SessionContextType | null>(null);

function isUnavailableError(err: unknown): boolean {
  if (!(err instanceof ApiError)) return true;
  return err.status >= 500 || err.status === 0;
}

export function SessionProvider({
  slotIndex,
  children,
}: {
  slotIndex: number;
  children: React.ReactNode;
}) {
  const [accounts, setAccounts] = useState<BrowserAccount[]>([]);
  const [currentAccount, setCurrentAccount] = useState<BrowserAccount | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [retrying, setRetrying] = useState(false);
  const [accessError, setAccessError] = useState<string | null>(null);
  const [accessUnavailable, setAccessUnavailable] = useState(false);
  const reconcilingRef = useRef(false);

  const reconcile = useCallback(
    async (initial = false): Promise<boolean> => {
      if (reconcilingRef.current) return false;
      reconcilingRef.current = true;
      try {
        const list = (await fetchBrowserAccounts()).sort((a, b) => a.slot_index - b.slot_index);
        setAccounts(list);

        if (!list.length) {
          clearTabSession();
          redirectToAccountsChooser();
          return false;
        }

        const savedUserId = getTabUserId();
        let target = savedUserId ? list.find((a) => a.user_id === savedUserId) : undefined;

        // A new tab has no tab-local identity: bind it to the URL's requested slot.
        if (!savedUserId && initial) {
          target = list.find((a) => a.slot_index === slotIndex);
        }
        if (!target && !savedUserId) {
          target = list[0];
        }

        // A previously authenticated account that disappeared was signed out elsewhere.
        if (savedUserId && !target) {
          clearTabSession();
          redirectToAccountsChooser();
          return false;
        }
        if (!target) {
          redirectToSignIn();
          return false;
        }

        const contextValid =
          savedUserId === target.user_id && (await validateTabContext().catch(() => false));
        if (!contextValid) {
          const selected = await selectBrowserAccount(target.user_id);
          if (!selected.context_token) {
            throw new Error("Unable to establish the selected account context.");
          }
        }

        if (target.must_change_password) {
          redirectToChangePassword(target.slot_index);
          return false;
        }

        setCurrentAccount(target);
        if (target.slot_index !== slotIndex) {
          const stripped = stripSlotPrefix(window.location.pathname);
          const nextPath = stripped === "/" ? "" : stripped;
          window.location.replace(
            `/u/${target.slot_index}${nextPath}${window.location.search}${window.location.hash}`,
          );
          return false;
        }

        const loadProfile = async () => {
          try {
            return await fetchDhibixMe();
          } catch (err) {
            if (err instanceof ApiError && err.status === 401) {
              await selectBrowserAccount(target.user_id);
              return await fetchDhibixMe();
            }
            throw err;
          }
        };

        try {
          const profile = await loadProfile();
          setUser(profile);
          setAccessError(null);
          setAccessUnavailable(false);
        } catch (err) {
          setUser(null);
          const unavailable = isUnavailableError(err);
          setAccessUnavailable(unavailable);
          const rawMsg =
            err instanceof Error ? err.message : "Unable to load Edge Dhibix administrator profile.";
          setAccessError(
            unavailable && rawMsg === "Failed to fetch"
              ? "Unable to reach the Edge Dhibix API server. Please retry in a moment."
              : rawMsg,
          );
        }
        return true;
      } finally {
        reconcilingRef.current = false;
      }
    },
    [slotIndex],
  );

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      let ready = false;
      try {
        ready = await reconcile(true);
      } catch (error) {
        console.error("Edge Dhibix session bootstrap failed:", error);
        if (!cancelled) redirectToSignIn();
      } finally {
        if (!cancelled && ready) setLoading(false);
      }
    };
    void run();

    const check = () => {
      if (document.visibilityState === "visible") {
        void reconcile(false).catch(() => {});
      }
    };
    const onAuthExpired = () => {
      void reconcile(false).catch(() => redirectToSignIn());
    };
    window.addEventListener("focus", check);
    window.addEventListener("edgicode:auth-expired", onAuthExpired);
    document.addEventListener("visibilitychange", check);
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") check();
    }, 15000);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
      window.removeEventListener("focus", check);
      window.removeEventListener("edgicode:auth-expired", onAuthExpired);
      document.removeEventListener("visibilitychange", check);
    };
  }, [reconcile]);

  const switchAccount = useCallback(
    (accountId: string) => {
      const account = accounts.find((item) => item.user_id === accountId);
      if (!account) return;
      // noopener prevents copying the opener's sessionStorage into the new tab.
      window.open(`/u/${account.slot_index}`, "_blank", "noopener,noreferrer");
    },
    [accounts],
  );

  const addAccount = useCallback(() => {
    const continueUrl = encodeURIComponent(window.location.origin + "/u/{slot}");
    const tab = window.open(`${ACCOUNTS_UI}/signin?continue=${continueUrl}&add=1`, "_blank");
    if (tab) tab.opener = null;
  }, []);

  const retrySession = useCallback(async () => {
    setRetrying(true);
    try {
      await reconcile(false);
    } finally {
      setRetrying(false);
    }
  }, [reconcile]);

  return (
    <SessionContext.Provider
      value={{
        accounts,
        currentAccount,
        user,
        slotIndex,
        loading,
        accessError,
        switchAccount,
        addAccount,
        retrySession,
      }}
    >
      {loading ? (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            minHeight: "100vh",
            color: "var(--muted)",
            fontSize: 13,
          }}
        >
          Verifying Edgicode session...
        </div>
      ) : accessError && !user ? (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            minHeight: "100vh",
            padding: 24,
          }}
        >
          <div className="card" style={{ maxWidth: 460, width: "100%", textAlign: "center", padding: 28 }}>
            <h1 style={{ fontSize: 18, margin: "0 0 8px", color: "#ffffff" }}>
              {accessUnavailable
                ? "Edge Dhibix API temporarily unavailable"
                : "Edge Dhibix access unavailable"}
            </h1>
            <p className="muted" style={{ fontSize: 13, margin: "0 0 18px" }}>
              {accessError}
            </p>
            <div style={{ display: "flex", justifyContent: "center", gap: 10, flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn"
                disabled={retrying}
                onClick={() => void retrySession()}
              >
                {retrying ? "Retrying..." : "Retry"}
              </button>
              {!accessUnavailable && (
                <>
                  {accounts
                    .filter((a) => a.user_id !== currentAccount?.user_id)
                    .map((acc) => (
                      <button
                        key={acc.user_id}
                        type="button"
                        className="btn secondary"
                        onClick={() => switchAccount(acc.user_id)}
                      >
                        Switch to {acc.email}
                      </button>
                    ))}
                  <button type="button" className="btn secondary" onClick={addAccount}>
                    Add another account
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      ) : (
        children
      )}
    </SessionContext.Provider>
  );
}

export function useSession() {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error("useSession must be used within SessionProvider");
  return ctx;
}

export function useAuth() {
  return useSession();
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
