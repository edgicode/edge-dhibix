import { Sidebar } from "./sidebar";
export function Shell({children}:{children:React.ReactNode}) {
 return <div className="shell"><Sidebar/><div className="main"><header className="topbar"><div><strong>Infrastructure console</strong><div className="muted" style={{fontSize:11}}>Centralized server operations</div></div><div className="muted" style={{fontSize:12}}>Edgicode SSO integration required</div></header>{children}</div></div>;
}
