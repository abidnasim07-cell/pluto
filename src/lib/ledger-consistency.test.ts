import { describe, expect, it } from "vitest";

import {
  buildLedger,
  employeeBalances,
  type LedgerAdjustment,
  type LedgerApproval,
  type LedgerPayment,
  type LedgerReversal,
  type LedgerRevision,
} from "./ledger";
import { lineApproved } from "./receipt-lines";
import { approvedTotals, netApproved, sumAmounts, type ClaimStatus } from "./reimbursement";

/**
 * One organisation, two users, with every kind of ledger line: a partly approved claim, a revised
 * claim, a reversed approval, a claim still waiting, a payment, a reversed payment and an
 * adjustment. Every figure a user or admin sees (home, statement, claim lists, payments page,
 * receipts) must agree with the ledger.
 */
type ClaimRow = {
  id: string;
  user_id: string;
  status: ClaimStatus;
  total_amount: number;
  approved_amount: number | null;
  approval_reversed_at: string | null;
};

const claims: ClaimRow[] = [
  // Approved 1000, then revised down to 800.
  {
    id: "c1",
    user_id: "u1",
    status: "approved",
    total_amount: 1000,
    approved_amount: 800,
    approval_reversed_at: null,
  },
  // Approved 300, approval reversed in the ledger (like PRC-0005).
  {
    id: "c2",
    user_id: "u1",
    status: "approved",
    total_amount: 300,
    approved_amount: null,
    approval_reversed_at: "2026-12-08T10:00:00Z",
  },
  // Partly approved: 400 of 500.
  {
    id: "c3",
    user_id: "u1",
    status: "paid",
    total_amount: 500,
    approved_amount: 400,
    approval_reversed_at: null,
  },
  // Still waiting: not in the ledger.
  {
    id: "c4",
    user_id: "u1",
    status: "submitted",
    total_amount: 250,
    approved_amount: null,
    approval_reversed_at: null,
  },
  // Another user.
  {
    id: "c5",
    user_id: "u2",
    status: "approved",
    total_amount: 120.5,
    approved_amount: null,
    approval_reversed_at: null,
  },
];

const approval = (c: ClaimRow, amount: number, n: number): LedgerApproval => ({
  id: `ev-${c.id}`,
  created_at: `2026-12-0${n}T10:00:00Z`,
  actor: "Admin",
  claim_id: c.id,
  claim_number: n,
  posted_number: n,
  title: c.id,
  employee_id: c.user_id,
  employee: c.user_id,
  amount,
});
const approvals = [
  approval(claims[0]!, 800, 1), // the ledger restores the first approval from the revision
  approval(claims[1]!, 300, 2),
  approval(claims[2]!, 400, 3),
  approval(claims[4]!, 120.5, 5),
];
const revisions: LedgerRevision[] = [
  {
    id: "rv1",
    created_at: "2026-12-06T10:00:00Z",
    actor: "Admin",
    claim_id: "c1",
    claim_number: 1,
    posted_number: 1,
    title: "c1",
    employee_id: "u1",
    employee: "u1",
    old_total: 1000,
    new_total: 800,
    comment: null,
  },
];
const payment = (id: string, n: number, employee: string, amount: number): LedgerPayment => ({
  id,
  payment_number: n,
  created_at: `2026-12-07T1${n}:00:00Z`,
  paid_on: "2026-12-07",
  actor: "Admin",
  employee_id: employee,
  employee,
  amount,
  reference: null,
  note: null,
});
const allPayments = [
  payment("p1", 1, "u1", 600),
  payment("p2", 2, "u1", 100),
  payment("p3", 3, "u2", 20),
];
const adjustments: LedgerAdjustment[] = [
  {
    id: "j1",
    adjustment_number: 1,
    created_at: "2026-12-07T15:00:00Z",
    adjusted_on: "2026-12-07",
    actor: "Admin",
    from_id: "u1",
    from: "u1",
    to_id: "u2",
    to: "u2",
    amount: 50,
    note: null,
  },
];
const reversal = (type: LedgerReversal["source_type"], id: string): LedgerReversal => ({
  id: `r-${id}`,
  source_type: type,
  source_id: id,
  reason: "Mistake",
  actor: "Admin",
  created_at: "2026-12-08T10:00:00Z",
});
const reversals = [reversal("approval", "ev-c2"), reversal("payment", "p2")];
// Pages that are not the ledger load payments without reversed ones (useEmployeePayments default).
const livePayments = allPayments.filter((p) => p.id !== "p2");

// The whole ledger, or one user's lines of it (as Reports filtered by user shows them).
function ledgerFor(user?: string) {
  const all = buildLedger(approvals, allPayments, adjustments, undefined, [], revisions, reversals);
  return user ? all.filter((e) => e.employeeId === user) : all;
}
const net = (rows: Array<{ debit: number; credit: number }>) =>
  sumAmounts(rows.map((e) => ({ amount: e.debit - e.credit })));

describe("figures match the ledger", () => {
  it("the reversed approval nets to nil in the ledger and everywhere else", () => {
    const lines = ledgerFor().filter((e) => e.claimId === "c2");
    expect(net(lines)).toBe(0);
    expect(netApproved(claims[1]!)).toBe(0);
    expect(lineApproved(claims[1]!, { amount: 300, approved_amount: null })).toBe(0);
  });

  it("each claim's net approved equals its ledger lines", () => {
    const ledger = ledgerFor();
    for (const c of claims) {
      const lines = ledger.filter((e) => e.claimId === c.id);
      expect(net(lines)).toBe(netApproved(c) ?? 0);
    }
  });

  it("approved totals equal the claim lines of the ledger", () => {
    for (const user of ["u1", "u2"]) {
      const mine = claims.filter((c) => c.user_id === user);
      const claimLines = ledgerFor(user).filter(
        (e) => e.type === "approved" || e.type === "revision",
      );
      expect(approvedTotals(mine).amount).toBe(net(claimLines));
    }
    expect(approvedTotals(claims)).toEqual({ count: 3, amount: 1320.5 });
  });

  it("each user's due (home, phone, payments page) equals their ledger balance", () => {
    const balances = employeeBalances(claims, livePayments, adjustments);
    for (const user of ["u1", "u2"]) {
      const b = balances.get(user)!;
      const ledger = ledgerFor(user);
      expect(b.outstanding).toBe(net(ledger));
      expect(b.approved).toBe(
        net(ledger.filter((e) => e.type === "approved" || e.type === "revision")),
      );
      expect(b.paid).toBe(
        -net(ledger.filter((e) => e.type === "payment" || e.type === "adjustment")),
      );
    }
    // u1: 800 + 0 + 400 approved, 600 paid, 50 moved to u2.
    expect(balances.get("u1")).toEqual({ approved: 1200, paid: 550, outstanding: 650 });
    expect(balances.get("u2")).toEqual({ approved: 120.5, paid: 70, outstanding: 50.5 });
  });

  it("a waiting or rejected claim is not in any approved figure", () => {
    expect(netApproved(claims[3]!)).toBeNull();
    expect(lineApproved(claims[3]!, { amount: 250, approved_amount: null })).toBeNull();
  });
});
