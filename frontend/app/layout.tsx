import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = { title: "Edgicode Server Admin", description: "Centralized infrastructure management" };
export default function RootLayout({ children }: Readonly<{children: React.ReactNode}>) {
  return <html lang="en"><body>{children}</body></html>;
}
