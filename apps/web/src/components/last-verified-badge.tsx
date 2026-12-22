import { Badge } from "@/components/ui/badge";
import { formatDate } from "@rp/shared/format";

/** Required on every card (ground rule 5). */
export function LastVerifiedBadge({ date }: { date: string | null | undefined }) {
  if (!date) {
    return (
      <Badge variant="outline" className="border-warning text-warning">
        Not yet verified
      </Badge>
    );
  }
  return (
    <Badge variant="secondary">
      Last verified: <time dateTime={date}>{formatDate(date)}</time>
    </Badge>
  );
}
