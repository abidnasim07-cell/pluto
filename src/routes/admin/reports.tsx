import { createFileRoute } from "@tanstack/react-router";
import { Download, FilterX, Printer } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { Cue, EmptyState, PageHeader, RibbonAction } from "@/components/bc/page";
import { ReportDetail, type DetailKind } from "@/components/report-detail";
import { CueRowSkeleton, DashboardSkeleton, TableSkeleton } from "@/components/skeletons";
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
import {
  buildReport,
  spendOf,
  type Basis,
  type RangeKey,
  type ReportFilters,
  type Slice,
} from "@/lib/report";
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

const STATUS_COLOR: Record<ClaimStatus, string> = {
  draft: "var(--muted-foreground)",
  submitted: "var(--chart-1)",
  approved: "var(--chart-3)",
  paid: "var(--chart-2)",
  rejected: "var(--chart-5)",
};

/** ₹12.5k / ₹3.2L style labels so axis ticks stay short. */
function compact(n: number): string {
  const a = Math.abs(n);
  if (a >= 1e7) return `₹${(n / 1e7).toFixed(1)}Cr`;
  if (a >= 1e5) return `₹${(n / 1e5).toFixed(1)}L`;
  if (a >= 1e3) return `₹${(n / 1e3).toFixed(1)}k`;
  return `₹${Math.round(n)}`;
}

function Panel({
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
    <section className={cn("rounded-md border bg-bc-tile p-4 print:break-inside-avoid", className)}>
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold">{title}</h2>
        {hint && <span className="text-xs text-muted-foreground print:hidden">{hint}</span>}
      </div>
      {children}
    </section>
  );
}

const AXIS_TICK = { fill: "var(--muted-foreground)", fontSize: 11 };
const AXIS_LINE = { stroke: "var(--border)" };

const tooltipStyle = {
  background: "var(--popover)",
  border: "1px solid var(--border)",
  borderRadius: 6,
  fontSize: 12,
  color: "var(--popover-foreground)",
};

/** A bar chart whose bars act as slicers: click one to filter the whole dashboard. */
function SliceBars({
  data,
  selected,
  onPick,
  horizontal,
}: {
  data: Slice[];
  selected: string | undefined;
  onPick: (key: string) => void;
  horizontal?: boolean;
}) {
  if (data.length === 0) return <EmptyState>No spend in this view.</EmptyState>;
  const height = horizontal ? Math.max(180, data.length * 34 + 30) : 240;
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer>
        <BarChart
          data={data}
          layout={horizontal ? "vertical" : "horizontal"}
          margin={{ left: horizontal ? 8 : -8, right: 12, top: 4, bottom: 0 }}
        >
          <CartesianGrid
            strokeDasharray="3 3"
            stroke="var(--border)"
            vertical={!horizontal}
            horizontal={!horizontal}
          />
          {/* axes must be direct children: recharts does not look inside fragments */}
          <XAxis
            tick={AXIS_TICK}
            axisLine={AXIS_LINE}
            tickLine={false}
            {...(horizontal
              ? { type: "number" as const, tickFormatter: compact }
              : { type: "category" as const, dataKey: "label" })}
          />
          <YAxis
            tick={AXIS_TICK}
            axisLine={AXIS_LINE}
            tickLine={false}
            {...(horizontal
              ? { type: "category" as const, dataKey: "label", width: 92 }
              : { type: "number" as const, tickFormatter: compact, width: 52 })}
          />
          <Tooltip
            cursor={{ fill: "var(--muted)", opacity: 0.5 }}
            contentStyle={tooltipStyle}
            formatter={(v) => [formatINR(Number(v)), "Spend"]}
          />
          <Bar
            isAnimationActive={false}
            dataKey="amount"
            radius={horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0]}
            cursor="pointer"
            onClick={(d: unknown) => onPick((d as Slice).key)}
          >
            {data.map((s) => (
              <Cell
                key={s.key}
                fill="var(--chart-1)"
                fillOpacity={selected && selected !== s.key ? 0.3 : 1}
              />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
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

  if (loading) return <DashboardSkeleton />;
  if (!isAdmin) return <p className="p-6 text-sm">Only admins can open this page.</p>;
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

      <div className="space-y-4 p-4 sm:p-6">
        <div className="flex flex-wrap items-center gap-2 text-[13px] print:hidden">
          <select
            aria-label="Period"
            value={f.range}
            onChange={(e) => setF((c) => ({ ...c, range: e.target.value as RangeKey }))}
            className="h-8 rounded-md border border-input bg-background px-2"
          >
            {RANGES.map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
          <div
            className="flex overflow-hidden rounded-md border border-input"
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
                  "h-8 px-3 transition-colors",
                  f.basis === k
                    ? "bg-primary text-primary-foreground"
                    : "bg-background hover:bg-muted",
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
              className="inline-flex h-8 items-center gap-1.5 rounded-full bg-accent px-3 font-medium text-accent-foreground hover:bg-accent/70"
            >
              {s.label} <span aria-hidden>×</span>
              <span className="sr-only">Remove filter</span>
            </button>
          ))}
        </div>

        {busy ? (
          <div className="space-y-6">
            <CueRowSkeleton />
            <div className="border bg-background">
              <TableSkeleton rows={5} cols={4} />
            </div>
          </div>
        ) : empty ? (
          <EmptyState>No claims match this view yet.</EmptyState>
        ) : (
          <>
            {/* Money: what was claimed and approved, what was spent in total, and where users stand. */}
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
              <Cue
                className="min-w-0"
                label="Claimed"
                value={formatINR(report.claimed)}
                caption={`${report.claimCount} ${report.claimCount === 1 ? "claim" : "claims"}`}
                onClick={() => setDetail("claimed")}
              />
              <Cue
                className="min-w-0"
                label="Approved"
                value={formatINR(report.approved)}
                caption="claims, after cuts and revisions"
                tone="good"
                onClick={() => setDetail("approved")}
              />
              <Cue
                className="min-w-0"
                label="Direct spend"
                value={f.employee ? "—" : formatINR(report.directSpend.total)}
                caption={
                  f.employee
                    ? "not tied to a user"
                    : `${report.directSpend.entries.length} vendor ${
                        report.directSpend.entries.length === 1 ? "payment" : "payments"
                      }`
                }
                onClick={() => setDetail("direct")}
              />
              <Cue
                className="min-w-0"
                label="Total spend"
                value={formatINR(report.totalSpend)}
                caption={f.employee ? "approved for this user" : "approved + direct spend"}
                tone="good"
                onClick={() => setDetail("total")}
              />
              <Cue
                className="min-w-0"
                label="Paid"
                value={formatINR(report.paid)}
                caption="to users, incl. adjustments"
                onClick={() => setDetail("paid")}
              />
              <Cue
                className="min-w-0"
                onClick={() => setDetail("due")}
                label={report.due !== null && report.due < 0 ? "Advance" : "Due"}
                value={report.due === null ? "—" : formatINR(Math.abs(report.due))}
                caption={
                  report.due === null
                    ? "not split by category or month"
                    : report.due < 0
                      ? "paid ahead of approvals"
                      : "approved, not yet paid"
                }
                tone={report.due !== null && report.due > 0 ? "attention" : "default"}
              />
            </div>
            {/* Workflow: how claims move through approval. */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Cue
                className="min-w-0 min-h-20"
                label="Waiting for review"
                value={formatINR(report.waiting)}
                caption="submitted, not yet decided"
                tone={report.waiting > 0 ? "attention" : "default"}
              />
              <Cue
                className="min-w-0 min-h-20"
                label="Auto approved"
                value={pct === null ? "—" : `${Math.round(pct * 100)}%`}
                caption="of approved claims"
              />
              <Cue
                className="min-w-0 min-h-20"
                label="Average review time"
                value={
                  hrs === null
                    ? "—"
                    : hrs < 48
                      ? `${hrs.toFixed(1)} h`
                      : `${(hrs / 24).toFixed(1)} d`
                }
                caption="by a person"
              />
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <Panel title="Spend by month" hint="Click a month">
                <SliceBars data={report.byMonth} selected={f.month} onPick={pick("month")} />
              </Panel>
              <Panel title="Spend by category" hint="Click a category">
                <SliceBars
                  data={report.byCategory}
                  selected={f.category}
                  onPick={pick("category")}
                  horizontal
                />
              </Panel>
              <Panel title="Top users" hint="Click a user">
                <SliceBars
                  data={report.byEmployee}
                  selected={f.employee}
                  onPick={pick("employee")}
                  horizontal
                />
              </Panel>
              <Panel title="Claims by status" hint="Amount in each status">
                {report.byStatus.length === 0 ? (
                  <EmptyState>Nothing here.</EmptyState>
                ) : (
                  <div className="flex flex-wrap items-center gap-4">
                    <div className="h-[220px] w-[220px]">
                      <ResponsiveContainer>
                        <PieChart>
                          <Pie
                            isAnimationActive={false}
                            data={report.byStatus}
                            dataKey="amount"
                            nameKey="label"
                            innerRadius={58}
                            outerRadius={92}
                            paddingAngle={2}
                            stroke="var(--card)"
                          >
                            {report.byStatus.map((s) => (
                              <Cell key={s.key} fill={STATUS_COLOR[s.key as ClaimStatus]} />
                            ))}
                          </Pie>
                          <Tooltip
                            contentStyle={tooltipStyle}
                            formatter={(v, n) => [
                              formatINR(Number(v)),
                              STATUS_LABEL[n as ClaimStatus] ?? n,
                            ]}
                          />
                        </PieChart>
                      </ResponsiveContainer>
                    </div>
                    <ul className="space-y-1.5 text-[13px]">
                      {report.byStatus.map((s) => (
                        <li key={s.key} className="flex items-center gap-2">
                          <span
                            className="size-2.5 rounded-full"
                            style={{ background: STATUS_COLOR[s.key as ClaimStatus] }}
                          />
                          <span className="w-20">{STATUS_LABEL[s.key as ClaimStatus]}</span>
                          <span className="tabular-nums text-muted-foreground">
                            {formatINR(s.amount)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </Panel>
              {report.directSpend.byCategory.length > 0 && !f.employee && (
                <Panel
                  title="Direct spend by category"
                  hint="Vendor payments, not tied to any user · click a category"
                  className="lg:col-span-2"
                >
                  <SliceBars
                    data={report.directSpend.byCategory}
                    selected={f.category}
                    onPick={pick("category")}
                    horizontal
                  />
                </Panel>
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
