import { ModulePage } from "../../../../components/module-page";
import { File, Folder, MoreVertical, Upload } from "lucide-react";

// Responsive layout prepared for the future file manager. File operations stay
// disabled until server-scoped authorization, allowlists and audit logging exist.
export default async function Page({ params }: { params: Promise<{ serverId: string }> }) {
  const { serverId } = await params;
  return (
    <ModulePage serverId={serverId} title="files">
      <div className="card fm-card">
        <div className="fm-toolbar">
          <nav className="fm-breadcrumbs" aria-label="Directory path">
            <span>/</span><span className="muted">›</span><span>var</span><span className="muted">›</span><span>www</span>
          </nav>
          <label className="btn touch fm-upload" aria-disabled="true">
            <Upload size={15} /><span>Upload</span>
            <input type="file" multiple disabled hidden />
          </label>
        </div>
        <p className="muted" style={{ fontSize: 13 }}>File browsing is not enabled in the secure MVP. The listing below shows the layout only.</p>
        <ul className="fm-list">
          {[{ n: "..", d: true }, { n: "example-directory", d: true }, { n: "example-file-with-a-long-name.txt", d: false }].map((f) => (
            <li key={f.n} className="fm-row">
              <span className="fm-icon">{f.d ? <Folder size={18} /> : <File size={18} />}</span>
              <span className="fm-name" title={f.n}>{f.n}</span>
              <button type="button" className="icon-btn" aria-label={`Actions for ${f.n}`} disabled><MoreVertical size={18} /></button>
            </li>
          ))}
        </ul>
      </div>
    </ModulePage>
  );
}
