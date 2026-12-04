import Link from "next/link";

export default function NotFound() {
  return (
    <div style={{ padding: 40, textAlign: "center" }}>
      <h2>Page Not Found</h2>
      <p>Could not find requested resource</p>
      <Link href="/u/0/dashboard">Return Dashboard</Link>
    </div>
  );
}
