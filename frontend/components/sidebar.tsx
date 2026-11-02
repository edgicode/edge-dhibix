"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Activity, AlertTriangle, Boxes, LayoutDashboard, Server, Settings, Users, ScrollText } from "lucide-react";
const items = [
  {label:"Dashboard",href:"/dashboard",icon:LayoutDashboard},
  {label:"Servers",href:"/servers",icon:Server},
  {label:"Monitoring",href:"/monitoring",icon:Activity},
  {label:"Alerts",href:"/alerts",icon:AlertTriangle},
  {label:"Activity",href:"/activity",icon:ScrollText},
  {label:"Users",href:"/users",icon:Users},
  {label:"Settings",href:"/settings",icon:Settings}
];
export function Sidebar({ open = false, onNavigate }: { open?: boolean; onNavigate?: () => void }) {
 const path=usePathname();
 return <aside id="app-sidebar" className={`sidebar ${open?"open":""}`} aria-label="Main navigation"><div className="brand">EDGICODE<br/>SERVER ADMIN</div><nav><div className="navlabel">Infrastructure</div>
 {items.map(x=>{const I=x.icon;const active=path.startsWith(x.href);return <Link className={`navlink ${active?"active":""}`} aria-current={active?"page":undefined} href={x.href} key={x.href} onClick={onNavigate} title={x.label}><I size={17}/><span>{x.label}</span></Link>})}
 <div className="navlabel">Resources</div><a className="navlink" href="https://grafana.com/" target="_blank" rel="noreferrer" onClick={onNavigate} title="Observability stack"><Boxes size={17}/><span>Observability stack</span></a></nav>
 </aside>;
}
