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

/** A payment made to a user. Paid is counted from these, never from a claim's status. */
export interface ReportPayment {
  amount: number;
  employeeId: string;
  employee: string;
  /** Day the money was sent, YYYY-MM-DD. */
  paidOn: string;
}

/** One line of the user-wise table. */
export interface UserRow {
  id: string;
  label: string;
  claimed: number;
  approved: number;
  paid: number;
  /** Approved minus paid. Positive: still to be paid (due). Negative: paid ahead (advance). */
  due: number;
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
  /** Total payments made to users in the period (for the selected user, if one is chosen). */
  paid: number;
  /**
   * Approved minus paid: positive is due, negative is an advance. Null while a category or month
   * filter is on, because payments cannot be split by category or month.
   */
  due: number | null;
  /** Claimed, approved, paid and due for every user in the period. */
  users: UserRow[];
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
export function buildReport(
  all: ReportItem[],
  f: ReportFilters,
  payments: ReportPayment[] = [],
  now: Date = new Date(),
): Report {
  const start = rangeStart(f.range, now);
  const inScope = all.filter((i) => i.status !== "draft" && (!start || i.date >= start));
  const basisOk = (i: ReportItem) =>
    f.basis === "all" ? i.status !== "rejected" : i.status === "approved";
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
  const approvedClaims = [...claims.values()].filter((c) => c.status === "approved");
  const decided = [...claims.values()].filter(
    (c) => !c.autoApproved && c.reviewedAt && c.submittedAt,
  );
  const hours = decided.map(
    (c) => (new Date(c.reviewedAt!).getTime() - new Date(c.submittedAt!).getTime()) / 36e5,
  );

  const chartRows = (skip: "category" | "employee" | "month") =>
    inScope.filter(by(skip)).filter(basisOk);
  const top = (s: Slice[], n: number) => s.sort((a, b) => b.amount - a.amount).slice(0, n);

  // Payments follow the period and the chosen user. They have no category or month.
  const paidIn = payments.filter((p) => !start || p.paidOn >= start);
  const paidTotal = money(
    paidIn
      .filter((p) => !f.employee || p.employeeId === f.employee)
      .reduce((a, p) => a + paise(p.amount), 0),
  );
  const approvedTotal = sum(rows.filter((i) => i.status === "approved"));
  const noSplit = !f.category && !f.month;

  // User-wise table: every user, whatever category, month or user is picked.
  const perUser = new Map<
    string,
    { label: string; claimed: number; approved: number; paid: number }
  >();
  const user = (id: string, label: string) => {
    let u = perUser.get(id);
    if (!u) perUser.set(id, (u = { label, claimed: 0, approved: 0, paid: 0 }));
    return u;
  };
  // Only the period applies, so claimed, approved and paid always line up (due = approved - paid).
  for (const i of inScope) {
    const u = user(i.employeeId, i.employee);
    u.claimed += paise(i.amount);
    if (i.status === "approved") u.approved += paise(i.amount);
  }
  for (const p of paidIn) user(p.employeeId, p.employee).paid += paise(p.amount);
  const users = [...perUser.entries()]
    .map<UserRow>(([id, u]) => ({
      id,
      label: u.label,
      claimed: money(u.claimed),
      approved: money(u.approved),
      paid: money(u.paid),
      due: money(u.approved - u.paid),
    }))
    .sort((a, b) => b.due - a.due || a.label.localeCompare(b.label));

  return {
    rows,
    claimed: sum(rows),
    approved: approvedTotal,
    paid: paidTotal,
    due: noSplit ? money(paise(approvedTotal) - paise(paidTotal)) : null,
    users,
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
