import { describe, expect, it } from "vitest";

import { buildLedger, ledgerToCsv, type LedgerSourceEvent } from "./ledger";

const ev = (over: Partial<LedgerSourceEvent>): LedgerSourceEvent => ({
  id: "e",
  created_at: "2026-12-01T10:00:00Z",
  to_status: "approved",
  actor: "Admin",
  claim_id: "c1",
  claim_number: 1,
  title: "Client visit",
  employee: "Abid",
  amount: 1000.1,
  payment_reference: null,
  ...over,
});

describe("claims ledger", () => {
  it("debits on approval, credits on payment and keeps a running balance", () => {
    const l = buildLedger([
      ev({
        id: "3",
        created_at: "2026-12-03T10:00:00Z",
        to_status: "paid",
        payment_reference: "UTR1",
      }),
      ev({ id: "1" }),
      ev({
        id: "2",
        created_at: "2026-12-02T10:00:00Z",
        claim_id: "c2",
        claim_number: 2,
        amount: 200.2,
      }),
      ev({ id: "x", to_status: "submitted" }),
    ]);
    expect(l.map((e) => [e.entryNo, e.claimNumber, e.debit, e.credit, e.balance])).toEqual([
      [1, 1, 1000.1, 0, 1000.1],
      [2, 2, 200.2, 0, 1200.3],
      [3, 1, 0, 1000.1, 200.2],
    ]);
    expect(l[2]?.reference).toBe("UTR1");
  });

  it("orders an approval before its payment when they share a timestamp", () => {
    const l = buildLedger([ev({ id: "p", to_status: "paid" }), ev({ id: "a" })]);
    expect(l.map((e) => e.type)).toEqual(["approved", "paid"]);
    expect(l[1]?.balance).toBe(0);
  });

  it("exports csv with quoting", () => {
    const csv = ledgerToCsv(buildLedger([ev({ title: 'Lunch, "team"' })]));
    expect(csv.split("\n")[1]).toContain('"Lunch, ""team"""');
    expect(csv.split("\n")[0]).toContain("Debit,Credit,Balance");
  });
});
