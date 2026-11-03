import { redirect } from "next/navigation";

export default function RootUpdatePassword() {
  redirect("/user/settings/security/update-password");
}
