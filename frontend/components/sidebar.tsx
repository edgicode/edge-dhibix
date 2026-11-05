"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity, AlertTriangle, ArrowLeft, Boxes, Container, DatabaseBackup, FolderOpen, Gauge, HardDrive,
  HeartPulse, LayoutDashboard, LifeBuoy, ListTree, Network, ScrollText, Server, Settings, ShieldCheck, SquareTerminal, Users, Cog, Package, Wrench,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

type NavItem = { label: string; href: string; icon: LucideIcon; title?: string };

// Shown when no server is selected.
const globalItems: NavItem[] = [
  { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
  { label: "Servers", href: "/servers", icon: Server },
  { label: "Monitoring", href: "/monitoring", icon: Activity },
  { label: "Alerts", href: "/alerts", icon: AlertTriangle },
  { label: "Maintenance", href: "/maintenance", icon: Wrench },
  { label: "Backups", href: "/backups", icon: DatabaseBackup },
  { label: "Disaster recovery", href: "/disaster-recovery", icon: LifeBuoy },
  { label: "Activity", href: "/activity", icon: ScrollText },
  { label: "Users", href: "/users", icon: Users },
  { label: "Settings", href: "/settings", icon: Settings },
];

// Shown inside /servers/[serverId]/*.
const serverSections: { slug: string; label: string; title: string; icon: LucideIcon }[] = [
  { slug: "overview", label: "Overview", title: "Server overview", icon: LayoutDashboard },
  { slug: "health", label: "Health", title: "Individual server health", icon: HeartPulse },
  { slug: "storage", label: "Storage", title: "Its disks and partitions", icon: HardDrive },
  { slug: "networking", label: "Networking", title: "Its IPs and network interfaces", icon: Network },
  { slug: "files", label: "Files", title: "Its file manager", icon: FolderOpen },
  { slug: "terminal", label: "Terminal", title: "Its SSH terminal", icon: SquareTerminal },
  { slug: "processes", label: "Processes", title: "Its running processes", icon: ListTree },
  { slug: "services", label: "Services", title: "Its system services", icon: Cog },
  { slug: "docker", label: "Docker", title: "Its Docker resources", icon: Container },
  { slug: "logs", label: "Logs", title: "Its logs", icon: ScrollText },
  { slug: "packages", label: "Packages", title: "Its packages and updates", icon: Package },
  { slug: "security", label: "Security", title: "Its security configuration", icon: ShieldCheck },
  { slug: "monitoring", label: "Monitoring", title: "Its individual metrics", icon: Gauge },
  { slug: "maintenance", label: "Maintenance", title: "Its scheduled maintenance", icon: Wrench },
  { slug: "backups", label: "Backups", title: "Its backups", icon: DatabaseBackup },
  { slug: "settings", label: "Settings", title: "Server settings", icon: Settings },
];

/** Returns the selected server id when the path is /servers/<id>/..., else null. */
export function selectedServerId(path: string): string | null {
  const m = path.match(/^\/servers\/([^/]+)(?:\/|$)/);
  if (!m || m[1] === "new") return null;
  return decodeURIComponent(m[1]);
}

function NavLink({ item, active, onNavigate }: { item: NavItem; active: boolean; onNavigate?: () => void }) {
  const I = item.icon;
  return (
    <Link className={`navlink ${active ? "active" : ""}`} aria-current={active ? "page" : undefined} href={item.href} onClick={onNavigate} title={item.title ?? item.label}>
      <I size={17} /><span>{item.label}</span>
    </Link>
  );
}

export function Sidebar({ open = false, onNavigate }: { open?: boolean; onNavigate?: () => void }) {
  const path = usePathname() ?? "";
  const serverId = selectedServerId(path);

  return (
    <aside id="app-sidebar" className={`sidebar ${open ? "open" : ""}`} aria-label="Main navigation">
      <div className="brand">EDGICODE<br />SERVER ADMIN</div>
      {serverId ? (
        <nav>
          <NavLink item={{ label: "All servers", href: "/servers", icon: ArrowLeft, title: "Back to all servers" }} active={false} onNavigate={onNavigate} />
          <div className="navlabel">Server</div>
          {serverSections.map((s) => {
            const href = `/servers/${encodeURIComponent(serverId)}/${s.slug}`;
            const active = path === href || path.startsWith(href + "/");
            return <NavLink key={s.slug} item={{ label: s.label, href, icon: s.icon, title: s.title }} active={active} onNavigate={onNavigate} />;
          })}
        </nav>
      ) : (
        <nav>
          <div className="navlabel">Infrastructure</div>
          {globalItems.map((x) => <NavLink key={x.href} item={x} active={path.startsWith(x.href)} onNavigate={onNavigate} />)}
          <div className="navlabel">Resources</div>
          <a className="navlink" href="https://grafana.com/" target="_blank" rel="noreferrer" onClick={onNavigate} title="Observability stack"><Boxes size={17} /><span>Observability stack</span></a>
        </nav>
      )}
    </aside>
  );
}
