import type { Metadata } from "next";

import { ForgotPasswordForm } from "@/components/auth-forms";

export const metadata: Metadata = { title: "Reset your password" };

export default function Page() {
  return <ForgotPasswordForm />;
}
