import { claimRef, postedRef, sumAmounts } from "@/lib/reimbursement";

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
  amount: number;
  /** True when the system approved the claim because it was within the organisation limit. */
  auto_approved?: boolean;
  /** Expense date of the claim (latest of its items): this is the posting date. */
  expense_date?: string | null;
  /** When the claim was submitted. */
  submitted_at?: string | null;
  /** Categories of the claim's expense lines. */
  categories?: string[];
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

export type LedgerType = "approved" | "payment" | "adjustment";

export const LEDGER_TYPE_LABEL: Record<LedgerType, string> = {
  approved: "Approved",
  payment: "Payment",
  adjustment: "Adjustment",
};

export interface LedgerEntry {
  entryNo: number;
  /** Posting date: the expense date for a claim, the day the money was sent for a payment. */
  date: string;
  type: LedgerType;
  /** PRC-0001 for a claim approved with a PRC (older ones show their RC), PAY-0001 for a payment. */
  documentNo: string;
  claimId: string | null;
  description: string;
  /** Categories of the claim's expense lines, joined with ", ". Empty for payments and adjustments. */
  category: string;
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
}

export const payRef = (n: number) => `PAY-${String(n).padStart(4, "0")}`;
export const adjRef = (n: number) => `ADJ-${String(n).padStart(4, "0")}`;

/**
 * Amount shown to people is signed: positive for a debit (approved), negative for a credit (payment).
 * Raw ledger: approving a claim is a debit, a payment to a user is a credit. Entries run oldest first
 * (by when they were posted). There is no running balance: due and advance are worked out in Reports.
 */
export function buildLedger(
  approvals: LedgerApproval[],
  payments: LedgerPayment[],
  adjustments: LedgerAdjustment[] = [],
  /** When set, an adjustment only shows the line of this user. */
  onlyUser?: string,
): LedgerEntry[] {
  type Row = { at: string; seq: number; entry: Omit<LedgerEntry, "entryNo"> };
  const rows: Row[] = [
    ...approvals.map<Row>((a) => ({
      at: a.created_at,
      seq: a.posted_number ?? a.claim_number ?? 0,
      entry: {
        date: a.expense_date || a.created_at,
        type: "approved",
        documentNo: a.posted_number ? postedRef(a.posted_number) : claimRef(a.claim_number),
        claimId: a.claim_id,
        description: a.title,
        category: [...new Set(a.categories ?? [])].sort().join(", "),
        employeeId: a.employee_id,
        employee: a.employee,
        postedBy: a.actor,
        approvedBy: a.auto_approved ? "Auto approve" : a.actor,
        submittedAt: a.submitted_at ?? null,
        approvedAt: a.created_at,
        reference: null,
        debit: a.amount,
        credit: 0,
      },
    })),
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
        employeeId: p.employee_id,
        employee: p.employee,
        postedBy: p.actor,
        approvedBy: "",
        submittedAt: null,
        approvedAt: null,
        reference: p.reference,
        debit: 0,
        credit: p.amount,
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
        },
      });
      return [line("from"), line("to")].filter((r) => !onlyUser || r.entry.employeeId === onlyUser);
    }),
  ];
  rows.sort((a, b) => a.at.localeCompare(b.at) || a.seq - b.seq);
  return rows.map((r, i) => ({ ...r.entry, entryNo: i + 1 }));
}

export interface EmployeeBalance {
  approved: number;
  paid: number;
  outstanding: number;
}

/** Per employee: total of approved claims, payments made, and what is still owed. */
export function employeeBalances(
  claims: Array<{ user_id: string; total_amount: number | string }>,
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
  for (const c of claims)
    get(c.user_id).approved = sumAmounts([
      { amount: get(c.user_id).approved },
      { amount: c.total_amount },
    ]);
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

export function ledgerToCsv(entries: LedgerEntry[]): string {
  const head = [
    "Posting Date",
    "Document No.",
    "Type",
    "Description",
    "Category",
    "User",
    "Approved By",
    "Reference",
    "Amount",
    "Posted By",
    "Submission Date",
    "Approval Date",
    "Entry No.",
  ];
  const lines = entries.map((e) =>
    [
      e.date.slice(0, 10),
      e.documentNo,
      LEDGER_TYPE_LABEL[e.type],
      e.description,
      e.category,
      e.employee,
      e.approvedBy,
      e.reference ?? "",
      (e.debit - e.credit).toFixed(2),
      e.postedBy,
      e.submittedAt ?? "",
      e.approvedAt ?? "",
      e.entryNo,
    ]
      .map(csvCell)
      .join(","),
  );
  return [head.join(","), ...lines].join("\n");
}
