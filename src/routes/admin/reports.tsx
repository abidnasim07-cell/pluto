import { createFileRoute } from "@tanstack/react-router";
import { Download, FilterX, Printer } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";

import { BarList, Columns } from "@/components/admin/bars";
import {
  EmptyState,
  PageHeader,
  PageNote,
  RibbonAction,
  StatStrip,
  fieldClass,
  pageWidth,
} from "@/components/bc/page";
import { ReportDetail, type DetailKind } from "@/components/report-detail";
import { ListPageSkeleton, StatStripSkeleton, TableSkeleton } from "@/components/skeletons";
import { StatusBadge } from "@/components/status-badge";
import { downloadCsv, printPage } from "@/lib/export";
import { NoAccess } from "@/components/no-access";
import { useAuth } from "@/lib/auth";
import { buildLedger } from "@/lib/ledger";
import {
  useAdjustments,
  useVendorPayments,
  useEmployeePayments,
  useLedgerApprovals,
  useLedgerReversals,
  useLedgerRevisions,
  useReportItems,
} from "@/lib/queries";
import { STATUS_LABEL, formatINR, type ClaimStatus } from "@/lib/reimbursement";
import { buildReport, spendOf, type Basis, type RangeKey, type ReportFilters } from "@/lib/report";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/admin/reports")({
  head: () => ({ meta: [{ title: "Reports — Pluto" }] }),
  component: Reports,
});

const RANGES: Array<[RangeKey, string]> = [
  ["30d", "Last 30 days"],
  ["90d", "Last 90 days"],
  ["fy", "This financial year"],
  ["all", "All time"],
];

/** One chart or list of the report, with its name. */
function Section({
  title,
  hint,
  children,
  className,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "min-w-0 rounded-2xl border bg-background p-5 print:break-inside-avoid",
        className,
      )}
    >
      <div className="mb-4 flex items-baseline justify-between gap-2">
        <h2 className="text-[15px] font-semibold">{title}</h2>
        {hint && <span className="text-xs text-muted-foreground print:hidden">{hint}</span>}
      </div>
      {children}
    </section>
  );
}

function Reports() {
  const { isAdmin, loading, can, featureOn } = useAuth();
  const q = useReportItems(isAdmin);
  const payQ = useEmployeePayments(isAdmin, true);
  // All time by default: due and advance are only a true balance over the whole history.
  const [f, setF] = useState<ReportFilters>({ basis: "approved", range: "all" });
  const [detail, setDetail] = useState<DetailKind | null>(null);

  const approvalsQ = useLedgerApprovals(isAdmin);
  const adjQ = useAdjustments(isAdmin, true);
  const vendorQ = useVendorPayments(isAdmin, true);
  const revQ = useLedgerRevisions(isAdmin);
  const reversalQ = useLedgerReversals(isAdmin);
  // Reports are built from the ledger lines, the same entries the Ledger page shows.
  const ledger = useMemo(
    () =>
      buildLedger(
        approvalsQ.data ?? [],
        payQ.data ?? [],
        adjQ.data ?? [],
        undefined,
        vendorQ.data ?? [],
        revQ.data ?? [],
        reversalQ.data ?? [],
      ),
    [approvalsQ.data, payQ.data, adjQ.data, vendorQ.data, revQ.data, reversalQ.data],
  );
  const report = useMemo(() => buildReport(q.data ?? [], f, ledger), [q.data, f, ledger]);

  if (loading) return <ListPageSkeleton />;
  if (!isAdmin) return <PageNote>Only admins can open this page.</PageNote>;
  if (!can("ledger_reports")) return <NoAccess right="ledger_reports" featureOn={featureOn} />;

  const pick = (dim: "category" | "employee" | "month") => (key: string) =>
    setF((cur) => ({ ...cur, [dim]: cur[dim] === key ? undefined : key }));
  const slicers = [
    f.category && {
      dim: "category" as const,
      label:
        [...report.byCategory, ...report.directSpend.byCategory].find((s) => s.key === f.category)
          ?.label ?? "Category",
    },
    f.employee && {
      dim: "employee" as const,
      label: report.byEmployee.find((s) => s.key === f.employee)?.label ?? "User",
    },
    f.month && {
      dim: "month" as const,
      label: report.byMonth.find((s) => s.key === f.month)?.label ?? f.month,
    },
  ].filter((x): x is { dim: "category" | "employee" | "month"; label: string } => !!x);

  function exportRows() {
    downloadCsv("report", [
      [
        "Date",
        "User",
        "Category",
        "Status",
        "Claim",
        "Claimed (INR)",
        "Approved (INR)",
        "Reason for cut",
        "Auto approved",
      ],
      ...report.rows.map((r) => [
        r.date,
        r.employee,
        r.category,
        STATUS_LABEL[r.status],
        r.documentNo ?? r.claimId,
        r.amount.toFixed(2),
        r.status === "approved" ? spendOf(r).toFixed(2) : "",
        r.cutReason ?? "",
        r.autoApproved ? "Yes" : "No",
      ]),
    ]);
  }

  function exportUsers() {
    downloadCsv("report-users", [
      ["User", "Claimed (INR)", "Approved (INR)", "Paid (INR)", "Due (+) / Advance (-) (INR)"],
      ...report.users.map((u) => [
        u.label,
        u.claimed.toFixed(2),
        u.approved.toFixed(2),
        u.paid.toFixed(2),
        u.due.toFixed(2),
      ]),
    ]);
  }

  const filterText = [RANGES.find(([k]) => k === f.range)?.[1], ...slicers.map((s) => s.label)]
    .filter(Boolean)
    .join(" · ");

  const pct = report.autoApprovedShare;
  const hrs = report.avgReviewHours;
  // Wait for the ledger too, so the money tiles never show a half-loaded figure.
  const busy =
    q.isLoading ||
    payQ.isLoading ||
    approvalsQ.isLoading ||
    adjQ.isLoading ||
    vendorQ.isLoading ||
    revQ.isLoading ||
    reversalQ.isLoading;
  const empty = !busy && report.rows.length === 0 && report.directSpend.entries.length === 0;

  return (
    <>
      <PageHeader title="Reports">
        <RibbonAction icon={Download} disabled={report.rows.length === 0} onClick={exportRows}>
          Export to Excel (CSV)
        </RibbonAction>
        <RibbonAction icon={Download} disabled={report.users.length === 0} onClick={exportUsers}>
          Export user summary (CSV)
        </RibbonAction>
        <RibbonAction icon={Printer} disabled={report.rows.length === 0} onClick={printPage}>
          Print / Save as PDF
        </RibbonAction>
        <RibbonAction
          icon={FilterX}
          disabled={slicers.length === 0}
          onClick={() => setF((c) => ({ basis: c.basis, range: c.range }))}
        >
          Clear filters
        </RibbonAction>
      </PageHeader>

      <div className={cn(pageWidth, "space-y-4 pt-3 pb-10")}>
        <div className="flex flex-wrap items-center gap-2 text-[13px] print:hidden">
          <select
            aria-label="Period"
            value={f.range}
            onChange={(e) => setF((c) => ({ ...c, range: e.target.value as RangeKey }))}
            className={fieldClass}
          >
            {RANGES.map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
          <div
            className="flex rounded-full border bg-background p-0.5"
            role="group"
            aria-label="Charts show"
          >
            {(
              [
                ["approved", "Approved only"],
                ["all", "All submitted"],
              ] as Array<[Basis, string]>
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                aria-pressed={f.basis === k}
                onClick={() => setF((c) => ({ ...c, basis: k }))}
                className={cn(
                  "h-8 cursor-pointer rounded-full px-3.5 font-medium transition-colors",
                  f.basis === k
                    ? "bg-foreground text-background"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {label}
              </button>
            ))}
          </div>
          {slicers.map((s) => (
            <button
              key={s.dim}
              type="button"
              onClick={() => setF((c) => ({ ...c, [s.dim]: undefined }))}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full bg-accent px-3.5 font-medium text-accent-foreground hover:bg-accent/70"
            >
              {s.label} <span aria-hidden>×</span>
              <span className="sr-only">Remove filter</span>
            </button>
          ))}
        </div>

        {busy ? (
          <div className="space-y-4">
            <StatStripSkeleton count={6} />
            <div className="overflow-hidden rounded-2xl border bg-background">
              <TableSkeleton rows={5} cols={4} />
            </div>
          </div>
        ) : empty ? (
          <EmptyState>No claims match this view yet.</EmptyState>
        ) : (
          <>
            {/* Money: what was claimed and approved, what was spent in total, and where users stand. */}
            <StatStrip
              className="sm:grid-cols-3 lg:auto-cols-auto lg:grid-flow-row lg:grid-cols-3 xl:grid-cols-6"
              stats={[
                {
                  label: "Claimed",
                  value: formatINR(report.claimed),
                  caption: `${report.claimCount} ${report.claimCount === 1 ? "claim" : "claims"}`,
                  onClick: () => setDetail("claimed"),
                },
                {
                  label: "Approved",
                  value: formatINR(report.approved),
                  caption: "claims, after cuts and revisions",
                  onClick: () => setDetail("approved"),
                },
                {
                  label: "Direct spend",
                  value: f.employee ? "—" : formatINR(report.directSpend.total),
                  caption: f.employee
                    ? "not tied to a user"
                    : `${report.directSpend.entries.length} vendor ${
                        report.directSpend.entries.length === 1 ? "payment" : "payments"
                      }`,
                  onClick: () => setDetail("direct"),
                },
                {
                  label: "Total spend",
                  value: formatINR(report.totalSpend),
                  caption: f.employee ? "approved for this user" : "approved + direct spend",
                  onClick: () => setDetail("total"),
                },
                {
                  label: "Paid",
                  value: formatINR(report.paid),
                  caption: "to users, incl. adjustments",
                  onClick: () => setDetail("paid"),
                },
                {
                  label: report.due !== null && report.due < 0 ? "Advance" : "Due",
                  value: report.due === null ? "—" : formatINR(Math.abs(report.due)),
                  caption:
                    report.due === null
                      ? "not split by category or month"
                      : report.due < 0
                        ? "paid ahead of approvals"
                        : "approved, not yet paid",
                  tone: report.due !== null && report.due > 0 ? "attention" : "default",
                  onClick: () => setDetail("due"),
                },
              ]}
            />
            {/* Workflow: how claims move through approval. */}
            <StatStrip
              className="grid-cols-1"
              stats={[
                {
                  label: "Waiting for review",
                  value: formatINR(report.waiting),
                  caption: "submitted, not yet decided",
                  tone: report.waiting > 0 ? "attention" : "default",
                },
                {
                  label: "Auto approved",
                  value: pct === null ? "—" : `${Math.round(pct * 100)}%`,
                  caption: "of approved claims",
                },
                {
                  label: "Average review time",
                  value:
                    hrs === null
                      ? "—"
                      : hrs < 48
                        ? `${hrs.toFixed(1)} h`
                        : `${(hrs / 24).toFixed(1)} d`,
                  caption: "by a person",
                },
              ]}
            />

            <div className="grid gap-4 lg:grid-cols-2">
              <Section title="Spend by month" hint="Click a month">
                <Columns data={report.byMonth} selected={f.month} onPick={pick("month")} />
              </Section>
              <Section title="Spend by category" hint="Click a category">
                <BarList data={report.byCategory} selected={f.category} onPick={pick("category")} />
              </Section>
              <Section title="Top users" hint="Click a user">
                <BarList data={report.byEmployee} selected={f.employee} onPick={pick("employee")} />
              </Section>
              <Section title="Claims by status" hint="Amount in each status">
                {report.byStatus.length === 0 ? (
                  <EmptyState>Nothing here.</EmptyState>
                ) : (
                  <BarList
                    data={report.byStatus.map((s) => ({
                      ...s,
                      label: STATUS_LABEL[s.key as ClaimStatus],
                      name: <StatusBadge status={s.key as ClaimStatus} />,
                    }))}
                  />
                )}
              </Section>
              {report.directSpend.byCategory.length > 0 && !f.employee && (
                <Section
                  title="Direct spend by category"
                  hint="Vendor payments, not tied to any user · click a category"
                  className="lg:col-span-2"
                >
                  <BarList
                    data={report.directSpend.byCategory}
                    selected={f.category}
                    onPick={pick("category")}
                  />
                </Section>
              )}
            </div>
          </>
        )}
      </div>
      <ReportDetail
        kind={detail}
        report={report}
        filterText={filterText}
        onClose={() => setDetail(null)}
        onPickUser={(id) => {
          setF((c) => ({ ...c, employee: id }));
          setDetail(null);
        }}
      />
    </>
  );
}
