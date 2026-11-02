"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Activity, AlertTriangle, Boxes, HardDrive, LayoutDashboard, Server, Settings, Shield, Users, ScrollText } from "lucide-react";
const items = [
  {label:"Dashboard",href:"/dashboard",icon:LayoutDashboard},
  {label:"Servers",href:"/servers",icon:Server},
  {label:"Monitoring",href:"/monitoring",icon:Activity},
  {label:"Alerts",href:"/alerts",icon:AlertTriangle},
  {label:"Activity",href:"/activity",icon:ScrollText},
  {label:"Users",href:"/users",icon:Users},
  {label:"Settings",href:"/settings",icon:Settings}
];
export function Sidebar() {
 const path=usePathname();
 return <aside className="sidebar"><div className="brand">EDGICODE<br/>SERVER ADMIN</div><div className="navlabel">Infrastructure</div>
 {items.map(x=>{const I=x.icon;return <Link className={`navlink ${path.startsWith(x.href)?"active":""}`} href={x.href} key={x.href}><I size={17}/><span>{x.label}</span></Link>})}
 <div className="navlabel">Resources</div><a className="navlink" href="https://grafana.com/" target="_blank"><Boxes size={17}/><span>Observability stack</span></a>
 </aside>;
}
