import { createFileRoute, useNavigate } from "@tanstack/react-router";

import { ClaimsTable } from "@/components/claims-table";
import { Cue, EmptyState, PageHeader, SectionTitle } from "@/components/bc/page";
import { useAuth } from "@/lib/auth";
import { useAllClaims, usePendingApprovals } from "@/lib/queries";
import { formatINR, sumAmounts, type Claim, type ClaimStatus } from "@/lib/reimbursement";

export const Route = createFileRoute("/admin/")({
  head: () => ({ meta: [{ title: "Dashboard — Pluto" }] }),
  component: Dashboard,
});

function totals(claims: Claim[], status: ClaimStatus) {
  const rows = claims.filter((c) => c.status === status);
  return { count: rows.length, amount: sumAmounts(rows.map((c) => ({ amount: c.total_amount }))) };
}

function Dashboard() {
  const navigate = useNavigate();
  const { userId, isAdmin, orgName } = useAuth();
  const all = useAllClaims(true);
  const pending = usePendingApprovals(true);

  const claims = (all.data ?? []).filter((c) => c.status !== "draft");
  const toReview = (pending.data ?? []).filter((c) => c.user_id !== userId);
  const approved = totals(claims, "approved");
  const paid = totals(claims, "paid");
  const rejected = totals(claims, "rejected");

  return (
    <>
      <PageHeader title="Dashboard" subtitle={orgName ?? undefined} />
      <div className="space-y-8 p-6">
        <section className="space-y-3">
          <SectionTitle>Needs your attention</SectionTitle>
          <div className="flex flex-wrap gap-3">
            <Cue
              label="Claims to review"
              value={toReview.length}
              caption={formatINR(sumAmounts(toReview.map((c) => ({ amount: c.total_amount }))))}
              tone={toReview.length > 0 ? "attention" : "default"}
              onClick={() => void navigate({ to: "/admin/approvals" })}
            />
            {isAdmin && (
              <Cue
                label="Approved, payment due"
                value={approved.count}
                caption={formatINR(approved.amount)}
                tone={approved.count > 0 ? "attention" : "default"}
                onClick={() => void navigate({ to: "/admin/payments" })}
              />
            )}
          </div>
        </section>

        <section className="space-y-3">
          <SectionTitle>Company overview</SectionTitle>
          <div className="flex flex-wrap gap-3">
            <Cue
              label="Paid"
              value={paid.count}
              caption={formatINR(paid.amount)}
              tone="good"
              onClick={() => void navigate({ to: "/admin/claims" })}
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
              caption={formatINR(sumAmounts(claims.map((c) => ({ amount: c.total_amount }))))}
              onClick={() => void navigate({ to: "/admin/claims" })}
            />
          </div>
        </section>

        <section className="space-y-2">
          <SectionTitle>Waiting for your review</SectionTitle>
          <div className="border bg-background">
            {toReview.length === 0 ? (
              <EmptyState>Nothing is waiting. You are all caught up.</EmptyState>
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
