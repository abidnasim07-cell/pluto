import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { STATUS_LABEL, type ClaimStatus } from "@/lib/reimbursement";

const STYLE: Record<ClaimStatus, string> = {
  draft: "border-transparent bg-muted text-muted-foreground",
  submitted:
    "border-transparent bg-amber-100 text-amber-900 dark:bg-amber-400/20 dark:text-amber-200",
  approved:
    "border-transparent bg-emerald-100 text-emerald-900 dark:bg-emerald-400/20 dark:text-emerald-200",
  rejected: "border-transparent bg-red-100 text-red-900 dark:bg-red-400/20 dark:text-red-200",
  paid: "border-transparent bg-sky-100 text-sky-900 dark:bg-sky-400/20 dark:text-sky-200",
};

export function StatusBadge({ status, className }: { status: ClaimStatus; className?: string }) {
  return (
    <Badge variant="outline" className={cn("font-medium", STYLE[status], className)}>
      {STATUS_LABEL[status]}
    </Badge>
  );
}
