import { redirect } from "next/navigation";

export default function RedirectAuthChangePassword({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  redirect("/auth/update-password");
}
