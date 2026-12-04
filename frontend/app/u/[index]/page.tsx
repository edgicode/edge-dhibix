import { redirect } from "next/navigation";

export default async function SlotIndexPage({
  params,
}: {
  params: Promise<{ index: string }>;
}) {
  const { index } = await params;
  redirect(`/u/${index}/dashboard`);
}
