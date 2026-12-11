import { createFileRoute, useNavigate } from "@tanstack/react-router";

import { ClaimsTable } from "@/components/claims-table";
import { Cue, EmptyState, PageHeader, SectionTitle } from "@/components/bc/page";
import { CueRowSkeleton, TableSkeleton } from "@/components/skeletons";
import { useAuth } from "@/lib/auth";
import { greetingFor } from "@/lib/greeting";
import { useAllClaims, useEmployeePayments, usePendingApprovals } from "@/lib/queries";
import {
  claimAmount,
  approvedTotals,
  formatINR,
  sumAmounts,
  type Claim,
  type ClaimStatus,
} from "@/lib/reimbursement";

export const Route = createFileRoute("/admin/")({
  head: () => ({ meta: [{ title: "Dashboard — Pluto" }] }),
  component: Dashboard,
});

function totals(claims: Claim[], status: ClaimStatus) {
  const rows = claims.filter((c) => c.status === status);
  return { count: rows.length, amount: sumAmounts(rows.map((c) => ({ amount: claimAmount(c) }))) };
}

function Dashboard() {
  const navigate = useNavigate();
  const { userId, fullName, orgName } = useAuth();
  const all = useAllClaims(true);
  const pending = usePendingApprovals(true);
  const payments = useEmployeePayments(true);

  const claims = (all.data ?? []).filter((c) => c.status !== "draft");
  const toReview = (pending.data ?? []).filter((c) => c.user_id !== userId);
  // Same as the ledger: approved or paid, net of cuts, revisions and reversals.
  const approved = approvedTotals(claims);
  const paidOut = {
    count: (payments.data ?? []).length,
    amount: sumAmounts((payments.data ?? []).map((p) => ({ amount: p.amount }))),
  };
  const rejected = totals(claims, "rejected");
  const loading = all.isLoading || pending.isLoading || payments.isLoading;

  return (
    <>
      {/* The top bar already says "Dashboard", so the page opens with a greeting instead. */}
      <PageHeader title={greetingFor(fullName)} subtitle={orgName ?? undefined} />
      <div className="space-y-8 p-6">
        <section className="space-y-3">
          <SectionTitle>Needs your attention</SectionTitle>
          {loading ? (
            <CueRowSkeleton count={1} />
          ) : (
            <div className="flex flex-wrap gap-3">
              <Cue
                label="Claims to review"
                value={toReview.length}
                caption={formatINR(sumAmounts(toReview.map((c) => ({ amount: claimAmount(c) }))))}
                tone={toReview.length > 0 ? "attention" : "default"}
                onClick={() => void navigate({ to: "/admin/approvals" })}
              />
            </div>
          )}
        </section>

        <section className="space-y-3">
          <SectionTitle>Company overview</SectionTitle>
          {loading ? (
            <CueRowSkeleton />
          ) : (
            <div className="flex flex-wrap gap-3">
              <Cue
                label="Approved"
                value={approved.count}
                caption={formatINR(approved.amount)}
                tone="good"
                onClick={() => void navigate({ to: "/admin/claims" })}
              />
              <Cue
                label="Paid out"
                value={paidOut.count}
                caption={formatINR(paidOut.amount)}
                tone="good"
                onClick={() => void navigate({ to: "/admin/payments" })}
              />
              <Cue
                label="Rejected"
                value={rejected.count}
                caption={formatINR(rejected.amount)}
                onClick={() => void navigate({ to: "/admin/claims" })}
              />
              <Cue
                label="All submitted claims"
                value={claims.length}
                caption={formatINR(sumAmounts(claims.map((c) => ({ amount: claimAmount(c) }))))}
                onClick={() => void navigate({ to: "/admin/claims" })}
              />
            </div>
          )}
        </section>

        <section className="space-y-2">
          <SectionTitle>Waiting for your review</SectionTitle>
          <div className="border bg-background">
            {loading ? (
              <TableSkeleton rows={4} cols={6} />
            ) : toReview.length === 0 ? (
              <EmptyState>Nothing waiting.</EmptyState>
            ) : (
              <ClaimsTable
                panel="admin"
                claims={toReview.slice(0, 8)}
                showEmployee
                dateKey="submitted_at"
                dateLabel="Submitted"
              />
            )}
          </div>
        </section>
      </div>
    </>
  );
}
