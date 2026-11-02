"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { Menu, X, LogOut, KeyRound, User as UserIcon } from "lucide-react";
import { Sidebar } from "./sidebar";
import { useAuth } from "./auth-guard";

export function Shell({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const path = usePathname();
  const { user, logout } = useAuth();

  // Close the drawer whenever the route changes.
  useEffect(() => {
    setOpen(false);
  }, [path]);

  // Lock background scroll and allow Escape to close while the drawer is open.
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const initials = user
    ? `${user.given_name?.[0] || ""}${user.surname?.[0] || ""}`.toUpperCase() || user.username.slice(0, 2).toUpperCase()
    : "AD";

  return (
    <div className="shell">
      <Sidebar open={open} onNavigate={() => setOpen(false)} />
      {open && <div className="drawer-backdrop" onClick={() => setOpen(false)} aria-hidden="true" />}
      <div className="main">
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="menu-btn"
              aria-label={open ? "Close navigation menu" : "Open navigation menu"}
              aria-expanded={open}
              aria-controls="app-sidebar"
              onClick={() => setOpen((o) => !o)}
            >
              {open ? <X size={20} /> : <Menu size={20} />}
            </button>
            <div className="topbar-title">
              <strong>Infrastructure console</strong>
              <div className="muted topbar-sub">Centralized server operations</div>
            </div>
          </div>

          <div className="topbar-user">
            {user ? (
              <div className="user-profile-badge">
                <div className="user-avatar" title={`Signed in as ${user.email}`}>
                  {initials}
                </div>
                <div className="user-info-text">
                  <div className="user-name-row">
                    <span className="user-name">
                      {user.given_name} {user.surname}
                    </span>
                    <span className="user-role-pill">
                      {user.role === "super_admin" ? "Super Admin" : "Admin"}
                    </span>
                  </div>
                  <div className="user-username muted">@{user.username}</div>
                </div>

                <div className="user-actions">
                  <Link
                    href="/auth/change-password"
                    className="icon-action-btn"
                    title="Change password"
                  >
                    <KeyRound size={15} />
                  </Link>
                  <button
                    type="button"
                    className="icon-action-btn danger"
                    onClick={() => logout()}
                    title="Sign out"
                  >
                    <LogOut size={15} />
                  </button>
                </div>
              </div>
            ) : (
              <Link href="/auth" className="btn secondary" style={{ padding: "6px 12px", fontSize: 12 }}>
                <UserIcon size={14} style={{ marginRight: 6 }} /> Sign in
              </Link>
            )}
          </div>
        </header>
        {children}
      </div>
    </div>
  );
}
