import { DRAFT_LEGAL } from "@rp/shared/disclaimers";

export function DraftBanner() {
  return (
    <p
      role="note"
      className="rounded-md border border-warning px-4 py-3 text-sm font-semibold text-warning"
    >
      {DRAFT_LEGAL}
    </p>
  );
}
