import type { Metadata } from "next";

import { AdminGate, DataReportsAdmin } from "@/components/admin-panels";

export const metadata: Metadata = { title: "Data reports", robots: { index: false } };

export default function DataReportsPage() {
  return (
    <AdminGate title="Data reports">
      <DataReportsAdmin />
    </AdminGate>
  );
}
