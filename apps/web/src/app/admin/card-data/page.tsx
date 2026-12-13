import type { Metadata } from "next";

import { AdminGate, CardDataStatusAdmin } from "@/components/admin-panels";

export const metadata: Metadata = { title: "Card data status", robots: { index: false } };

export default function CardDataPage() {
  return (
    <AdminGate title="Card data status">
      <CardDataStatusAdmin />
    </AdminGate>
  );
}
