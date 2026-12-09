import type { LedgerEntry } from "@/lib/ledger";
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
  /**
   * Approved for this line once the claim is approved (less than amount when cut). For claims not
   * yet approved it is the claimed amount. Absent means the same as amount.
   */
  approvedAmount?: number;
  /** Why the line was approved for less than claimed. */
  cutReason?: string | null;
  /** The claim's approval was reversed in the ledger: the line no longer counts as approved. */
  approvalReversed?: boolean;
  /** RC / PRC number of the claim, for the detail lists. */
  documentNo?: string;
  /** What the expense line was for. */
  description?: string;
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

/**
 * What a line counts as in spend charts: the approved amount once approved (less than claimed when
 * the approver cut it), otherwise the claimed amount.
 */
export const spendOf = (i: ReportItem) =>
  i.status === "approved" ? (i.approvalReversed ? 0 : (i.approvedAmount ?? i.amount)) : i.amount;

/** Approved, and the approval was not reversed in the ledger. */
const approvedLine = (i: ReportItem) => i.status === "approved" && !i.approvalReversed;

/** Claimed minus approved for an approved line (0 when approved in full or not approved yet). */
export const cutOf = (i: ReportItem) =>
  approvedLine(i) ? money(paise(i.amount) - paise(i.approvedAmount ?? i.amount)) : 0;

function rollup(items: ReportItem[], key: (i: ReportItem) => [string, string]): Slice[] {
  const m = new Map<string, { label: string; p: number }>();
  for (const it of items) {
    const [k, label] = key(it);
    const cur = m.get(k) ?? { label, p: 0 };
    cur.p += paise(spendOf(it));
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

/** A line that changes a user's paid: payments and adjustments (not approvals, not vendor payments). */
const isPaid = (e: LedgerEntry) => e.type === "payment" || e.type === "adjustment";
/** Approval lines and claim revisions: together they are what was approved. */
const isApproval = (e: LedgerEntry) => e.type === "approved" || e.type === "revision";

/** Newest first by date, then by entry number for ledger lines, like the Ledger page. */
function newestFirst<T extends { date: string; entryNo?: number }>(xs: T[]): T[] {
  return [...xs].sort(
    (a, b) =>
      b.date.slice(0, 10).localeCompare(a.date.slice(0, 10)) || (b.entryNo ?? 0) - (a.entryNo ?? 0),
  );
}

export interface Report {
  /** Lines after every filter (what the numbers below are computed from). */
  rows: ReportItem[];
  claimed: number;
  /** Cut by approvers: claimed minus approved on approved lines (partial approval). */
  notApproved: number;
  approved: number;
  /** Approved plus direct spend: everything the company spent. Direct spend drops out when a
   * user is chosen, because no user is behind a vendor payment. */
  totalSpend: number;
  /** Total payments made to users in the period (for the selected user, if one is chosen). */
  paid: number;
  /**
   * Approved minus paid: positive is due, negative is an advance. Null while a category or month
   * filter is on, because payments cannot be split by category or month.
   */
  due: number | null;
  /** Claimed, approved, paid and due for every user in the period. */
  users: UserRow[];
  /**
   * What sits behind each headline tile, so clicking a tile lists exactly what adds up to it.
   * Approved lists ledger approval lines, unless a category or month is picked: then the ledger
   * cannot be split and the approved expense lines are listed instead (approvedItems).
   */
  detail: {
    claimed: ReportItem[];
    approvedEntries: LedgerEntry[] | null;
    approvedItems: ReportItem[];
    /** Approved lines that were cut (approved for less than claimed), with their reasons. */
    cut: ReportItem[];
    /** Payments and adjustment lines (credit minus debit is what each line adds to paid). */
    paid: LedgerEntry[];
    /** Users with something due (positive) or an advance (negative). Null when due is hidden. */
    due: UserRow[] | null;
  };
  /** Vendor payments (money paid straight to vendors): kept apart from every user figure. */
  directSpend: { total: number; entries: LedgerEntry[]; byCategory: Slice[] };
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
  /** The ledger: approvals (debit), payments and adjustments (credit or debit). */
  ledger: LedgerEntry[] = [],
  now: Date = new Date(),
): Report {
  const start = rangeStart(f.range, now);
  const inScope = all.filter((i) => i.status !== "draft" && (!start || i.date >= start));
  const basisOk = (i: ReportItem) =>
    f.basis === "all" ? i.status !== "rejected" : approvedLine(i);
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

  // Approved, paid and due come from the ledger lines. Paid is payments plus adjustments (a payer's
  // paid goes down, the receiver's goes up). The ledger has no category or month split, so those
  // slicers fall back to the expense lines for approved and hide due.
  const ledgerIn = ledger.filter((e) => !start || e.date.slice(0, 10) >= start);
  const forUser = (e: LedgerEntry) => !f.employee || e.employeeId === f.employee;
  const noSplit = !f.category && !f.month;
  const ledgerApproved = money(
    ledgerIn
      .filter((e) => isApproval(e) && forUser(e))
      .reduce((a, e) => a + paise(e.debit) - paise(e.credit), 0),
  );
  const paidTotal = money(
    ledgerIn
      .filter((e) => isPaid(e) && forUser(e))
      .reduce((a, e) => a + paise(e.credit) - paise(e.debit), 0),
  );
  const approvedItems = rows.filter(approvedLine);
  const approvedTotal = noSplit
    ? ledgerApproved
    : money(approvedItems.reduce((a, i) => a + paise(spendOf(i)), 0));
  // Partial approval: lines approved for less than claimed.
  const cutItems = approvedItems.filter((i) => cutOf(i) > 0);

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
  for (const i of inScope) user(i.employeeId, i.employee).claimed += paise(i.amount);
  for (const e of ledgerIn) {
    if (e.type === "vendor") continue; // belongs to no user
    const u = user(e.employeeId, e.employee);
    if (isApproval(e)) u.approved += paise(e.debit) - paise(e.credit);
    else u.paid += paise(e.credit) - paise(e.debit);
  }

  // Direct spend: vendor payments. Period, category and month apply; a user filter does not,
  // because no user is behind them. It never feeds claimed, approved, paid or due.
  const direct = newestFirst(
    ledgerIn.filter(
      (e) =>
        e.type === "vendor" &&
        (!f.category || e.categoryId === f.category || (f.category === "none" && !e.categoryId)) &&
        (!f.month || e.date.slice(0, 7) === f.month),
    ),
  );
  const directByCat = new Map<string, { label: string; p: number }>();
  for (const e of direct) {
    const k = e.categoryId ?? "none";
    const cur = directByCat.get(k) ?? { label: e.category, p: 0 };
    cur.p += paise(e.credit) - paise(e.debit); // a reversal takes it back
    directByCat.set(k, cur);
  }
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

  const directTotal = money(direct.reduce((a, e) => a + paise(e.credit) - paise(e.debit), 0));
  return {
    rows,
    claimed: sum(rows),
    totalSpend: money(paise(approvedTotal) + (f.employee ? 0 : paise(directTotal))),
    notApproved: money(cutItems.reduce((a, i) => a + paise(cutOf(i)), 0)),
    approved: approvedTotal,
    paid: paidTotal,
    due: noSplit ? money(paise(approvedTotal) - paise(paidTotal)) : null,
    users,
    detail: {
      claimed: newestFirst(rows),
      approvedEntries: noSplit
        ? newestFirst(ledgerIn.filter((e) => isApproval(e) && forUser(e)))
        : null,
      approvedItems: newestFirst(approvedItems),
      cut: newestFirst(cutItems),
      paid: newestFirst(ledgerIn.filter((e) => isPaid(e) && forUser(e))),
      due: noSplit
        ? users.filter((u) => (!f.employee || u.id === f.employee) && paise(u.due) !== 0)
        : null,
    },
    directSpend: {
      total: directTotal,
      entries: direct,
      byCategory: [...directByCat.entries()]
        .map(([key, v]) => ({ key, label: v.label, amount: money(v.p) }))
        .sort((a, b) => b.amount - a.amount),
    },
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
