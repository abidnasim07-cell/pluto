import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Plus } from "lucide-react";

import { CutNotice } from "@/components/cut-notice";
import { ClaimsTable } from "@/components/claims-table";
import {
  Cue,
  EmptyState,
  PageHeader,
  Panel,
  RibbonAction,
  SectionTitle,
  pageWidth,
} from "@/components/bc/page";
import { CueRowSkeleton, TableSkeleton } from "@/components/skeletons";
import { MobileHome } from "@/components/mobile/home";
import { useAuth } from "@/lib/auth";
import { greetingFor } from "@/lib/greeting";
import { employeeBalances } from "@/lib/ledger";
import { useIsMobile } from "@/lib/mobile";
import { useAdjustments, useCreateClaim, useEmployeePayments, useMyClaims } from "@/lib/queries";
import {
  claimAmount,
  formatINR,
  approvedTotals,
  sumAmounts,
  type Claim,
  type ClaimStatus,
} from "@/lib/reimbursement";

export const Route = createFileRoute("/app/")({
  head: () => ({ meta: [{ title: "Home — Pluto" }] }),
  component: HomeRoute,
});

function totals(claims: Claim[], status: ClaimStatus) {
  const rows = claims.filter((c) => c.status === status);
  return { count: rows.length, amount: sumAmounts(rows.map((c) => ({ amount: claimAmount(c) }))) };
}

function HomeRoute() {
  return useIsMobile() ? <MobileHome /> : <DesktopHome />;
}

function DesktopHome() {
  const navigate = useNavigate();
  const { userId, fullName, orgName } = useAuth();
  const mine = useMyClaims(userId);
  const create = useCreateClaim();
  const paymentsQ = useEmployeePayments(true);
  const adjQ = useAdjustments(true);

  const myClaims = mine.data ?? [];

  const draft = totals(myClaims, "draft");
  const submitted = totals(myClaims, "submitted");
  const approved = approvedTotals(myClaims);
  // Due is worked out the same way as the ledger (and the admin Payments page).
  const myBalance = employeeBalances(myClaims, paymentsQ.data ?? [], adjQ.data ?? []).get(
    userId ?? "",
  );
  const myPayments = (paymentsQ.data ?? []).filter((p) => p.employee_id === userId);
  // An adjustment moves money: what I paid on goes down, what I was paid goes up.
  const myAdjustments = sumAmounts(
    (adjQ.data ?? []).map((j) => ({
      amount: (j.to_id === userId ? j.amount : 0) - (j.from_id === userId ? j.amount : 0),
    })),
  );
  const received = {
    count: myPayments.length,
    amount: sumAmounts([
      ...myPayments.map((p) => ({ amount: p.amount })),
      { amount: myAdjustments },
    ]),
  };
  const balance = myBalance?.outstanding ?? 0;
  const rejected = totals(myClaims, "rejected");
  const loading = mine.isLoading || paymentsQ.isLoading || adjQ.isLoading;

  return (
    <>
      <PageHeader title={greetingFor(fullName)} subtitle={orgName ?? undefined}>
        <RibbonAction
          icon={Plus}
          tone="primary"
          disabled={create.isPending}
          onClick={() => create.mutate()}
        >
          New claim
        </RibbonAction>
      </PageHeader>

      <div className={`${pageWidth} space-y-8 pt-4 pb-8`}>
        {!loading && <CutNotice claims={myClaims} />}
        <section className="space-y-3">
          <SectionTitle>My activities</SectionTitle>
          {loading ? (
            <CueRowSkeleton count={5} />
          ) : (
            <div className="flex flex-wrap gap-3">
              <Cue
                label="Drafts"
                value={draft.count}
                caption={formatINR(draft.amount)}
                onClick={() => void navigate({ to: "/app/claims" })}
              />
              <Cue
                label="Awaiting approval"
                value={submitted.count}
                caption={formatINR(submitted.amount)}
                tone={submitted.count > 0 ? "attention" : "default"}
                onClick={() => void navigate({ to: "/app/claims" })}
              />
              <Cue
                label="Approved"
                value={approved.count}
                caption={formatINR(approved.amount)}
                onClick={() => void navigate({ to: "/app/claims" })}
              />
              <Cue
                label="Received"
                value={received.count}
                caption={formatINR(received.amount)}
                tone="good"
                onClick={() => void navigate({ to: "/app/payments" })}
              />
              <Cue
                label={balance < 0 ? "Advance" : "Due to you"}
                value={formatINR(Math.abs(balance))}
                tone={balance > 0 ? "attention" : "default"}
              />
              {rejected.count > 0 && (
                <Cue
                  label="Rejected, needs changes"
                  value={rejected.count}
                  caption={formatINR(rejected.amount)}
                  tone="attention"
                  onClick={() => void navigate({ to: "/app/claims" })}
                />
              )}
            </div>
          )}
        </section>

        <div className="grid gap-6">
          <section className="space-y-2">
            <SectionTitle>My recent claims</SectionTitle>
            <Panel>
              {mine.isLoading ? (
                <TableSkeleton rows={4} />
              ) : myClaims.length === 0 ? (
                <EmptyState>No claims yet.</EmptyState>
              ) : (
                <ClaimsTable claims={myClaims.slice(0, 6)} />
              )}
            </Panel>
          </section>
        </div>
      </div>
    </>
  );
}
