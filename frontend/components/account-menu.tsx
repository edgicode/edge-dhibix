"use client";

import { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  ExternalLink,
  Settings as SettingsIcon,
  User as UserIcon,
  UserPlus,
} from "lucide-react";
import { useSession } from "./auth-guard";
import type { BrowserAccount } from "../lib/session";
import { ACCOUNTS_URL_PUBLIC } from "../lib/tab-path";
import { TabLink } from "./tab-link";

const nameOf = (account: BrowserAccount | null) =>
  account?.display_name || account?.username || account?.email || "Edgicode account";

const initialsOf = (account: BrowserAccount | null) => {
  const cleaned = nameOf(account).replace(/@.*/, "").trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] || "E") + (parts[1]?.[0] || "")).toUpperCase();
};

function AccountAvatar({
  account,
  large = false,
}: {
  account: BrowserAccount | null;
  large?: boolean;
}) {
  const size = large ? 48 : 30;
  return (
    <span
      className="user-avatar"
      style={{
        width: size,
        height: size,
        fontSize: large ? 16 : 12,
        overflow: "hidden",
        flexShrink: 0,
      }}
    >
      {account?.avatar_url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={account.avatar_url}
          alt=""
          referrerPolicy="no-referrer"
          style={{ width: "100%", height: "100%", objectFit: "cover" }}
        />
      ) : (
        initialsOf(account)
      )}
    </span>
  );
}

/**
 * Multi-account menu matching Mate and Sentinel's per-tab model: switching accounts
 * opens /u/:slot in a new tab with noopener,noreferrer; adding or managing accounts opens
 * Edgicode Accounts Center in a new tab.
 */
export function AccountMenu() {
  const { accounts, currentAccount, user, slotIndex, switchAccount, addAccount } = useSession();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!currentAccount) return null;

  const others = accounts.filter((a) => a.user_id !== currentAccount.user_id);
  const displayName = user
    ? user.display_name || `${user.given_name || ""} ${user.surname || ""}`.trim() || nameOf(currentAccount)
    : nameOf(currentAccount);
  const email = user?.email || currentAccount.email;

  return (
    <div className="profile-menu-wrapper" ref={ref}>
      <button
        type="button"
        className={`profile-trigger ${open ? "active" : ""}`}
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label="Open account menu"
        title={email || displayName}
      >
        <AccountAvatar account={currentAccount} />
        <div className="profile-trigger-info">
          <span className="profile-trigger-name">{displayName}</span>
          <span className="profile-trigger-email">{email}</span>
        </div>
        <ChevronDown
          size={14}
          className={`profile-trigger-chevron ${open ? "rotated" : ""}`}
        />
      </button>

      {open && (
        <div className="profile-dropdown" role="menu" style={{ minWidth: 270 }}>
          <div className="profile-dropdown-header" style={{ textAlign: "center" }}>
            <div style={{ display: "flex", justifyContent: "center", marginBottom: 8 }}>
              <AccountAvatar account={currentAccount} large />
            </div>
            <div className="profile-dropdown-name">Hi, {displayName.split(" ")[0]}</div>
            {email && <div className="profile-dropdown-email">{email}</div>}
            {user && (
              <div className="profile-dropdown-badge">
                {user.role === "super_admin" ? "Super Admin" : user.role}
              </div>
            )}
            <div style={{ marginTop: 10 }}>
              <a
                href={`${ACCOUNTS_URL_PUBLIC}/u/${slotIndex}/personal-info`}
                target="_blank"
                rel="noopener noreferrer"
                className="btn secondary"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  fontSize: 12,
                  padding: "5px 10px",
                }}
                onClick={() => setOpen(false)}
              >
                <span>Manage your Edgicode Account</span>
                <ExternalLink size={12} />
              </a>
            </div>
          </div>

          <div className="profile-dropdown-list">
            <TabLink
              href="/user/profile"
              role="menuitem"
              className="profile-dropdown-item"
              onClick={() => setOpen(false)}
            >
              <UserIcon size={16} />
              <span>Profile</span>
            </TabLink>
            <TabLink
              href="/user/settings"
              role="menuitem"
              className="profile-dropdown-item"
              onClick={() => setOpen(false)}
            >
              <SettingsIcon size={16} />
              <span>Settings</span>
            </TabLink>

            {others.length > 0 && (
              <>
                <div className="profile-dropdown-divider" />
                <div
                  style={{
                    padding: "6px 14px 2px",
                    fontSize: 10,
                    fontWeight: 700,
                    textTransform: "uppercase",
                    letterSpacing: "0.06em",
                    color: "var(--muted)",
                  }}
                >
                  Switch account
                </div>
                {others.map((acc) => (
                  <button
                    key={acc.user_id}
                    type="button"
                    role="menuitem"
                    className="profile-dropdown-item"
                    onClick={() => {
                      setOpen(false);
                      switchAccount(acc.user_id);
                    }}
                  >
                    <AccountAvatar account={acc} />
                    <span style={{ minWidth: 0, flex: 1 }}>
                      <span style={{ display: "block", fontSize: 12, fontWeight: 600, color: "#ffffff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {nameOf(acc)}
                      </span>
                      <span style={{ display: "block", fontSize: 11, color: "var(--muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {acc.email}
                      </span>
                    </span>
                  </button>
                ))}
              </>
            )}

            <div className="profile-dropdown-divider" />
            <button
              type="button"
              role="menuitem"
              className="profile-dropdown-item"
              onClick={() => {
                setOpen(false);
                addAccount();
              }}
            >
              <UserPlus size={16} />
              <span>Add another account</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
