import { describe, expect, it } from "vitest";

import {
  buildLedger,
  employeeBalances,
  ledgerToCsv,
  type LedgerApproval,
  type LedgerPayment,
} from "./ledger";

const appr = (over: Partial<LedgerApproval>): LedgerApproval => ({
  id: "a",
  created_at: "2026-12-01T10:00:00Z",
  actor: "Admin",
  claim_id: "c1",
  claim_number: 1,
  title: "Client visit",
  employee_id: "u1",
  employee: "Abid",
  amount: 1000.1,
  ...over,
});
const pay = (over: Partial<LedgerPayment>): LedgerPayment => ({
  id: "p",
  payment_number: 1,
  created_at: "2026-12-03T10:00:00Z",
  paid_on: "2026-12-03",
  actor: "Admin",
  employee_id: "u1",
  employee: "Abid",
  amount: 600,
  reference: "UTR1",
  note: null,
  ...over,
});

describe("ledger", () => {
  it("debits approvals, credits employee payments and keeps a running balance", () => {
    const l = buildLedger(
      [
        appr({}),
        appr({
          id: "b",
          created_at: "2026-12-02T10:00:00Z",
          claim_id: "c2",
          claim_number: 2,
          amount: 200.2,
        }),
      ],
      [pay({})],
    );
    expect(l.map((e) => [e.documentNo, e.debit, e.credit, e.balance])).toEqual([
      ["RC-0001", 1000.1, 0, 1000.1],
      ["RC-0002", 200.2, 0, 1200.3],
      ["PAY-0001", 0, 600, 600.3],
    ]);
    expect(l[2]).toMatchObject({ type: "payment", claimId: null, reference: "UTR1" });
    expect(l.map((e) => e.approvedBy)).toEqual(["Admin", "Admin", ""]);
  });

  it("writes Auto approve for automatically approved claims", () => {
    const l = buildLedger([appr({ auto_approved: true, actor: "Unknown" })], []);
    expect(l[0]?.approvedBy).toBe("Auto approve");
    expect(ledgerToCsv(l).split("\n")[1]).toContain(",Auto approve,");
  });

  it("uses the payment note as description when there is one", () => {
    const l = buildLedger([], [pay({ note: "December settlement" })]);
    expect(l[0]?.description).toBe("December settlement");
    expect(buildLedger([], [pay({})])[0]?.description).toBe("Payment to Abid");
  });

  it("works out what each employee is still owed", () => {
    const b = employeeBalances(
      [
        { user_id: "u1", total_amount: 1000.1 },
        { user_id: "u1", total_amount: "200.2" },
        { user_id: "u2", total_amount: 50 },
      ],
      [{ employee_id: "u1", amount: 600 }],
    );
    expect(b.get("u1")).toEqual({ approved: 1200.3, paid: 600, outstanding: 600.3 });
    expect(b.get("u2")?.outstanding).toBe(50);
  });

  it("exports payments as negative amounts", () => {
    const csv = ledgerToCsv(buildLedger([appr({})], [pay({})]));
    expect(csv.split("\n")[2]).toContain("-600.00,400.10");
  });

  it("exports csv with quoting", () => {
    const csv = ledgerToCsv(buildLedger([appr({ title: 'Lunch, "team"' })], []));
    expect(csv.split("\n")[1]).toContain('"Lunch, ""team"""');
    expect(csv.split("\n")[0]).toContain("Amount,Balance");
    expect(csv.split("\n")[1]).toContain("1000.10,1000.10");
  });
});

describe("ledger document numbers", () => {
  it("uses the PRC for newly approved claims and the RC for older ones", () => {
    const l = buildLedger(
      [
        appr({ id: "old", claim_number: 4, created_at: "2026-12-01T10:00:00Z" }),
        appr({
          id: "new",
          claim_number: 9,
          posted_number: 2,
          created_at: "2026-12-02T10:00:00Z",
        }),
      ],
      [],
    );
    expect(l.map((e) => e.documentNo)).toEqual(["RC-0004", "PRC-0002"]);
  });
});

describe("ledger dates", () => {
  it("posts on the expense date and keeps submission and approval times", () => {
    const l = buildLedger(
      [
        appr({
          expense_date: "2026-11-28",
          submitted_at: "2026-11-30T09:15:00Z",
          created_at: "2026-12-01T10:00:00Z",
        }),
      ],
      [pay({})],
    );
    expect(l[0]).toMatchObject({
      date: "2026-11-28",
      submittedAt: "2026-11-30T09:15:00Z",
      approvedAt: "2026-12-01T10:00:00Z",
    });
    expect(l[1]).toMatchObject({ date: "2026-12-03", submittedAt: null, approvedAt: null });
    expect(ledgerToCsv(l).split("\n")[0]).toMatch(/Submission Date,Approval Date,Entry No\.$/);
  });
});
