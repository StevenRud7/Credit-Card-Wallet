import type { Metadata } from "next";
import Link from "next/link";

import { TransactionsPanel } from "@/components/transactions-list";

export const metadata: Metadata = { title: "Transactions" };

export default function TransactionsPage() {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">Transactions</h1>
        <div className="flex gap-4">
          <Link href="/transactions/import" className="text-sm underline">
            Import a CSV
          </Link>
          <Link href="/spending" className="text-sm underline">
            Add spending
          </Link>
        </div>
      </div>
      <TransactionsPanel />
    </div>
  );
}
