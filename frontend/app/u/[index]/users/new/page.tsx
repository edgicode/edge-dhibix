"use client";

import React, { useState } from "react";
import { useTabRouter, TabLink } from "../../../../../components/tab-link";
import { Shell } from "../../../../../components/shell";
import { createUser } from "../../../../../lib/api";
import { ArrowLeft, UserPlus, AlertCircle } from "lucide-react";

export default function NewUserPage() {
  const [centralUserId, setCentralUserId] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [givenName, setGivenName] = useState("");
  const [surname, setSurname] = useState("");
  const [role, setRole] = useState("admin");
  const [active, setActive] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const router = useTabRouter();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await createUser({
        central_user_id: centralUserId.trim() || undefined,
        username: username.trim() || undefined,
        email: email.trim(),
        given_name: givenName.trim(),
        surname: surname.trim(),
        role,
        active,
      });
      router.push("/users");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Request failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Shell>
      <main className="content" style={{ maxWidth: 720 }}>
        <div style={{ marginBottom: 16 }}>
          <TabLink
            href="/users"
            className="btn secondary touch"
            style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13 }}
          >
            <ArrowLeft size={14} /> Back to users
          </TabLink>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <UserPlus size={22} className="muted" />
          <h1 style={{ fontSize: 26, margin: 0 }}>Add user</h1>
        </div>
        <p className="muted" style={{ margin: "6px 0 0", fontSize: 14 }}>
          Authorize an Edgicode Central user for Edge Dhibix administration. They authenticate using their Edgicode account.
        </p>

        {error && (
          <div className="auth-banner error" style={{ marginTop: 20 }}>
            <AlertCircle size={16} />
            <span>{error}</span>
          </div>
        )}

        <form className="card" onSubmit={submit} style={{ display: "grid", gap: 15, marginTop: 20 }}>
          <label>
            Work email
            <input
              type="email"
              className="input"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="e.g. jdoe@edgicode.com"
            />
          </label>
          <label>
            Username
            <input
              className="input"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Defaults to email prefix if left blank"
            />
          </label>
          <label>
            Edgicode Central User ID <span className="muted">(optional)</span>
            <input
              className="input mono"
              value={centralUserId}
              onChange={(e) => setCentralUserId(e.target.value)}
              placeholder="Bound automatically on first Edgicode sign-in"
            />
          </label>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <label>
              Given name
              <input
                className="input"
                value={givenName}
                onChange={(e) => setGivenName(e.target.value)}
                placeholder="First name"
              />
            </label>
            <label>
              Surname
              <input
                className="input"
                value={surname}
                onChange={(e) => setSurname(e.target.value)}
                placeholder="Last name"
              />
            </label>
          </div>
          <label>
            Role
            <select className="input" value={role} onChange={(e) => setRole(e.target.value)}>
              <option value="admin">Administrator</option>
              <option value="super_admin">Super Admin</option>
              <option value="operator">Operator</option>
              <option value="viewer">Viewer (Read-Only)</option>
            </select>
          </label>
          <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", fontSize: 13 }}>
            <input
              type="checkbox"
              checked={active}
              onChange={(e) => setActive(e.target.checked)}
            />
            Account active (allow sign-in via Edgicode Central)
          </label>

          <div style={{ display: "flex", gap: 10, marginTop: 8 }}>
            <button className="btn" disabled={busy} type="submit">
              {busy ? "Creating…" : "Add user"}
            </button>
            <TabLink href="/users" className="btn secondary">
              Cancel
            </TabLink>
          </div>
        </form>
      </main>
    </Shell>
  );
}
