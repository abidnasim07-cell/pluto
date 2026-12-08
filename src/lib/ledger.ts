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

export type LedgerType = "approved" | "payment";

export interface LedgerEntry {
  entryNo: number;
  /** Posting date: the expense date for a claim, the day the money was sent for a payment. */
  date: string;
  type: LedgerType;
  /** PRC-0001 for a claim approved with a PRC (older ones show their RC), PAY-0001 for a payment. */
  documentNo: string;
  claimId: string | null;
  description: string;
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
  /** Running balance after this entry: debits minus credits, i.e. approved but not yet paid. */
  balance: number;
}

export const payRef = (n: number) => `PAY-${String(n).padStart(4, "0")}`;

/**
 * Amount shown to people is signed: positive for a debit (approved), negative for a credit (payment).
 * Builds the ledger the way a general ledger works: approving a claim debits the expense, paying an
 * employee credits it. Entries run oldest first (by when they were posted) and the balance is
 * cumulative, so the closing balance is what has been approved but not yet paid.
 */
export function buildLedger(approvals: LedgerApproval[], payments: LedgerPayment[]): LedgerEntry[] {
  type Row = { at: string; seq: number; entry: Omit<LedgerEntry, "entryNo" | "balance"> };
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
  ];
  rows.sort((a, b) => a.at.localeCompare(b.at) || a.seq - b.seq);
  let balance = 0;
  return rows.map((r, i) => {
    balance = sumAmounts([
      { amount: balance },
      { amount: r.entry.debit },
      { amount: -r.entry.credit },
    ]);
    return { ...r.entry, entryNo: i + 1, balance };
  });
}

export interface EmployeeBalance {
  approved: number;
  paid: number;
  outstanding: number;
}

/** Per employee: total of approved (and already paid) claims, payments made, and what is still owed. */
export function employeeBalances(
  claims: Array<{ user_id: string; total_amount: number | string }>,
  payments: Array<{ employee_id: string; amount: number | string }>,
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
    "Employee",
    "Approved By",
    "Reference",
    "Amount",
    "Balance",
    "Posted By",
    "Submission Date",
    "Approval Date",
    "Entry No.",
  ];
  const lines = entries.map((e) =>
    [
      e.date.slice(0, 10),
      e.documentNo,
      e.type === "approved" ? "Approved" : "Payment",
      e.description,
      e.employee,
      e.approvedBy,
      e.reference ?? "",
      (e.debit - e.credit).toFixed(2),
      e.balance.toFixed(2),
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
