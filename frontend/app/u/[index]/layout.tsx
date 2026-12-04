import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { SessionProvider } from "../../../components/auth-guard";

export default async function AccountLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ index: string }>;
}) {
  const resolvedParams = await params;
  if (!/^\d{1,2}$/.test(resolvedParams.index || "")) notFound();
  const slotIndex = parseInt(resolvedParams.index, 10);
  return <SessionProvider slotIndex={slotIndex}>{children}</SessionProvider>;
}
