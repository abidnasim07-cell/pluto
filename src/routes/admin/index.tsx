import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { useMemo } from "react";

import { Orbit } from "@/components/admin/orbit";
import { ClaimsTable } from "@/components/claims-table";
import { EmptyState, Panel, SectionTitle, StatStrip, pageWidth } from "@/components/bc/page";
import { Bone, StatStripSkeleton, TableSkeleton } from "@/components/skeletons";
import { useAuth } from "@/lib/auth";
import { greetingFor } from "@/lib/greeting";
import { employeeBalances, payRef } from "@/lib/ledger";
import {
  useAdjustments,
  useAllClaims,
  useEmployeePayments,
  usePendingApprovals,
} from "@/lib/queries";
import {
  claimAmount,
  approvedTotals,
  formatDate,
  formatINR,
  personName,
  sumAmounts,
  type Claim,
  type ClaimStatus,
} from "@/lib/reimbursement";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/admin/")({
  head: () => ({ meta: [{ title: "Dashboard — Pluto" }] }),
  component: Dashboard,
});

const NONE: Claim[] = [];
const heroButton =
  "inline-flex h-11 items-center gap-2 rounded-full px-5 text-sm font-semibold transition-colors";
const moreLink =
  "inline-flex items-center gap-1 text-[13px] font-medium text-primary underline-offset-4 hover:underline";

function totals(claims: Claim[], status: ClaimStatus) {
  const rows = claims.filter((c) => c.status === status);
  return { count: rows.length, amount: sumAmounts(rows.map((c) => ({ amount: claimAmount(c) }))) };
}

function Dashboard() {
  const navigate = useNavigate();
  const { userId, fullName, orgName, isAdmin, can } = useAuth();
  const all = useAllClaims(true);
  const pending = usePendingApprovals(true);
  const payments = useEmployeePayments(true);

  const claims = useMemo(() => (all.data ?? NONE).filter((c) => c.status !== "draft"), [all.data]);
  const toReview = (pending.data ?? NONE).filter((c) => c.user_id !== userId);
  const waitingAmounts = toReview.map((c) => claimAmount(c));
  // Same as the ledger: approved or paid, net of cuts, revisions and reversals.
  const approved = approvedTotals(claims);
  const paidOut = {
    count: (payments.data ?? []).length,
    amount: sumAmounts((payments.data ?? []).map((p) => ({ amount: p.amount }))),
  };
  const rejected = totals(claims, "rejected");
  const loading = all.isLoading || pending.isLoading || payments.isLoading;
  const canPay = isAdmin && can("payments");

  return (
    <>
      <section className="overflow-hidden bg-ink text-white print:hidden">
        <div
          className={cn(
            pageWidth,
            "flex min-h-64 items-center justify-between gap-8 py-10 lg:h-80 lg:py-0",
          )}
        >
          <div className="min-w-0">
            {/* The bar already says "Dashboard", so the page opens with a greeting instead. */}
            <h1 className="font-display text-[clamp(2rem,3.6vw,3.25rem)] font-bold leading-[1.05] tracking-tight">
              {greetingFor(fullName)}
            </h1>
            {orgName && <p className="mt-2 text-sm text-white/70">{orgName}</p>}
            {loading ? (
              <Bone className="mt-6 h-6 w-72 opacity-20" />
            ) : (
              <p className="mt-5 text-lg text-white/90">
                {toReview.length === 0
                  ? "No claims are waiting for you."
                  : `${toReview.length} ${toReview.length === 1 ? "claim is" : "claims are"} waiting for you, ${formatINR(sumAmounts(waitingAmounts.map((amount) => ({ amount }))))} in all.`}
              </p>
            )}
            <div className="mt-6 flex flex-wrap gap-3">
              <Link
                to="/admin/approvals"
                className={cn(heroButton, "bg-peach text-ink hover:bg-white")}
              >
                Review claims
              </Link>
              {canPay && (
                <Link
                  to="/admin/payments"
                  search={{ new: true }}
                  className={cn(heroButton, "bg-white/10 text-white hover:bg-white/20")}
                >
                  Record payment
                </Link>
              )}
            </div>
          </div>
          <div className="hidden shrink-0 lg:block xl:mr-10">
            <Orbit amounts={waitingAmounts} />
          </div>
        </div>
      </section>

      <div className={cn(pageWidth, "space-y-8 pt-6 pb-10")}>
        {loading ? (
          <StatStripSkeleton />
        ) : (
          <StatStrip
            stats={[
              {
                label: "Approved",
                value: formatINR(approved.amount),
                caption: count(approved.count, "claim"),
                onClick: () => void navigate({ to: "/admin/claims" }),
              },
              {
                label: "Paid out",
                value: formatINR(paidOut.amount),
                caption: count(paidOut.count, "payment"),
                onClick: () => void navigate({ to: "/admin/payments" }),
              },
              {
                label: "Rejected",
                value: formatINR(rejected.amount),
                caption: count(rejected.count, "claim"),
                onClick: () => void navigate({ to: "/admin/claims" }),
              },
              {
                label: "All submitted claims",
                value: formatINR(sumAmounts(claims.map((c) => ({ amount: claimAmount(c) })))),
                caption: count(claims.length, "claim"),
                onClick: () => void navigate({ to: "/admin/claims" }),
              },
            ]}
          />
        )}

        <section className="space-y-3">
          <SectionTitle
            right={
              toReview.length > 8 && (
                <Link to="/admin/approvals" className={moreLink}>
                  All {toReview.length} waiting <ArrowRight aria-hidden className="size-3.5" />
                </Link>
              )
            }
          >
            Waiting for your review
          </SectionTitle>
          <Panel>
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
          </Panel>
        </section>

        {canPay && !loading && (
          <div className="grid items-start gap-6 lg:grid-cols-2">
            <OwedToUsers claims={claims} />
            <section className="space-y-3">
              <SectionTitle
                right={
                  <Link to="/admin/payments" className={moreLink}>
                    All payments <ArrowRight aria-hidden className="size-3.5" />
                  </Link>
                }
              >
                Latest payments
              </SectionTitle>
              <Panel>
                {paidOut.count === 0 ? (
                  <EmptyState>No payments yet.</EmptyState>
                ) : (
                  <ul className="divide-y">
                    {(payments.data ?? []).slice(0, 5).map((p) => (
                      <li key={p.id} className="flex h-14 items-center gap-3 px-5 text-sm">
                        <span className="min-w-0 flex-1 truncate font-medium">{p.employee}</span>
                        <span className="text-[13px] text-muted-foreground tabular-nums">
                          {payRef(p.payment_number)} · {formatDate(p.paid_on)}
                        </span>
                        <span className="w-28 text-right font-semibold tabular-nums">
                          {formatINR(p.amount)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>
            </section>
          </div>
        )}
      </div>
    </>
  );
}

const count = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/** The people owed the most, worked out the same way as the Payments page and the ledger. */
function OwedToUsers({ claims }: { claims: Claim[] }) {
  const payments = useEmployeePayments(true);
  const adjustments = useAdjustments(true);
  const owed = useMemo(() => {
    const names = new Map<string, string>();
    for (const p of payments.data ?? []) names.set(p.employee_id, p.employee);
    for (const j of adjustments.data ?? []) names.set(j.to_id, j.to);
    for (const c of claims) names.set(c.user_id, personName(c.profiles));
    return [...employeeBalances(claims, payments.data ?? [], adjustments.data ?? [])]
      .map(([id, b]) => ({ id, name: names.get(id) ?? "Unknown", due: b.outstanding }))
      .filter((r) => r.due > 0)
      .sort((a, b) => b.due - a.due);
  }, [claims, payments.data, adjustments.data]);

  return (
    <section className="space-y-3">
      <SectionTitle
        right={
          owed.length > 0 && (
            <span className="text-[13px] text-muted-foreground tabular-nums">
              {formatINR(sumAmounts(owed.map((r) => ({ amount: r.due }))))} in all
            </span>
          )
        }
      >
        Owed to users
      </SectionTitle>
      <Panel>
        {adjustments.isLoading ? (
          <TableSkeleton rows={3} cols={3} />
        ) : owed.length === 0 ? (
          <EmptyState>Nothing is owed.</EmptyState>
        ) : (
          <ul className="divide-y">
            {owed.slice(0, 5).map((r) => (
              <li key={r.id} className="flex h-14 items-center gap-3 pr-3 pl-5 text-sm">
                <span className="min-w-0 flex-1 truncate font-medium">{r.name}</span>
                <span className="font-semibold tabular-nums">{formatINR(r.due)}</span>
                <Link
                  to="/admin/payments"
                  search={{ to: r.id }}
                  aria-label={`Pay ${r.name}`}
                  className="rounded-full px-3 py-1.5 text-[13px] font-semibold text-primary transition-colors hover:bg-secondary"
                >
                  Pay
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </section>
  );
}
