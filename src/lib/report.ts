import type { ClaimStatus } from "@/lib/reimbursement";

/** One expense line of a submitted claim, flattened for reporting. */
export interface ReportItem {
  amount: number;
  /** Expense date, YYYY-MM-DD. */
  date: string;
  categoryId: string | null;
  category: string;
  status: ClaimStatus;
  employeeId: string;
  employee: string;
  claimId: string;
  autoApproved: boolean;
  submittedAt: string | null;
  reviewedAt: string | null;
}

export type Basis = "approved" | "all";
export type RangeKey = "30d" | "90d" | "fy" | "all";

export interface ReportFilters {
  basis: Basis;
  range: RangeKey;
  category?: string | undefined;
  employee?: string | undefined;
  month?: string | undefined;
}

export interface Slice {
  key: string;
  label: string;
  amount: number;
}

const paise = (n: number) => Math.round(n * 100);
const money = (p: number) => p / 100;

/** First day of the range as YYYY-MM-DD, or null for "all". Financial year starts on 1 April. */
export function rangeStart(range: RangeKey, now: Date = new Date()): string | null {
  const iso = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  if (range === "all") return null;
  if (range === "fy") {
    const y = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
    return `${y}-04-01`;
  }
  const d = new Date(now);
  d.setDate(d.getDate() - (range === "30d" ? 30 : 90));
  return iso(d);
}

function rollup(items: ReportItem[], key: (i: ReportItem) => [string, string]): Slice[] {
  const m = new Map<string, { label: string; p: number }>();
  for (const it of items) {
    const [k, label] = key(it);
    const cur = m.get(k) ?? { label, p: 0 };
    cur.p += paise(it.amount);
    m.set(k, cur);
  }
  return [...m.entries()].map(([k, v]) => ({ key: k, label: v.label, amount: money(v.p) }));
}

export function monthLabel(ym: string): string {
  const [y, m] = ym.split("-");
  const names = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];
  return `${names[Number(m) - 1] ?? ym} ${String(y).slice(2)}`;
}

export interface Report {
  /** Lines after every filter (what the numbers below are computed from). */
  rows: ReportItem[];
  claimed: number;
  approved: number;
  paid: number;
  waiting: number;
  rejected: number;
  claimCount: number;
  autoApprovedShare: number | null;
  /** Average hours between submission and a person's decision, or null when none yet. */
  avgReviewHours: number | null;
  byMonth: Slice[];
  byCategory: Slice[];
  byEmployee: Slice[];
  byStatus: Slice[];
}

/**
 * Builds every number and chart series on the dashboard. Filters on category, employee and month
 * (the Power BI style "slicers") apply to all of them except the series of the dimension being
 * clicked, so a chart keeps showing its siblings while one is selected.
 */
export function buildReport(all: ReportItem[], f: ReportFilters, now: Date = new Date()): Report {
  const start = rangeStart(f.range, now);
  const inScope = all.filter((i) => i.status !== "draft" && (!start || i.date >= start));
  const basisOk = (i: ReportItem) =>
    f.basis === "all" ? i.status !== "rejected" : i.status === "approved" || i.status === "paid";
  const by = (skip: "category" | "employee" | "month" | null) => (i: ReportItem) =>
    (skip === "category" ||
      !f.category ||
      i.categoryId === f.category ||
      (f.category === "none" && !i.categoryId)) &&
    (skip === "employee" || !f.employee || i.employeeId === f.employee) &&
    (skip === "month" || !f.month || i.date.slice(0, 7) === f.month);

  const rows = inScope.filter(by(null));
  const sum = (xs: ReportItem[]) => money(xs.reduce((a, i) => a + paise(i.amount), 0));

  const claims = new Map<string, ReportItem>();
  for (const r of rows) claims.set(r.claimId, r);
  const approvedClaims = [...claims.values()].filter(
    (c) => c.status === "approved" || c.status === "paid",
  );
  const decided = [...claims.values()].filter(
    (c) => !c.autoApproved && c.reviewedAt && c.submittedAt,
  );
  const hours = decided.map(
    (c) => (new Date(c.reviewedAt!).getTime() - new Date(c.submittedAt!).getTime()) / 36e5,
  );

  const chartRows = (skip: "category" | "employee" | "month") =>
    inScope.filter(by(skip)).filter(basisOk);
  const top = (s: Slice[], n: number) => s.sort((a, b) => b.amount - a.amount).slice(0, n);

  return {
    rows,
    claimed: sum(rows),
    approved: sum(rows.filter((i) => i.status === "approved" || i.status === "paid")),
    paid: sum(rows.filter((i) => i.status === "paid")),
    waiting: sum(rows.filter((i) => i.status === "submitted")),
    rejected: sum(rows.filter((i) => i.status === "rejected")),
    claimCount: claims.size,
    autoApprovedShare:
      approvedClaims.length === 0
        ? null
        : approvedClaims.filter((c) => c.autoApproved).length / approvedClaims.length,
    avgReviewHours: hours.length === 0 ? null : hours.reduce((a, b) => a + b, 0) / hours.length,
    byMonth: rollup(chartRows("month"), (i) => [
      i.date.slice(0, 7),
      monthLabel(i.date.slice(0, 7)),
    ]).sort((a, b) => a.key.localeCompare(b.key)),
    byCategory: top(
      rollup(chartRows("category"), (i) => [i.categoryId ?? "none", i.category]),
      8,
    ),
    byEmployee: top(
      rollup(chartRows("employee"), (i) => [i.employeeId, i.employee]),
      8,
    ),
    byStatus: rollup(inScope.filter(by(null)), (i) => [i.status, i.status]).sort(
      (a, b) => b.amount - a.amount,
    ),
  };
}
