import type { Metadata } from "next";

import { AdminGate, MerchantReportsAdmin } from "@/components/admin-panels";

export const metadata: Metadata = { title: "Merchant reports", robots: { index: false } };

export default function MerchantReportsPage() {
  return (
    <AdminGate title="Merchant reports">
      <MerchantReportsAdmin />
    </AdminGate>
  );
}
