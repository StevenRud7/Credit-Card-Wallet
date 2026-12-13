import type { Metadata } from "next";

import { AdminGate, CardDataStatusAdmin } from "@/components/admin-panels";

export const metadata: Metadata = { title: "Admin", robots: { index: false } };

export default function AdminPage() {
  return (
    <AdminGate title="Admin">
      <CardDataStatusAdmin />
    </AdminGate>
  );
}
