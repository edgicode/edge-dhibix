import { redirect } from "next/navigation";

export default function RedirectChangePassword() {
  redirect("/user/settings/security/update-password");
}
