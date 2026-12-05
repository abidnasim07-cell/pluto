import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Plus } from "lucide-react";

import { ClaimsTable } from "@/components/claims-table";
import { Cue, EmptyState, PageHeader, RibbonAction, SectionTitle } from "@/components/bc/page";
import { useAuth } from "@/lib/auth";
import { useAllClaims, useCreateClaim, useMyClaims, usePendingApprovals } from "@/lib/queries";
import { formatINR, sumAmounts, type Claim, type ClaimStatus } from "@/lib/reimbursement";

export const Route = createFileRoute("/_app/home")({
  head: () => ({ meta: [{ title: "Home — Pluto" }] }),
  component: Home,
});

function totals(claims: Claim[], status: ClaimStatus) {
  const rows = claims.filter((c) => c.status === status);
  return { count: rows.length, amount: sumAmounts(rows.map((c) => ({ amount: c.total_amount }))) };
}

function Home() {
  const navigate = useNavigate();
  const { userId, session, isApprover, isAdmin } = useAuth();
  const mine = useMyClaims(userId);
  const pending = usePendingApprovals(isApprover);
  const all = useAllClaims(isAdmin);
  const create = useCreateClaim();

  const myClaims = mine.data ?? [];
  const toReview = (pending.data ?? []).filter((c) => c.user_id !== userId);
  const due = totals(all.data ?? [], "approved");
  const name =
    (session?.user.user_metadata as { full_name?: string } | undefined)?.full_name ??
    session?.user.email ??
    "";

  const draft = totals(myClaims, "draft");
  const submitted = totals(myClaims, "submitted");
  const approved = totals(myClaims, "approved");
  const paid = totals(myClaims, "paid");
  const rejected = totals(myClaims, "rejected");

  return (
    <>
      <PageHeader title="Home" subtitle={name ? `Signed in as ${name}` : undefined}>
        <RibbonAction
          icon={Plus}
          tone="primary"
          disabled={create.isPending}
          onClick={() => create.mutate()}
        >
          New claim
        </RibbonAction>
      </PageHeader>

      <div className="space-y-8 p-6">
        <section className="space-y-3">
          <SectionTitle>My activities</SectionTitle>
          <div className="flex flex-wrap gap-3">
            <Cue
              label="Drafts"
              value={draft.count}
              caption={formatINR(draft.amount)}
              onClick={() => void navigate({ to: "/claims" })}
            />
            <Cue
              label="Awaiting approval"
              value={submitted.count}
              caption={formatINR(submitted.amount)}
              tone={submitted.count > 0 ? "attention" : "default"}
              onClick={() => void navigate({ to: "/claims" })}
            />
            <Cue
              label="Approved, to be paid"
              value={approved.count}
              caption={formatINR(approved.amount)}
              onClick={() => void navigate({ to: "/claims" })}
            />
            <Cue
              label="Paid"
              value={paid.count}
              caption={formatINR(paid.amount)}
              tone="good"
              onClick={() => void navigate({ to: "/claims" })}
            />
            {rejected.count > 0 && (
              <Cue
                label="Rejected, needs changes"
                value={rejected.count}
                caption={formatINR(rejected.amount)}
                tone="attention"
                onClick={() => void navigate({ to: "/claims" })}
              />
            )}
          </div>
        </section>

        {(isApprover || isAdmin) && (
          <section className="space-y-3">
            <SectionTitle>Work waiting for you</SectionTitle>
            <div className="flex flex-wrap gap-3">
              {isApprover && (
                <Cue
                  label="Claims to review"
                  value={toReview.length}
                  caption={formatINR(sumAmounts(toReview.map((c) => ({ amount: c.total_amount }))))}
                  tone={toReview.length > 0 ? "attention" : "default"}
                  onClick={() => void navigate({ to: "/approvals" })}
                />
              )}
              {isAdmin && (
                <Cue
                  label="Payments due"
                  value={due.count}
                  caption={formatINR(due.amount)}
                  tone={due.count > 0 ? "attention" : "default"}
                  onClick={() => void navigate({ to: "/payments" })}
                />
              )}
            </div>
          </section>
        )}

        <div className="grid gap-6 xl:grid-cols-2">
          <section className="space-y-2">
            <SectionTitle>My recent claims</SectionTitle>
            <div className="border bg-background">
              {myClaims.length === 0 ? (
                <EmptyState>No claims yet. Choose New claim to start.</EmptyState>
              ) : (
                <ClaimsTable claims={myClaims.slice(0, 6)} />
              )}
            </div>
          </section>
          {isApprover && (
            <section className="space-y-2">
              <SectionTitle>Waiting for your review</SectionTitle>
              <div className="border bg-background">
                {toReview.length === 0 ? (
                  <EmptyState>Nothing is waiting. You are all caught up.</EmptyState>
                ) : (
                  <ClaimsTable
                    claims={toReview.slice(0, 6)}
                    showEmployee
                    dateKey="submitted_at"
                    dateLabel="Submitted"
                  />
                )}
              </div>
            </section>
          )}
        </div>
      </div>
    </>
  );
}
