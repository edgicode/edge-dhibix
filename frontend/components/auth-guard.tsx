"use client";

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import {
  BrowserAccount,
  clearOAuthSession,
  logoutOAuth,
  redirectToSignIn,
  refreshOAuthSession,
  toBrowserAccount,
} from "../lib/session";
import type { User } from "../lib/auth";
import { ApiError, fetchDhibixMe } from "../lib/api";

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
  signOut: () => Promise<void>;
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

  const reconcile = useCallback(async (): Promise<boolean> => {
    if (reconcilingRef.current) return false;
    reconcilingRef.current = true;
    try {
      const profile = await fetchDhibixMe();
      const account = toBrowserAccount(profile, slotIndex);
      setUser(profile);
      setCurrentAccount(account);
      setAccounts([account]);
      setAccessError(null);
      setAccessUnavailable(false);
      return true;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        const refreshed = await refreshOAuthSession();
        if (refreshed?.user) {
          const account = toBrowserAccount(refreshed.user, slotIndex);
          setUser(refreshed.user);
          setCurrentAccount(account);
          setAccounts([account]);
          setAccessError(null);
          setAccessUnavailable(false);
          return true;
        }
        clearOAuthSession();
        redirectToSignIn();
        return false;
      }
      const unavailable = isUnavailableError(err);
      setUser(null);
      setAccessUnavailable(unavailable);
      const rawMsg =
        err instanceof Error ? err.message : "Unable to load Edge Dhibix user profile.";
      setAccessError(
        unavailable && rawMsg === "Failed to fetch"
          ? "Unable to reach the Edge Dhibix API server. Please retry in a moment."
          : rawMsg,
      );
      return true;
    } finally {
      reconcilingRef.current = false;
    }
  }, [slotIndex]);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      let ready = false;
      try {
        ready = await reconcile();
      } catch (error) {
        console.error("Edge Dhibix OAuth bootstrap failed:", error);
        if (!cancelled) redirectToSignIn();
      } finally {
        if (!cancelled && ready) setLoading(false);
      }
    };
    void run();

    const onAuthExpired = () => {
      void reconcile();
    };
    window.addEventListener("edgicode:auth-expired", onAuthExpired);
    return () => {
      cancelled = true;
      window.removeEventListener("edgicode:auth-expired", onAuthExpired);
    };
  }, [reconcile]);

  const switchAccount = useCallback(() => {
    redirectToSignIn();
  }, []);

  const addAccount = useCallback(() => {
    redirectToSignIn();
  }, []);

  const retrySession = useCallback(async () => {
    setRetrying(true);
    try {
      await reconcile();
    } finally {
      setRetrying(false);
    }
  }, [reconcile]);

  const signOut = useCallback(async () => {
    await logoutOAuth();
    redirectToSignIn(window.location.origin + "/u/0");
  }, []);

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
        signOut,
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
          Verifying Edgicode OAuth session...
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
                : "Edge Dhibix sign-in required"}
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
              <button type="button" className="btn secondary" onClick={() => redirectToSignIn()}>
                Sign in with Edgicode
              </button>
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
