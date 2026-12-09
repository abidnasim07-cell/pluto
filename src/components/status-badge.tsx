import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { STATUS_LABEL, type ClaimStatus } from "@/lib/reimbursement";

const STYLE: Record<ClaimStatus, string> = {
  draft: "border-transparent bg-muted text-muted-foreground",
  submitted: "border-transparent bg-amber-100 text-amber-900",
  approved: "border-transparent bg-emerald-100 text-emerald-900",
  rejected: "border-transparent bg-red-100 text-red-900",
  paid: "border-transparent bg-sky-100 text-sky-900",
};

export function StatusBadge({ status, className }: { status: ClaimStatus; className?: string }) {
  return (
    <Badge variant="outline" className={cn("font-medium", STYLE[status], className)}>
      {STATUS_LABEL[status]}
    </Badge>
  );
}

/** Shown next to the status when an approved claim was approved for less than claimed. */
export function PartBadge({ className }: { className?: string }) {
  return (
    <Badge
      variant="outline"
      className={cn("border-transparent bg-amber-100 font-medium text-amber-900", className)}
    >
      Part approved
    </Badge>
  );
}

/** Shown next to the status when an admin revised the approved amount after approval. */
export function RevisedBadge({ className }: { className?: string }) {
  return (
    <Badge
      variant="outline"
      className={cn("border-transparent bg-sky-100 font-medium text-sky-900", className)}
    >
      Revised
    </Badge>
  );
}

/** Shown when the claim's approval was reversed in the ledger (the claim itself is unchanged). */
export function ReversedBadge({ className }: { className?: string }) {
  return (
    <Badge
      variant="outline"
      className={cn("border-transparent bg-red-100 font-medium text-red-900", className)}
    >
      Approval reversed
    </Badge>
  );
}
