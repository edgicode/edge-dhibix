"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Shell } from "../../../components/shell";
import { createUser } from "../../../lib/api";
import { ArrowLeft, UserPlus, AlertCircle } from "lucide-react";

export default function NewUser() {
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [givenName, setGivenName] = useState("");
  const [surname, setSurname] = useState("");
  const [role, setRole] = useState("admin");
  const [password, setPassword] = useState("");
  const [mustChangePassword, setMustChangePassword] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await createUser({
        username,
        email,
        given_name: givenName,
        surname,
        role,
        password,
        must_change_password: mustChangePassword,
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
          <Link
            href="/users"
            className="btn secondary touch"
            style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13 }}
          >
            <ArrowLeft size={14} /> Back to users
          </Link>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <UserPlus size={22} className="muted" />
          <h1 style={{ fontSize: 26, margin: 0 }}>Add user</h1>
        </div>
        <p className="muted" style={{ margin: "6px 0 0", fontSize: 14 }}>
          Register administrator details and credentials.
        </p>

        {error && (
          <div className="auth-banner error" style={{ marginTop: 20 }}>
            <AlertCircle size={16} />
            <span>{error}</span>
          </div>
        )}

        <form className="card" onSubmit={submit} style={{ display: "grid", gap: 15, marginTop: 20 }}>
          <label>
            Username
            <input
              className="input"
              required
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
                required
                value={givenName}
                onChange={(e) => setGivenName(e.target.value)}
                placeholder="First name"
              />
            </label>
            <label>
              Surname
              <input
                className="input"
                required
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
          <label>
            Initial password
            <input
              type="password"
              className="input"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Minimum 8 characters"
            />
          </label>
          <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", fontSize: 13 }}>
            <input
              type="checkbox"
              checked={mustChangePassword}
              onChange={(e) => setMustChangePassword(e.target.checked)}
            />
            Require password change upon next sign-in
          </label>
          <div style={{ display: "flex", gap: 10, marginTop: 8 }}>
            <button className="btn" disabled={busy} type="submit">
              {busy ? "Creating…" : "Add user"}
            </button>
            <Link href="/users" className="btn secondary">
              Cancel
            </Link>
          </div>
        </form>
      </main>
    </Shell>
  );
}
