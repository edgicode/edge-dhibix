"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import {
  Menu,
  X,
  LogOut,
  Settings as SettingsIcon,
  User as UserIcon,
  ChevronDown,
} from "lucide-react";
import { Sidebar } from "./sidebar";
import { useAuth } from "./auth-guard";

export function Shell({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const path = usePathname();
  const { user, logout } = useAuth();

  // Close drawer and dropdown whenever route changes
  useEffect(() => {
    setOpen(false);
    setDropdownOpen(false);
  }, [path]);

  // Lock background scroll and allow Escape to close while drawer is open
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

  // Close dropdown on click outside or Escape
  useEffect(() => {
    if (!dropdownOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [dropdownOpen]);

  const initials = user
    ? `${user.given_name?.[0] || ""}${user.surname?.[0] || ""}`.toUpperCase() ||
      user.username.slice(0, 2).toUpperCase()
    : "AD";

  const fullName = user
    ? `${user.given_name || ""} ${user.surname || ""}`.trim() || user.username
    : "";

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

          <div className="topbar-user" ref={dropdownRef}>
            {user ? (
              <div className="profile-menu-wrapper">
                <button
                  type="button"
                  className={`profile-trigger ${dropdownOpen ? "active" : ""}`}
                  onClick={() => setDropdownOpen((prev) => !prev)}
                  aria-expanded={dropdownOpen}
                  aria-haspopup="true"
                  aria-label="User profile menu"
                >
                  <div className="user-avatar" title={`Signed in as ${user.email}`}>
                    {initials}
                  </div>
                  <div className="profile-trigger-info">
                    <span className="profile-trigger-name">{fullName}</span>
                    <span className="profile-trigger-email">{user.email}</span>
                  </div>
                  <ChevronDown
                    size={14}
                    className={`profile-trigger-chevron ${dropdownOpen ? "rotated" : ""}`}
                  />
                </button>

                {dropdownOpen && (
                  <div className="profile-dropdown" role="menu">
                    <div className="profile-dropdown-header">
                      <div className="profile-dropdown-name">{fullName}</div>
                      <div className="profile-dropdown-email">{user.email}</div>
                      <div className="profile-dropdown-badge">
                        {user.role === "super_admin" || user.username?.toLowerCase() === "mood810" ? "Super Admin" : user.role === "admin" ? "Admin" : user.role}
                      </div>
                    </div>

                    <div className="profile-dropdown-list">
                      <Link
                        href="/user/profile"
                        role="menuitem"
                        className="profile-dropdown-item"
                        onClick={() => setDropdownOpen(false)}
                      >
                        <UserIcon size={16} />
                        <span>Profile</span>
                      </Link>

                      <Link
                        href="/user/settings"
                        role="menuitem"
                        className="profile-dropdown-item"
                        onClick={() => setDropdownOpen(false)}
                      >
                        <SettingsIcon size={16} />
                        <span>Settings</span>
                      </Link>

                      <div className="profile-dropdown-divider" />

                      <button
                        type="button"
                        role="menuitem"
                        className="profile-dropdown-item danger"
                        onClick={() => {
                          setDropdownOpen(false);
                          logout();
                        }}
                      >
                        <LogOut size={16} />
                        <span>Sign out</span>
                      </button>
                    </div>
                  </div>
                )}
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
