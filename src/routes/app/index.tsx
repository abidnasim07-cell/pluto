import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Plus } from "lucide-react";

import { ClaimsTable } from "@/components/claims-table";
import { Cue, EmptyState, PageHeader, RibbonAction, SectionTitle } from "@/components/bc/page";
import { MobileHome } from "@/components/mobile/home";
import { useAuth } from "@/lib/auth";
import { useIsMobile } from "@/lib/mobile";
import { useCreateClaim, useMyClaims } from "@/lib/queries";
import { formatINR, sumAmounts, type Claim, type ClaimStatus } from "@/lib/reimbursement";

export const Route = createFileRoute("/app/")({
  head: () => ({ meta: [{ title: "Home — Pluto" }] }),
  component: HomeRoute,
});

function totals(claims: Claim[], status: ClaimStatus) {
  const rows = claims.filter((c) => c.status === status);
  return { count: rows.length, amount: sumAmounts(rows.map((c) => ({ amount: c.total_amount }))) };
}

function HomeRoute() {
  return useIsMobile() ? <MobileHome /> : <DesktopHome />;
}

function DesktopHome() {
  const navigate = useNavigate();
  const { userId, fullName, orgName } = useAuth();
  const mine = useMyClaims(userId);
  const create = useCreateClaim();

  const myClaims = mine.data ?? [];
  const name = fullName ?? "";

  const draft = totals(myClaims, "draft");
  const submitted = totals(myClaims, "submitted");
  const approved = totals(myClaims, "approved");
  const paid = totals(myClaims, "paid");
  const rejected = totals(myClaims, "rejected");

  return (
    <>
      <PageHeader title="Home" subtitle={name ? `${name} · ${orgName ?? ""}` : undefined}>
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
              label="Approved, to be paid"
              value={approved.count}
              caption={formatINR(approved.amount)}
              onClick={() => void navigate({ to: "/app/claims" })}
            />
            <Cue
              label="Paid"
              value={paid.count}
              caption={formatINR(paid.amount)}
              tone="good"
              onClick={() => void navigate({ to: "/app/claims" })}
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
        </section>

        <div className="grid gap-6">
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
        </div>
      </div>
    </>
  );
}
