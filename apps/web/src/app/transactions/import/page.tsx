import type { Metadata } from "next";
import Link from "next/link";

import { CsvImport } from "@/components/csv-import";

export const metadata: Metadata = { title: "Import transactions" };

export default function ImportPage() {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">Import transactions</h1>
        <Link href="/transactions" className="text-sm underline">
          Back to transactions
        </Link>
      </div>
      <CsvImport />
    </div>
  );
}
