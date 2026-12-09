import { Link } from "@tanstack/react-router";
import {
  BadgeIndianRupee,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileText,
  XCircle,
} from "lucide-react";
import type { ReactNode } from "react";

import { statusTone } from "@/lib/mobile";
import {
  STATUS_LABEL,
  claimAmount,
  netApproved,
  docRef,
  isPartlyApproved,
  formatDate,
  formatINR,
  type Claim,
  type ClaimStatus,
} from "@/lib/reimbursement";
import { cn } from "@/lib/utils";

export const card = "rounded-3xl bg-card shadow-[0_2px_8px_rgba(120,80,0,0.06)] ring-1 ring-border";

const ICON = {
  draft: FileText,
  submitted: Clock,
  approved: CheckCircle2,
  rejected: XCircle,
  paid: BadgeIndianRupee,
} as const;

export function StatusIcon({ status, className }: { status: ClaimStatus; className?: string }) {
  const Icon = ICON[status];
  return (
    <span
      className={cn(
        "grid size-11 shrink-0 place-items-center rounded-full",
        statusTone[status].ring,
        className,
      )}
    >
      <Icon className="size-5" strokeWidth={2} />
    </span>
  );
}

const SHORT: Record<ClaimStatus, string> = { ...STATUS_LABEL, submitted: "Pending" };

export function StatusChip({ status }: { status: ClaimStatus }) {
  return (
    <span
      className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", statusTone[status].chip)}
    >
      {SHORT[status]}
    </span>
  );
}

/** One claim as a list row: icon, title, number and date, amount and status. */
export function ClaimRow({ claim }: { claim: Claim }) {
  return (
    <Link
      to="/app/claims/$id"
      params={{ id: claim.id }}
      className="flex items-center gap-3 px-4 py-3 active:bg-muted"
    >
      <StatusIcon status={claim.status} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-semibold text-foreground">
          {claim.title}
        </span>
        <span className="block truncate text-[13px] text-muted-foreground">
          {docRef(claim)} · {formatDate(claim.submitted_at ?? claim.created_at)}
        </span>
      </span>
      <span className="flex flex-col items-end gap-1">
        <span className="text-[15px] font-semibold tabular-nums text-foreground">
          {formatINR(netApproved(claim) ?? claimAmount(claim))}
        </span>
        {claim.revised_at ? (
          <span className="text-[11px] font-semibold text-sky-700 dark:text-sky-300">Revised</span>
        ) : isPartlyApproved(claim) ? (
          <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">
            Part approved
          </span>
        ) : (
          <StatusChip status={claim.status} />
        )}
      </span>
      <ChevronRight className="size-4 shrink-0 text-foreground/80" />
    </Link>
  );
}

export function ListCard({ children }: { children: ReactNode }) {
  return <div className={cn(card, "divide-y divide-border overflow-hidden")}>{children}</div>;
}

export function ScreenHeader({
  title,
  back,
  right,
}: {
  title: string;
  back?: "/app" | "/app/claims";
  right?: ReactNode;
}) {
  return (
    <header className="sticky top-0 z-20 flex items-center gap-1 bg-bc-page/90 px-3 pb-2 pt-[calc(env(safe-area-inset-top)+0.75rem)] backdrop-blur">
      {back && (
        <Link
          to={back}
          aria-label="Back"
          className="-ml-1 grid size-10 place-items-center rounded-full text-foreground/80 active:bg-muted"
        >
          <ChevronLeft className="size-6" />
        </Link>
      )}
      <h1
        className={cn(
          "flex-1 truncate text-[22px] font-bold tracking-tight text-foreground",
          !back && "pl-1",
        )}
      >
        {title}
      </h1>
      {right}
    </header>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("skeleton rounded-xl", className)} />;
}

export function EmptyNote({
  icon,
  title,
  hint,
}: {
  icon: ReactNode;
  title: string;
  hint?: string | undefined;
}) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
      <span className="grid size-14 place-items-center rounded-full bg-muted text-muted-foreground">
        {icon}
      </span>
      <p className="text-[15px] font-semibold text-foreground/80">{title}</p>
      {hint && <p className="text-[13px] text-muted-foreground">{hint}</p>}
    </div>
  );
}
