"use client";

import { useState } from "react";
import { Key, Copy, Check, AlertTriangle, X } from "lucide-react";
import { API_URL } from "../lib/api";

export function AgentTokenButton({ serverId, serverName }: { serverId: string; serverName: string }) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedToken, setCopiedToken] = useState(false);
  const [copiedSnippet, setCopiedSnippet] = useState(false);

  async function generateToken() {
    if (token) {
      if (!confirm("Generating a new token will invalidate any previous agent token for this server. Continue?")) {
        return;
      }
    }
    setLoading(true);
    setError(null);
    setCopiedToken(false);
    setCopiedSnippet(false);

    try {
      const res = await fetch(`${API_URL}/api/v1/servers/${serverId}/enrollment-tokens`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to generate enrollment token");
      }
      setToken(data.token);
      setOpen(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error generating token");
      setOpen(true);
    } finally {
      setLoading(false);
    }
  }

  const envSnippet = token
    ? `SERVER_API_URL=${API_URL}\nSERVER_ID=${serverId}\nAGENT_TOKEN=${token}\nREPORT_INTERVAL=30s`
    : "";

  async function copyToClipboard(text: string, type: "token" | "snippet") {
    try {
      await navigator.clipboard.writeText(text);
      if (type === "token") {
        setCopiedToken(true);
        setTimeout(() => setCopiedToken(false), 2000);
      } else {
        setCopiedSnippet(true);
        setTimeout(() => setCopiedSnippet(false), 2000);
      }
    } catch {
      // Fallback
    }
  }

  function handleClose() {
    setOpen(false);
    setToken(null);
    setError(null);
  }

  return (
    <>
      <button
        onClick={generateToken}
        disabled={loading}
        className="btn secondary"
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 7,
          fontWeight: 500,
          fontSize: 13,
          padding: "7px 13px",
        }}
        title="Generate Agent Enrollment Token"
      >
        <Key size={14} />
        <span>{loading ? "Generating..." : "Generate Agent token"}</span>
      </button>

      {open && (
        <div
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: "rgba(3, 8, 16, 0.78)",
            backdropFilter: "blur(4px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 9999,
            padding: 16,
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) handleClose();
          }}
        >
          <div
            className="card"
            style={{
              maxWidth: 600,
              width: "100%",
              boxShadow: "0 20px 45px rgba(0, 0, 0, 0.6)",
              border: "1px solid #334862",
              padding: 24,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 16 }}>
              <div>
                <h2 style={{ fontSize: 18, margin: "0 0 4px", display: "flex", alignItems: "center", gap: 8 }}>
                  <Key size={18} color="#6ea8fe" />
                  Agent enrollment token
                </h2>
                <p className="muted" style={{ margin: 0, fontSize: 12 }}>
                  Server: <strong style={{ color: "#fff" }}>{serverName}</strong> ({serverId})
                </p>
              </div>
              <button
                onClick={handleClose}
                className="btn secondary"
                style={{ padding: "4px 8px", background: "transparent", border: "none" }}
              >
                <X size={18} />
              </button>
            </div>

            {error ? (
              <div
                style={{
                  background: "#3b1717",
                  border: "1px solid #7c2d2d",
                  borderRadius: 8,
                  padding: 12,
                  marginBottom: 16,
                  color: "#fca5a5",
                  fontSize: 13,
                }}
              >
                {error}
              </div>
            ) : token ? (
              <>
                <div
                  style={{
                    background: "#2b220e",
                    border: "1px solid #6b4c10",
                    borderRadius: 8,
                    padding: "10px 14px",
                    marginBottom: 16,
                    color: "#fde047",
                    fontSize: 12,
                    display: "flex",
                    alignItems: "flex-start",
                    gap: 10,
                  }}
                >
                  <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 1 }} />
                  <div>
                    <strong>Shown only once:</strong> This token is hashed on the server and will not be displayed again. Copy it now to your Hetzner configuration or GitHub repository secrets.
                  </div>
                </div>

                <div style={{ marginBottom: 14 }}>
                  <label style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: ".08em", color: "#91a0b5", display: "block", marginBottom: 6 }}>
                    Agent Token (AGENT_TOKEN)
                  </label>
                  <div style={{ display: "flex", gap: 8 }}>
                    <input
                      readOnly
                      value={token}
                      className="input"
                      style={{
                        fontFamily: "monospace",
                        fontSize: 12,
                        background: "#080e18",
                        border: "1px solid #263449",
                        color: "#6ea8fe",
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => copyToClipboard(token, "token")}
                      className="btn"
                      style={{ display: "inline-flex", alignItems: "center", gap: 6, flexShrink: 0 }}
                    >
                      {copiedToken ? <Check size={14} /> : <Copy size={14} />}
                      <span>{copiedToken ? "Copied" : "Copy"}</span>
                    </button>
                  </div>
                </div>

                <div style={{ marginBottom: 18 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                    <label style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: ".08em", color: "#91a0b5" }}>
                      Hetzner agent.env configuration
                    </label>
                    <button
                      type="button"
                      onClick={() => copyToClipboard(envSnippet, "snippet")}
                      style={{
                        background: "none",
                        border: "none",
                        color: "#6ea8fe",
                        cursor: "pointer",
                        fontSize: 12,
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 4,
                        padding: 0,
                      }}
                    >
                      {copiedSnippet ? <Check size={13} /> : <Copy size={13} />}
                      <span>{copiedSnippet ? "Copied snippet" : "Copy snippet"}</span>
                    </button>
                  </div>
                  <pre
                    style={{
                      background: "#080e18",
                      border: "1px solid #263449",
                      borderRadius: 8,
                      padding: "10px 12px",
                      margin: 0,
                      fontFamily: "monospace",
                      fontSize: 12,
                      color: "#93c5fd",
                      overflowX: "auto",
                      whiteSpace: "pre-wrap",
                      wordBreak: "break-all",
                    }}
                  >
                    {envSnippet}
                  </pre>
                </div>
              </>
            ) : null}

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 12 }}>
              <button onClick={handleClose} className="btn secondary">
                Close & Dismiss
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
