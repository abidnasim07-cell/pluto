import {
  claimRef,
  netApproved,
  postedRef,
  sumAmounts,
  type ClaimStatus,
} from "@/lib/reimbursement";

/** An approval of a claim: this is what debits the ledger. */
export interface LedgerApproval {
  id: string;
  created_at: string;
  actor: string;
  claim_id: string;
  claim_number: number | null;
  /** PRC number given on approval. Claims approved before PRC existed have none. */
  posted_number?: number | null;
  title: string;
  employee_id: string;
  employee: string;
  /** Approved amount: what the ledger posts. */
  amount: number;
  /** Claimed amount, when known. More than amount when some lines were cut. */
  claimed?: number;
  /** True when the system approved the claim because it was within the organisation limit. */
  auto_approved?: boolean;
  /** Expense date of the claim (latest of its items): this is the expense date. */
  expense_date?: string | null;
  /** When the claim was submitted. */
  submitted_at?: string | null;
  /** Categories of the claim's expense lines. */
  categories?: string[];
  /** Sources (vendor or platform) of the claim's expense lines; blank ones left out. */
  sources?: string[];
}

/** A payment made to an employee (not to one claim): this is what credits the ledger. */
export interface LedgerPayment {
  id: string;
  payment_number: number;
  created_at: string;
  /** Date the money was sent (YYYY-MM-DD). */
  paid_on: string;
  actor: string;
  employee_id: string;
  employee: string;
  amount: number;
  reference: string | null;
  note: string | null;
}

/** A user to user adjustment: `from` paid `to`. It touches the ledger and both users, never reports. */
export interface LedgerAdjustment {
  id: string;
  adjustment_number: number;
  created_at: string;
  /** Date of the adjustment (YYYY-MM-DD). */
  adjusted_on: string;
  actor: string;
  from_id: string;
  from: string;
  to_id: string;
  to: string;
  amount: number;
  note: string | null;
}

/**
 * A payment the office made straight to a vendor (not to a user, not against a claim).
 * It is money spent, so it is a debit and shows as a positive amount (a reversal shows negative). It
 * belongs to no user: it never changes anyone's claimed, approved, paid or due. Reports show it as
 * Direct spend.
 */
export interface LedgerVendorPayment {
  id: string;
  payment_number: number;
  created_at: string;
  /** Date the money was sent (YYYY-MM-DD). */
  paid_on: string;
  actor: string;
  payee: string;
  amount: number;
  category_id: string | null;
  category: string | null;
  reference: string | null;
  note: string | null;
}

/**
 * A revision of an approved claim: the approved amount of some lines changed afterwards. It posts
 * one extra line under the claim's same document number (debit when raised, credit when lowered),
 * with the claim's expense and submission dates; its approval date is when it was revised.
 */
export interface LedgerRevision {
  id: string;
  created_at: string;
  actor: string;
  claim_id: string;
  claim_number: number | null;
  posted_number?: number | null;
  title: string;
  employee_id: string;
  employee: string;
  old_total: number;
  new_total: number;
  comment: string | null;
  expense_date?: string | null;
  submitted_at?: string | null;
  categories?: string[];
  sources?: string[];
}

/** What a ledger line comes from: the row a reversal points at. */
export type LedgerSource = "approval" | "revision" | "payment" | "adjustment" | "vendor";

/**
 * A reversal of a ledger entry: posts the exact opposite of every line of that entry (both lines of
 * an adjustment) with the same expense date and document number. Created by, submission date and
 * approval date are the admin and the time of the reversal.
 */
export interface LedgerReversal {
  id: string;
  source_type: LedgerSource;
  source_id: string;
  reason: string;
  actor: string;
  created_at: string;
}

export type LedgerType = "approved" | "revision" | "payment" | "adjustment" | "vendor";

export const LEDGER_TYPE_LABEL: Record<LedgerType, string> = {
  approved: "Approved",
  revision: "Claim revision",
  payment: "Payment",
  adjustment: "Adjustment",
  vendor: "Vendor payment",
};

export interface LedgerEntry {
  entryNo: number;
  /** Expense date: the expense date for a claim, the day the money was sent for a payment. */
  date: string;
  type: LedgerType;
  /** PRC-0001 for a claim approved with a PRC (older ones show their RC), PAY-0001 for a payment. */
  documentNo: string;
  claimId: string | null;
  description: string;
  /** Categories of the claim's expense lines, joined with ", ". Empty for payments and adjustments. */
  category: string;
  /** Sources (vendor or platform) of the claim's expense lines, joined with ", ". Empty for other lines. */
  sources: string;
  /** Category id of a vendor payment, so reports can filter it. Absent for other lines. */
  categoryId?: string | null;
  employeeId: string;
  employee: string;
  postedBy: string;
  /** "Auto approve" for automatically approved claims, otherwise the approver. Empty for payments. */
  approvedBy: string;
  reference: string | null;
  debit: number;
  credit: number;
  /** When the claim was submitted (with time). Empty for payments. */
  submittedAt: string | null;
  /** When the claim was approved (with time). Empty for payments. */
  approvedAt: string | null;
  /** The row this line comes from, so it can be reversed. */
  source?: {
    type: LedgerSource;
    id: string;
    /** Adjustments have two lines: 0 = from, 1 = to. */ side?: number;
  };
  /** This line has been reversed by a later reversal line. */
  reversed?: boolean;
  /** This line is a reversal of an earlier line (and cannot itself be reversed). */
  reversal?: boolean;
  /** Stored in the database: this line was reversed, or is the reversal line itself. */
  isReversed?: boolean;
}

/** Who created the line: the approver of a claim, otherwise who posted it. */
export const createdBy = (e: LedgerEntry) => e.approvedBy || e.postedBy;

export const payRef = (n: number) => `PAY-${String(n).padStart(4, "0")}`;
export const adjRef = (n: number) => `ADJ-${String(n).padStart(4, "0")}`;
export const vpRef = (n: number) => `VP-${String(n).padStart(4, "0")}`;

/**
 * Amount shown to people is signed: positive for a debit (approved), negative for a credit (payment).
 * Raw ledger: approving a claim is a debit, a payment to a user is a credit. Entries run oldest first
 * (by when they were posted). There is no running balance: due and advance are worked out in Reports.
 */
/** One stored ledger line: its fixed Entry No. and whether it is reversed or a reversal. */
export interface LedgerLine {
  entry_no: number;
  source_type: LedgerSource;
  source_id: string;
  side: number;
  is_reversal: boolean;
  reversed: boolean;
}

/** True for an entry that was reversed and for the reversal line itself (database value when known). */
export const isReversedLine = (e: LedgerEntry): boolean =>
  e.isReversed ?? Boolean(e.reversed || e.reversal);

export function buildLedger(
  approvals: LedgerApproval[],
  payments: LedgerPayment[],
  adjustments: LedgerAdjustment[] = [],
  /** When set, an adjustment only shows the line of this user, and vendor payments are left out. */
  onlyUser?: string,
  vendorPayments: LedgerVendorPayment[] = [],
  revisions: LedgerRevision[] = [],
  reversals: LedgerReversal[] = [],
  /** Stored lines (ledger_lines): when given, Entry No. and Reversed come from the database. */
  lines?: LedgerLine[],
): LedgerEntry[] {
  type Row = { at: string; seq: number; entry: Omit<LedgerEntry, "entryNo"> };
  // The approval line keeps what was first approved: before the first revision of the claim.
  const firstRevision = new Map<string, LedgerRevision>();
  for (const r of [...revisions].sort((a, b) => a.created_at.localeCompare(b.created_at)))
    if (!firstRevision.has(r.claim_id)) firstRevision.set(r.claim_id, r);
  const rows: Row[] = [
    ...approvals.map<Row>((raw) => {
      const first = firstRevision.get(raw.claim_id);
      const a = first ? { ...raw, amount: first.old_total } : raw;
      return {
        at: a.created_at,
        seq: a.posted_number ?? a.claim_number ?? 0,
        entry: {
          date: a.expense_date || a.created_at,
          type: "approved",
          documentNo: a.posted_number ? postedRef(a.posted_number) : claimRef(a.claim_number),
          claimId: a.claim_id,
          description:
            a.claimed !== undefined && Math.round(a.claimed * 100) > Math.round(a.amount * 100)
              ? `${a.title} (part approved, claimed ${a.claimed.toFixed(2)})`
              : a.title,
          category: [...new Set(a.categories ?? [])].sort().join(", "),
          sources: joinSources(a.sources),
          employeeId: a.employee_id,
          employee: a.employee,
          postedBy: a.actor,
          approvedBy: a.auto_approved ? "Auto approve" : a.actor,
          submittedAt: a.submitted_at ?? null,
          approvedAt: a.created_at,
          reference: null,
          debit: a.amount,
          credit: 0,
          source: { type: "approval", id: a.id },
        },
      };
    }),
    ...(onlyUser ? revisions.filter((r) => r.employee_id === onlyUser) : revisions).map<Row>(
      (r) => {
        const change = Math.round((r.new_total - r.old_total) * 100) / 100;
        return {
          at: r.created_at,
          seq: r.posted_number ?? r.claim_number ?? 0,
          entry: {
            date: r.expense_date || r.created_at,
            type: "revision",
            documentNo: r.posted_number ? postedRef(r.posted_number) : claimRef(r.claim_number),
            claimId: r.claim_id,
            description:
              `${r.title}: approved revised from ${r.old_total.toFixed(2)} to ${r.new_total.toFixed(2)}` +
              (r.comment ? ` (${r.comment})` : ""),
            category: [...new Set(r.categories ?? [])].sort().join(", "),
            sources: joinSources(r.sources),
            employeeId: r.employee_id,
            employee: r.employee,
            postedBy: r.actor,
            approvedBy: r.actor,
            submittedAt: r.submitted_at ?? null,
            approvedAt: r.created_at,
            reference: null,
            debit: change > 0 ? change : 0,
            credit: change < 0 ? -change : 0,
            source: { type: "revision", id: r.id },
          },
        };
      },
    ),
    ...payments.map<Row>((p) => ({
      at: p.created_at,
      seq: p.payment_number,
      entry: {
        date: p.paid_on,
        type: "payment",
        documentNo: payRef(p.payment_number),
        claimId: null,
        description: p.note || `Payment to ${p.employee}`,
        category: "",
        sources: "",
        employeeId: p.employee_id,
        employee: p.employee,
        postedBy: p.actor,
        approvedBy: "",
        submittedAt: null,
        approvedAt: null,
        reference: p.reference,
        debit: 0,
        credit: p.amount,
        source: { type: "payment", id: p.id },
      },
    })),
    // An adjustment is two lines: the user who paid is debited, the user who received is credited.
    ...adjustments.flatMap<Row>((j) => {
      const line = (side: "from" | "to"): Row => ({
        at: j.created_at,
        seq: j.adjustment_number * 2 + (side === "to" ? 1 : 0),
        entry: {
          date: j.adjusted_on,
          type: "adjustment",
          documentNo: adjRef(j.adjustment_number),
          claimId: null,
          category: "",
          sources: "",
          description:
            (side === "from" ? `Paid to ${j.to}` : `Received from ${j.from}`) +
            (j.note ? `: ${j.note}` : ""),
          employeeId: side === "from" ? j.from_id : j.to_id,
          employee: side === "from" ? j.from : j.to,
          postedBy: j.actor,
          approvedBy: "",
          submittedAt: null,
          approvedAt: null,
          reference: null,
          debit: side === "from" ? j.amount : 0,
          credit: side === "to" ? j.amount : 0,
          source: { type: "adjustment", id: j.id, side: side === "to" ? 1 : 0 },
        },
      });
      return [line("from"), line("to")].filter((r) => !onlyUser || r.entry.employeeId === onlyUser);
    }),
    // Vendor payments belong to no user, so a single user's ledger never shows them.
    ...(onlyUser ? [] : vendorPayments).map<Row>((v) => ({
      at: v.created_at,
      seq: v.payment_number,
      entry: {
        date: v.paid_on,
        type: "vendor",
        documentNo: vpRef(v.payment_number),
        claimId: null,
        description: `Paid to ${v.payee}` + (v.note ? `: ${v.note}` : ""),
        category: v.category ?? "Uncategorised",
        sources: "",
        categoryId: v.category_id,
        employeeId: "",
        employee: "",
        postedBy: v.actor,
        approvedBy: "",
        submittedAt: null,
        approvedAt: null,
        reference: v.reference,
        debit: v.amount,
        credit: 0,
        source: { type: "vendor", id: v.id },
      },
    })),
  ];
  // Each reversal mirrors every line of its entry: same expense date, document number and type,
  // debit and credit swapped, created and dated by the reversal.
  const bySource = new Map<string, Row[]>();
  for (const r of rows) {
    const s = r.entry.source;
    if (!s) continue;
    const k = `${s.type}:${s.id}`;
    bySource.set(k, [...(bySource.get(k) ?? []), r]);
  }
  for (const v of reversals) {
    for (const orig of bySource.get(`${v.source_type}:${v.source_id}`) ?? []) {
      orig.entry.reversed = true;
      rows.push({
        at: v.created_at,
        seq: orig.seq,
        entry: {
          ...orig.entry,
          description: `Reversal of ${orig.entry.description}: ${v.reason}`,
          postedBy: v.actor,
          approvedBy: v.actor,
          submittedAt: v.created_at,
          approvedAt: v.created_at,
          debit: orig.entry.credit,
          credit: orig.entry.debit,
          reversed: false,
          reversal: true,
        },
      });
    }
  }
  rows.sort((a, b) => a.at.localeCompare(b.at) || a.seq - b.seq);
  if (!lines) return rows.map((r, i) => ({ ...r.entry, entryNo: i + 1 }));
  // Numbers are fixed in the database, so they do not change with any filter. A line the database has
  // not numbered yet (just posted) goes after the highest number until the next refresh.
  const stored = new Map<string, LedgerLine>();
  let max = 0;
  for (const l of lines) {
    stored.set(`${l.source_type}:${l.source_id}:${l.side}:${l.is_reversal ? 1 : 0}`, l);
    if (l.entry_no > max) max = l.entry_no;
  }
  const out = rows.map((r) => {
    const s = r.entry.source;
    const l = s
      ? stored.get(`${s.type}:${s.id}:${s.side ?? 0}:${r.entry.reversal ? 1 : 0}`)
      : undefined;
    return { ...r.entry, entryNo: l?.entry_no ?? 0, ...(l ? { isReversed: l.reversed } : {}) };
  });
  for (const e of out) if (!e.entryNo) e.entryNo = ++max;
  return out.sort((a, b) => a.entryNo - b.entryNo);
}

export interface EmployeeBalance {
  approved: number;
  paid: number;
  outstanding: number;
}

/** Per employee: total of approved claims, payments made, and what is still owed. */
export function employeeBalances(
  /**
   * Claims. Only approved (or paid) claims count, with their net approved amount: after cuts and
   * revisions, nothing once the approval was reversed. Same as the ledger.
   */
  claims: Array<{
    user_id: string;
    status: ClaimStatus;
    total_amount: number | string;
    approved_amount?: number | string | null;
    approval_reversed_at?: string | null;
  }>,
  payments: Array<{ employee_id: string; amount: number | string }>,
  /** An adjustment moves paid money: the payer's paid goes down, the receiver's goes up. */
  adjustments: Array<{ from_id: string; to_id: string; amount: number | string }> = [],
): Map<string, EmployeeBalance> {
  const out = new Map<string, EmployeeBalance>();
  const get = (id: string) => {
    let b = out.get(id);
    if (!b) out.set(id, (b = { approved: 0, paid: 0, outstanding: 0 }));
    return b;
  };
  for (const c of claims) {
    const net = netApproved(c);
    if (net === null) continue;
    get(c.user_id).approved = sumAmounts([{ amount: get(c.user_id).approved }, { amount: net }]);
  }
  for (const p of payments)
    get(p.employee_id).paid = sumAmounts([
      { amount: get(p.employee_id).paid },
      { amount: p.amount },
    ]);
  for (const j of adjustments) {
    get(j.from_id).paid = sumAmounts([{ amount: get(j.from_id).paid }, { amount: -j.amount }]);
    get(j.to_id).paid = sumAmounts([{ amount: get(j.to_id).paid }, { amount: j.amount }]);
  }
  for (const b of out.values())
    b.outstanding = sumAmounts([{ amount: b.approved }, { amount: -b.paid }]);
  return out;
}

function csvCell(v: string | number): string {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** The columns of the CSV export. The ids for the ledger screen's columns match the screen. */
const CSV_COLUMNS = {
  date: { head: "Expense Date", value: (e: LedgerEntry) => e.date.slice(0, 10) },
  documentNo: { head: "Document No.", value: (e: LedgerEntry) => e.documentNo },
  type: { head: "Type", value: (e: LedgerEntry) => LEDGER_TYPE_LABEL[e.type] },
  description: { head: "Description", value: (e: LedgerEntry) => e.description },
  category: { head: "Category", value: (e: LedgerEntry) => e.category },
  sources: { head: "Source", value: (e: LedgerEntry) => e.sources },
  employee: { head: "User", value: (e: LedgerEntry) => e.employee },
  createdBy: { head: "Created By", value: (e: LedgerEntry) => createdBy(e) },
  reference: { head: "Reference", value: (e: LedgerEntry) => e.reference ?? "" },
  amount: { head: "Amount", value: (e: LedgerEntry) => (e.debit - e.credit).toFixed(2) },
  postedBy: { head: "Posted By", value: (e: LedgerEntry) => e.postedBy },
  submittedAt: { head: "Submission Date", value: (e: LedgerEntry) => e.submittedAt ?? "" },
  approvedAt: { head: "Approval Date", value: (e: LedgerEntry) => e.approvedAt ?? "" },
  entryNo: { head: "Entry No.", value: (e: LedgerEntry) => e.entryNo },
  reversed: {
    head: "Reversed",
    value: (e: LedgerEntry) => (isReversedLine(e) ? "Yes" : "No"),
  },
};
export type LedgerCsvColumn = keyof typeof CSV_COLUMNS;
const ALL_CSV_COLUMNS = Object.keys(CSV_COLUMNS) as LedgerCsvColumn[];

/** CSV of the given lines. `columns` picks and orders the columns; without it every column is written. */
export function ledgerToCsv(entries: LedgerEntry[], columns?: LedgerCsvColumn[]): string {
  const cols = (columns ?? ALL_CSV_COLUMNS).map((c) => CSV_COLUMNS[c]);
  const lines = entries.map((e) => cols.map((c) => csvCell(c.value(e))).join(","));
  return [cols.map((c) => c.head).join(","), ...lines].join("\n");
}

/** Distinct, non-blank sources of a claim's lines, sorted and joined (case-insensitive dedupe). */
export function joinSources(sources: Array<string | null | undefined> | undefined): string {
  const seen = new Map<string, string>();
  for (const raw of sources ?? []) {
    const v = (raw ?? "").trim();
    if (v && !seen.has(v.toLowerCase())) seen.set(v.toLowerCase(), v);
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b)).join(", ");
}
