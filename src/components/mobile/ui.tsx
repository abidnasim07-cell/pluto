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
  claimRef,
  formatDate,
  formatINR,
  type Claim,
  type ClaimStatus,
} from "@/lib/reimbursement";
import { cn } from "@/lib/utils";

export const card =
  "rounded-2xl bg-white shadow-[0_1px_2px_rgba(16,24,40,0.06)] ring-1 ring-black/5";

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
      className="flex items-center gap-3 px-4 py-3 active:bg-slate-50"
    >
      <StatusIcon status={claim.status} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-semibold text-slate-900">
          {claim.title}
        </span>
        <span className="block truncate text-[13px] text-slate-500">
          {claimRef(claim.claim_number)} · {formatDate(claim.submitted_at ?? claim.created_at)}
        </span>
      </span>
      <span className="flex flex-col items-end gap-1">
        <span className="text-[15px] font-semibold tabular-nums text-slate-900">
          {formatINR(claim.total_amount)}
        </span>
        <StatusChip status={claim.status} />
      </span>
      <ChevronRight className="size-4 shrink-0 text-slate-300" />
    </Link>
  );
}

export function ListCard({ children }: { children: ReactNode }) {
  return <div className={cn(card, "divide-y divide-slate-100 overflow-hidden")}>{children}</div>;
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
    <header className="sticky top-0 z-20 flex items-center gap-1 bg-[#f5f7fa]/90 px-3 pb-2 pt-[calc(env(safe-area-inset-top)+0.75rem)] backdrop-blur">
      {back && (
        <Link
          to={back}
          aria-label="Back"
          className="-ml-1 grid size-10 place-items-center rounded-full text-slate-700 active:bg-slate-200/70"
        >
          <ChevronLeft className="size-6" />
        </Link>
      )}
      <h1
        className={cn(
          "flex-1 truncate text-[22px] font-bold tracking-tight text-slate-900",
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
  return <div className={cn("animate-pulse rounded-xl bg-slate-200/70", className)} />;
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
      <span className="grid size-14 place-items-center rounded-full bg-slate-100 text-slate-400">
        {icon}
      </span>
      <p className="text-[15px] font-semibold text-slate-800">{title}</p>
      {hint && <p className="text-[13px] text-slate-500">{hint}</p>}
    </div>
  );
}
