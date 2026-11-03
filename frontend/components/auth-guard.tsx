"use client";

import React, { createContext, useContext, useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  User,
  getStoredToken,
  getStoredUser,
  getStoredExpiresAt,
  setStoredAuth,
  clearStoredAuth,
  updateStoredUser,
  isSessionExpired,
} from "../lib/auth";
import { hasPasskey } from "../lib/webauthn";
import { API_URL } from "../lib/api";

export interface PendingAuthSession {
  token: string;
  user: User;
  expires_at: string;
  username?: string;
}

interface AuthContextType {
  user: User | null;
  token: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (
    username: string,
    password: string
  ) => Promise<{ mustChangePassword: boolean; requiresPasskey?: boolean; error?: string }>;
  completePasskeyAuth: (
    pending?: PendingAuthSession
  ) => { mustChangePassword: boolean; error?: string };
  getPendingAuth: () => PendingAuthSession | null;
  clearPendingAuth: () => void;
  logout: () => Promise<void>;
  changePassword: (
    currentPassword: string,
    newPassword: string
  ) => Promise<{ success: boolean; error?: string }>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const PENDING_AUTH_KEY = "server_admin_pending_auth";

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const router = useRouter();
  const pathname = usePathname();

  // Load stored session on initial mount
  useEffect(() => {
    const storedToken = getStoredToken();
    const storedUser = getStoredUser();

    if (storedToken && storedUser && !isSessionExpired()) {
      setToken(storedToken);
      setUser(storedUser);
    } else {
      clearStoredAuth();
      setToken(null);
      setUser(null);
    }
    setIsLoading(false);
  }, []);

  // 1-Hour expiration countdown timer
  useEffect(() => {
    if (!token || !user) return;

    const expMs = getStoredExpiresAt();
    if (!expMs) return;

    const remainingMs = expMs - Date.now();
    if (remainingMs <= 0) {
      handleSessionExpired();
      return;
    }

    const timer = setTimeout(() => {
      handleSessionExpired();
    }, remainingMs);

    return () => clearTimeout(timer);
  }, [token, user]);

  const handleSessionExpired = () => {
    clearStoredAuth();
    setToken(null);
    setUser(null);
    const search = typeof window !== "undefined" ? window.location.search : "";
    const fullPath = (pathname || "/dashboard") + search;
    router.replace(`/auth?next=${encodeURIComponent(fullPath)}&reason=expired`);
  };

  // Route protection
  useEffect(() => {
    if (isLoading) return;

    const isAuthRoute = pathname === "/auth" || pathname === "/auth/passkey";
    const isUpdatePasswordRoute =
      pathname === "/auth/update-password" ||
      pathname === "/update-password" ||
      pathname === "/user/settings/security/update-password" ||
      pathname === "/auth/change-password" ||
      pathname === "/user/settings/security/change-password";

    const search = typeof window !== "undefined" ? window.location.search : "";
    const fullPath = (pathname || "/dashboard") + search;
    const authenticated = Boolean(token && user && !isSessionExpired());

    if (!authenticated) {
      if (!isAuthRoute) {
        router.replace(`/auth?next=${encodeURIComponent(fullPath)}`);
      }
    } else {
      // User is authenticated
      if (user?.must_change_password) {
        if (!isUpdatePasswordRoute) {
          router.replace(`/auth/update-password?next=${encodeURIComponent(fullPath)}`);
        }
      } else {
        if (isAuthRoute) {
          const params = new URLSearchParams(search);
          const next = params.get("next") || "/dashboard";
          router.replace(next);
        }
      }
    }
  }, [isLoading, pathname, token, user, router]);

  const getPendingAuth = (): PendingAuthSession | null => {
    if (typeof window === "undefined") return null;
    try {
      const raw = sessionStorage.getItem(PENDING_AUTH_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  };

  const clearPendingAuth = () => {
    if (typeof window !== "undefined") {
      sessionStorage.removeItem(PENDING_AUTH_KEY);
    }
  };

  const completePasskeyAuth = (
    pending?: PendingAuthSession
  ): { mustChangePassword: boolean; error?: string } => {
    const authData = pending || getPendingAuth();
    if (!authData || !authData.token || !authData.user) {
      return { mustChangePassword: false, error: "No pending session found to complete" };
    }

    setStoredAuth(authData.token, authData.user, authData.expires_at);
    setToken(authData.token);
    setUser(authData.user);
    clearPendingAuth();

    return {
      mustChangePassword: Boolean(authData.user?.must_change_password),
    };
  };

  const login = async (username: string, password: string) => {
    try {
      const cleanUsername = username.trim();
      const res = await fetch(`${API_URL}/api/v1/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: cleanUsername, password }),
      });

      const contentType = res.headers.get("content-type") || "";
      let data: any = {};
      if (contentType.includes("application/json")) {
        data = await res.json().catch(() => ({}));
      } else {
        const text = await res.text().catch(() => "");
        if (!res.ok) {
          return { mustChangePassword: false, error: text || `Server error (${res.status})` };
        }
      }

      if (!res.ok) {
        return { mustChangePassword: false, error: data.error || `Login failed (${res.status})` };
      }

      // Check if user has a passkey configured
      const userHasPasskey = hasPasskey(cleanUsername);

      if (userHasPasskey) {
        // Do NOT log the user in yet!
        // Save pending session data in sessionStorage
        if (typeof window !== "undefined") {
          sessionStorage.setItem(
            PENDING_AUTH_KEY,
            JSON.stringify({
              token: data.token,
              user: data.user,
              expires_at: data.expires_at,
              username: cleanUsername,
            })
          );
        }
        return {
          mustChangePassword: Boolean(data.user?.must_change_password),
          requiresPasskey: true,
        };
      }

      // No passkey registered, proceed with normal authentication
      setStoredAuth(data.token, data.user, data.expires_at);
      setToken(data.token);
      setUser(data.user);
      clearPendingAuth();

      return {
        mustChangePassword: Boolean(data.user?.must_change_password),
        requiresPasskey: false,
      };
    } catch (e) {
      return { mustChangePassword: false, error: e instanceof Error ? e.message : "Network error" };
    }
  };

  const logout = async () => {
    try {
      if (token) {
        await fetch(`${API_URL}/api/v1/auth/logout`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
        }).catch(() => {});
      }
    } finally {
      clearStoredAuth();
      clearPendingAuth();
      setToken(null);
      setUser(null);
      router.replace("/auth");
    }
  };

  const changePassword = async (currentPassword: string, newPassword: string) => {
    try {
      const activeToken = token || getStoredToken();
      if (!activeToken) {
        return { success: false, error: "Authentication required" };
      }

      // Try /auth/update-password endpoint first, fallback to /auth/change-password
      let res = await fetch(`${API_URL}/api/v1/auth/update-password`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${activeToken}`,
        },
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword,
        }),
      });

      if (res.status === 404) {
        res = await fetch(`${API_URL}/api/v1/auth/change-password`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${activeToken}`,
          },
          body: JSON.stringify({
            current_password: currentPassword,
            new_password: newPassword,
          }),
        });
      }

      const contentType = res.headers.get("content-type") || "";
      let data: any = {};
      if (contentType.includes("application/json")) {
        data = await res.json().catch(() => ({}));
      } else {
        const text = await res.text().catch(() => "");
        if (!res.ok) {
          return { success: false, error: text || `Server error (${res.status})` };
        }
      }

      if (!res.ok) {
        return { success: false, error: data.error || "Failed to update password" };
      }

      const updated = updateStoredUser({ must_change_password: false });
      if (updated) {
        setUser(updated);
      }

      return { success: true };
    } catch (e) {
      return { success: false, error: e instanceof Error ? e.message : "Network error" };
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        isAuthenticated: Boolean(token && user && !isSessionExpired()),
        isLoading,
        login,
        completePasskeyAuth,
        getPendingAuth,
        clearPendingAuth,
        logout,
        changePassword,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return ctx;
}
