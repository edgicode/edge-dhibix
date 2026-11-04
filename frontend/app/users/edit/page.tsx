"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Shell } from "../../../components/shell";
import { useAuth } from "../../../components/auth-guard";
import { getUser, updateUser } from "../../../lib/api";
import { ArrowLeft, UserCheck, AlertCircle, Shield, RefreshCw } from "lucide-react";

const PROTECTED_USER_ID = "149f8e7c-1325-48b5-92b2-a633e63593ff";

function EditUserContent() {
  const searchParams = useSearchParams();
  const userId = searchParams.get("id") || "";
  const { user: currentUser } = useAuth();

  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [givenName, setGivenName] = useState("");
  const [surname, setSurname] = useState("");
  const [role, setRole] = useState("admin");
  const [password, setPassword] = useState("");
  const [mustChangePassword, setMustChangePassword] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const router = useRouter();

  const isProtected = userId.toLowerCase() === PROTECTED_USER_ID.toLowerCase();
  const isSelf = Boolean(
    currentUser &&
      (currentUser.id.toLowerCase() === userId.toLowerCase() ||
        currentUser.id.toLowerCase() === PROTECTED_USER_ID.toLowerCase())
  );
  const canEdit = !isProtected || isSelf;

  useEffect(() => {
    if (!userId) {
      setError("User ID is required. Please select a user from the roster.");
      setLoading(false);
      return;
    }

    let active = true;
    async function fetchUser() {
      setLoading(true);
      setError("");
      try {
        const u = await getUser(userId);
        if (!active) return;
        setUsername(u.username || "");
        setEmail(u.email || "");
        setGivenName(u.given_name || "");
        setSurname(u.surname || "");
        setRole(u.role || "admin");
        setMustChangePassword(Boolean(u.must_change_password));
      } catch (e) {
        if (!active) return;
        setError(e instanceof Error ? e.message : "Failed to load user details");
      } finally {
        if (active) setLoading(false);
      }
    }
    fetchUser();
    return () => {
      active = false;
    };
  }, [userId]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!userId) return;
    if (!canEdit) {
      setError("This account is protected and can only be edited by the protected user.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await updateUser(userId, {
        username: username.trim(),
        email: email.trim(),
        given_name: givenName.trim(),
        surname: surname.trim(),
        role,
        password: password.trim() ? password : undefined,
        must_change_password: mustChangePassword,
      });
      router.push("/users");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to update user");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Shell>
      <main className="content" style={{ maxWidth: 720 }}>
        <div style={{ marginBottom: 16 }}>
          <Link
            href="/users"
            className="btn secondary touch"
            style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13 }}
          >
            <ArrowLeft size={14} /> Back to users
          </Link>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <UserCheck size={22} className="muted" />
          <h1 style={{ fontSize: 26, margin: 0 }}>Edit user</h1>
          {isProtected && (
            <span
              className="pill"
              style={{
                background: "#122a3c",
                color: "#79c0ff",
                border: "1px solid #214a6e",
                fontSize: 12,
                padding: "3px 8px",
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
              }}
              title="Protected system user (cannot be deleted; only editable by this user)"
            >
              <Shield size={12} />
              Protected User
            </span>
          )}
        </div>

        <p className="muted" style={{ margin: "6px 0 0", fontSize: 14 }}>
          Update administrator details, role privileges, and credentials.
        </p>

        {isProtected && (
          <div
            className="card"
            style={{
              marginTop: 16,
              background: "#0d1b2a",
              borderColor: "#1f6feb",
              display: "flex",
              alignItems: "center",
              gap: 10,
              padding: "12px 16px",
            }}
          >
            <Shield size={18} color="#58a6ff" />
            <span style={{ fontSize: 13, color: "#c9d1d9" }}>
              <strong>Protected System Account:</strong> User <code className="mono">{userId}</code> is protected by system rules: it can never be deleted and can only be edited by this user.
            </span>
          </div>
        )}

        {isProtected && !canEdit && (
          <div className="auth-banner error" style={{ marginTop: 16 }}>
            <AlertCircle size={16} />
            <span>
              Permission denied: User <code>{userId}</code> is a protected system account and can only be edited by themselves.
            </span>
          </div>
        )}

        {error && (
          <div className="auth-banner error" style={{ marginTop: 20 }}>
            <AlertCircle size={16} />
            <span>{error}</span>
          </div>
        )}

        {loading ? (
          <div className="card" style={{ marginTop: 20, textAlign: "center", padding: 32 }}>
            <RefreshCw size={20} className="spin muted" style={{ margin: "0 auto 8px" }} />
            <p className="muted" style={{ margin: 0, fontSize: 14 }}>
              Loading user information…
            </p>
          </div>
        ) : !userId ? null : (
          <form className="card" onSubmit={submit} style={{ display: "grid", gap: 15, marginTop: 20 }}>
            <label>
              User UUID
              <input className="input mono" disabled value={userId} style={{ opacity: 0.75, cursor: "not-allowed" }} />
            </label>

            <label>
              Username
              <input
                className="input"
                required
                disabled={!canEdit || busy}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="e.g. jdoe"
              />
            </label>

            <label>
              Work email
              <input
                type="email"
                className="input"
                required
                disabled={!canEdit || busy}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="e.g. jdoe@example.com"
              />
            </label>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
              <label>
                Given name
                <input
                  className="input"
                  disabled={!canEdit || busy}
                  value={givenName}
                  onChange={(e) => setGivenName(e.target.value)}
                  placeholder="First name"
                />
              </label>
              <label>
                Surname
                <input
                  className="input"
                  disabled={!canEdit || busy}
                  value={surname}
                  onChange={(e) => setSurname(e.target.value)}
                  placeholder="Last name"
                />
              </label>
            </div>

            <label>
              Role
              <select className="input" disabled={!canEdit || busy} value={role} onChange={(e) => setRole(e.target.value)}>
                <option value="admin">Administrator</option>
                <option value="super_admin">Super Admin</option>
                <option value="operator">Operator</option>
                <option value="viewer">Viewer (Read-Only)</option>
              </select>
            </label>

            <label>
              New password
              <input
                type="password"
                className="input"
                minLength={8}
                disabled={!canEdit || busy}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Leave blank to keep existing password"
              />
              <span className="muted" style={{ fontSize: 12, marginTop: 4, display: "block" }}>
                Leave empty to retain the administrator’s current password. If entering a new one, minimum 8 characters.
              </span>
            </label>

            <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: canEdit ? "pointer" : "not-allowed", fontSize: 13 }}>
              <input
                type="checkbox"
                disabled={!canEdit || busy}
                checked={mustChangePassword}
                onChange={(e) => setMustChangePassword(e.target.checked)}
              />
              Require password change upon next sign-in
            </label>

            <div style={{ display: "flex", gap: 10, marginTop: 8 }}>
              <button className="btn" disabled={busy || !canEdit} type="submit" title={!canEdit ? "Only the protected user can edit this account" : undefined}>
                {busy ? "Saving…" : !canEdit ? "Editing not permitted" : "Save changes"}
              </button>
              <Link href="/users" className="btn secondary">
                Cancel
              </Link>
            </div>
          </form>
        )}
      </main>
    </Shell>
  );
}

export default function EditUserQueryPage() {
  return (
    <Suspense fallback={null}>
      <EditUserContent />
    </Suspense>
  );
}
