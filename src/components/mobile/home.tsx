import { Link } from "@tanstack/react-router";
import { ArrowUpRight, Receipt, Send } from "lucide-react";
import { useMemo } from "react";

import { useAuth } from "@/lib/auth";
import { employeeBalances } from "@/lib/ledger";
import { haptic, useClaimActions, useClaimItems } from "@/lib/mobile";
import { useAdjustments, useEmployeePayments, useMyClaims } from "@/lib/queries";
import {
  claimAmount,
  countsAsApproved,
  formatINR,
  sumAmounts,
  type Claim,
} from "@/lib/reimbursement";
import { CutNotice } from "@/components/cut-notice";
import { ClaimRow, EmptyNote, ListCard, Skeleton, card } from "@/components/mobile/ui";
import { cn } from "@/lib/utils";

function greeting(): string {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

function DraftBanner({ draft }: { draft: Claim }) {
  const items = useClaimItems(draft.id);
  const actions = useClaimActions(draft.id, items.data);
  const count = items.data?.length ?? 0;
  return (
    <div className={cn(card, "p-4")}>
      <div className="flex items-center gap-3">
        <span className="grid size-11 place-items-center rounded-full bg-[#FDB813] text-neutral-950">
          <Receipt className="size-5" />
        </span>
        <Link to="/app/claims/$id" params={{ id: draft.id }} className="min-w-0 flex-1">
          <span className="block text-[15px] font-semibold text-foreground">Ready to send?</span>
          <span className="block truncate text-[13px] text-muted-foreground">
            {count} {count === 1 ? "expense" : "expenses"} · {formatINR(draft.total_amount)} in your
            draft
          </span>
        </Link>
      </div>
      <button
        type="button"
        disabled={actions.busy || count === 0}
        onClick={() => {
          haptic(12);
          actions.submit();
        }}
        className="mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-full bg-primary text-[15px] font-semibold text-primary-foreground transition active:scale-[0.98] disabled:opacity-50"
      >
        <Send className="size-4" />
        Submit for approval
      </button>
    </div>
  );
}

export function MobileHome() {
  const { userId, fullName, orgName } = useAuth();
  const claimsQ = useMyClaims(userId);
  const paymentsQ = useEmployeePayments(true);
  const adjQ = useAdjustments(true);
  const claims = useMemo(() => claimsQ.data ?? [], [claimsQ.data]);

  const stats = useMemo(() => {
    const owed = employeeBalances(
      claims.filter((c) => c.status === "approved" && countsAsApproved(c)),
      paymentsQ.data ?? [],
      adjQ.data ?? [],
    ).get(userId ?? "");
    const sum = (s: Claim["status"]) =>
      sumAmounts(claims.filter((c) => c.status === s).map((c) => ({ amount: claimAmount(c) })));
    return {
      toReceive: owed?.outstanding ?? 0,
      pending: sum("submitted"),
      pendingCount: claims.filter((c) => c.status === "submitted").length,
      received: owed?.paid ?? 0,
    };
  }, [claims, paymentsQ.data, adjQ.data, userId]);

  const draft = claims.find((c) => c.status === "draft" && Number(c.total_amount) > 0);
  const first = (fullName ?? "").split(" ")[0];
  const loading = claimsQ.isLoading;

  return (
    <div className="space-y-4 px-4 pb-4 pt-[calc(env(safe-area-inset-top)+1rem)]">
      <div className="flex items-center justify-between px-1">
        <div>
          <p className="text-[13px] text-muted-foreground">{greeting()}</p>
          <h1 className="text-[26px] font-bold leading-tight tracking-tight text-foreground">
            {first || "Welcome"}
          </h1>
        </div>
        <div className="flex min-w-0 items-center gap-2">
          <span className="max-w-[9rem] truncate rounded-full bg-card px-3 py-1 text-[12px] font-medium text-muted-foreground ring-1 ring-border">
            {orgName}
          </span>
        </div>
      </div>

      <section className="relative overflow-hidden rounded-[2rem] bg-[#FDB813] p-5 text-neutral-950 shadow-[0_14px_30px_rgba(245,168,0,0.35)]">
        <div className="pointer-events-none absolute -right-10 -top-10 size-44 rounded-full bg-white/35" />
        <div className="pointer-events-none absolute -bottom-16 -left-8 size-36 rounded-full bg-[#F5A800]/60" />
        <p className="text-[13px] font-semibold text-neutral-800">You will receive</p>
        {loading ? (
          <Skeleton className="mt-2 h-10 w-44 bg-white/40" />
        ) : (
          <p className="mt-1 text-[38px] font-bold leading-none tracking-tight tabular-nums">
            {formatINR(stats.toReceive)}
          </p>
        )}
        <div className="mt-5 grid grid-cols-2 gap-3 text-[13px]">
          <div className="relative rounded-2xl bg-white/80 px-3 py-2.5 shadow-sm">
            <p className="text-neutral-500">Awaiting approval</p>
            {loading ? (
              <Skeleton className="mt-1 h-5 w-20 rounded-md" />
            ) : (
              <p className="mt-0.5 text-[17px] font-semibold tabular-nums">
                {formatINR(stats.pending)}
              </p>
            )}
          </div>
          <div className="relative rounded-2xl bg-white/80 px-3 py-2.5 shadow-sm">
            <p className="text-neutral-500">Received so far</p>
            {loading ? (
              <Skeleton className="mt-1 h-5 w-20 rounded-md" />
            ) : (
              <p className="mt-0.5 text-[17px] font-semibold tabular-nums">
                {formatINR(stats.received)}
              </p>
            )}
          </div>
        </div>
      </section>

      {!loading && <CutNotice claims={claims} mobile />}

      {draft && <DraftBanner draft={draft} />}

      <section>
        <div className="mb-2 flex items-center justify-between px-1">
          <h2 className="text-[17px] font-bold text-foreground">Recent</h2>
          <Link
            to="/app/claims"
            className="flex items-center gap-0.5 text-[13px] font-semibold text-foreground underline decoration-[#FDB813] decoration-2 underline-offset-4"
          >
            See all <ArrowUpRight className="size-3.5" />
          </Link>
        </div>
        {loading ? (
          <div className="space-y-2">
            <Skeleton className="h-[68px]" />
            <Skeleton className="h-[68px]" />
            <Skeleton className="h-[68px]" />
          </div>
        ) : claims.length === 0 ? (
          <div className={card}>
            <EmptyNote
              icon={<Receipt className="size-6" />}
              title="No expenses yet"
              hint="Tap the + button, snap a receipt and you are done."
            />
          </div>
        ) : (
          <ListCard>
            {claims.slice(0, 6).map((c) => (
              <ClaimRow key={c.id} claim={c} />
            ))}
          </ListCard>
        )}
      </section>
    </div>
  );
}
