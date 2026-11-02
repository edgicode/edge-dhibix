import Link from "next/link";
import { Shell } from "../../components/shell";
import { api, Server } from "../../lib/api";
export const dynamic="force-dynamic";
export default async function Dashboard(){
 let servers:Server[]=[]; let error="";
 try { servers=await api<Server[]>("/servers"); } catch(e) { error=e instanceof Error?e.message:"API unavailable"; }
 const online=servers.filter(s=>s.status==="online").length;
 return <Shell><main className="content"><div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap"}}><div><h1 style={{fontSize:27,margin:"0 0 6px"}}>Infrastructure overview</h1><p className="muted" style={{margin:0,fontSize:13}}>Monitor and manage your registered servers.</p></div><Link className="btn" href="/servers/new">＋ Add server</Link></div>
 <section className="grid" style={{marginTop:24}}>{[["Total servers",servers.length],["Online",online],["Offline / pending",servers.length-online],["Agent coverage",`${servers.filter(s=>s.last_seen).length}/${servers.length}`]].map(([k,v])=><div className="card" key={String(k)}><div className="muted" style={{fontSize:12}}>{k}</div><div className="metric">{v}</div></div>)}</section>
 <section className="card" style={{marginTop:20}}><h2 style={{fontSize:16,marginTop:0}}>Your servers</h2>{error?<p className="muted">Could not load server inventory: {error}. Check the API URL and database.</p>:<div className="table-wrap"><table className="table"><thead><tr><th>Server</th><th>Type</th><th>Host</th><th>OS</th><th>Status</th><th></th></tr></thead><tbody>{servers.map(s=><tr key={s.id}><td><strong>{s.name}</strong><div className="muted" style={{fontSize:11}}>{s.id}</div></td><td>{s.kind}</td><td>{s.host}</td><td>{s.os||"—"}</td><td><span className="pill" style={s.status==="online"?{}:{background:"#46321b",color:"#f4c27b"}}>{s.status}</span></td><td><Link href={`/servers/${s.id}/overview`}>Open →</Link></td></tr>)}</tbody></table>{servers.length===0&&<p className="muted">No servers registered yet.</p>}</div>}</section></main></Shell>;
}
