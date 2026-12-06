import { sumAmounts } from "@/lib/reimbursement";

/** One row of a claim's history as read from claim_events, joined to its claim. */
export interface LedgerSourceEvent {
  id: string;
  created_at: string;
  to_status: string;
  actor: string;
  claim_id: string;
  claim_number: number;
  title: string;
  employee: string;
  amount: number;
  payment_reference: string | null;
}

export type LedgerType = "approved" | "paid";

export interface LedgerEntry {
  entryNo: number;
  date: string;
  type: LedgerType;
  claimId: string;
  claimNumber: number;
  description: string;
  employee: string;
  postedBy: string;
  reference: string | null;
  debit: number;
  credit: number;
  /** Running balance of the whole ledger after this entry: debits minus credits, i.e. approved but unpaid. */
  balance: number;
}

/**
 * Builds the claims ledger the way a general ledger works: approving a claim debits the expense,
 * paying it credits the same amount. Entries run oldest first and the balance is cumulative, so the
 * closing balance is what has been approved but not yet paid.
 */
export function buildLedger(events: LedgerSourceEvent[]): LedgerEntry[] {
  const rank = (s: string) => (s === "approved" ? 0 : 1);
  const rows = events
    .filter((e) => e.to_status === "approved" || e.to_status === "paid")
    .sort(
      (a, b) =>
        a.created_at.localeCompare(b.created_at) ||
        a.claim_number - b.claim_number ||
        rank(a.to_status) - rank(b.to_status),
    );
  let balance = 0;
  return rows.map((e, i) => {
    const type = e.to_status as LedgerType;
    const debit = type === "approved" ? e.amount : 0;
    const credit = type === "paid" ? e.amount : 0;
    balance = sumAmounts([{ amount: balance }, { amount: debit }, { amount: -credit }]);
    return {
      entryNo: i + 1,
      date: e.created_at,
      type,
      claimId: e.claim_id,
      claimNumber: e.claim_number,
      description: e.title,
      employee: e.employee,
      postedBy: e.actor,
      reference: type === "paid" ? e.payment_reference : null,
      debit,
      credit,
      balance,
    };
  });
}

function csvCell(v: string | number): string {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function ledgerToCsv(entries: LedgerEntry[]): string {
  const head = [
    "Entry No.",
    "Posting Date",
    "Document No.",
    "Type",
    "Description",
    "Employee",
    "Reference",
    "Debit",
    "Credit",
    "Balance",
    "Posted By",
  ];
  const lines = entries.map((e) =>
    [
      e.entryNo,
      e.date.slice(0, 10),
      `RC-${String(e.claimNumber).padStart(4, "0")}`,
      e.type === "approved" ? "Approved" : "Payment",
      e.description,
      e.employee,
      e.reference ?? "",
      e.debit ? e.debit.toFixed(2) : "",
      e.credit ? e.credit.toFixed(2) : "",
      e.balance.toFixed(2),
      e.postedBy,
    ]
      .map(csvCell)
      .join(","),
  );
  return [head.join(","), ...lines].join("\n");
}
