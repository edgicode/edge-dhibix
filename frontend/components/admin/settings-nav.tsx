"use client";

import React from "react";
import { TabLink } from "../tab-link";
import { Download } from "lucide-react";

export function SettingsNav({
  serverId,
  activeTab,
}: {
  serverId: string;
  activeTab: "overview" | "server" | "agent" | "updates";
}) {
  const tabs = [
    { key: "updates", label: "Agent updates", href: `/servers/${encodeURIComponent(serverId)}/settings/agent/updates`, icon: Download },
  ];

  return (
    <nav className="range-tabs admin-tabs" role="tablist" aria-label="Settings sub-navigation" style={{ marginBottom: 18 }}>
      {tabs.map((t) => {
        const active = activeTab === t.key;
        const Icon = t.icon;
        return (
          <TabLink
            key={t.key}
            href={t.href}
            role="tab"
            aria-selected={active}
            className={`btn touch ${active ? "" : "secondary"}`}
            style={{
              minHeight: 38,
              padding: "8px 16px",
              borderRadius: 8,
              border: "1px solid",
              borderColor: active ? "#2864bd" : "var(--line, #262626)",
              background: active ? "#2864bd" : "#1f1f1f",
              color: active ? "#ffffff" : "var(--muted, #a3a3a3)",
              textDecoration: "none",
              fontSize: 13,
              fontWeight: active ? 600 : 400,
              display: "inline-flex",
              alignItems: "center",
              gap: 7,
            }}
          >
            <Icon size={14} />
            <span>{t.label}</span>
          </TabLink>
        );
      })}
    </nav>
  );
}
