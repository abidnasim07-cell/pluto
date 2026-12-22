import { describe, expect, it } from "vitest";

import {
  buildLedger,
  employeeBalances,
  createdBy,
  ledgerToCsv,
  type LedgerApproval,
  type LedgerLine,
  type LedgerPayment,
  type LedgerReversal,
  type LedgerRevision,
  type LedgerVendorPayment,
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
  it("debits approvals, credits payments, no running balance", () => {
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
    expect(l.map((e) => [e.documentNo, e.debit, e.credit])).toEqual([
      ["RC-0001", 1000.1, 0],
      ["RC-0002", 200.2, 0],
      ["PAY-0001", 0, 600],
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
        { user_id: "u1", status: "approved", total_amount: 1000.1 },
        { user_id: "u1", status: "approved", total_amount: "200.2" },
        { user_id: "u2", status: "approved", total_amount: 50 },
      ],
      [{ employee_id: "u1", amount: 600 }],
    );
    expect(b.get("u1")).toEqual({ approved: 1200.3, paid: 600, outstanding: 600.3 });
    expect(b.get("u2")?.outstanding).toBe(50);
  });

  it("exports payments as negative amounts", () => {
    const csv = ledgerToCsv(buildLedger([appr({})], [pay({})]));
    expect(csv.split("\n")[2]).toContain("-600.00");
  });

  it("exports csv with quoting", () => {
    const csv = ledgerToCsv(buildLedger([appr({ title: 'Lunch, "team"' })], []));
    expect(csv.split("\n")[1]).toContain('"Lunch, ""team"""');
    expect(csv.split("\n")[0]).not.toContain("Balance");
    expect(csv.split("\n")[1]).toContain("1000.10");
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
    expect(ledgerToCsv(l).split("\n")[0]).toMatch(
      /Submission Date,Approval Date,Entry No\.,Reversed$/,
    );
  });
});

describe("user to user adjustment", () => {
  const adj = {
    id: "j1",
    adjustment_number: 1,
    created_at: "2026-12-04T10:00:00Z",
    adjusted_on: "2026-12-04",
    actor: "Admin",
    from_id: "e1",
    from: "Asha",
    to_id: "e2",
    to: "Ravi",
    amount: 300,
    note: "Team lunch share",
  };

  it("debits the payer and credits the receiver as two lines of one adjustment", () => {
    const l = buildLedger([], [], [adj]);
    expect(l.map((e) => [e.documentNo, e.employee, e.debit, e.credit, e.type])).toEqual([
      ["ADJ-0001", "Asha", 300, 0, "adjustment"],
      ["ADJ-0001", "Ravi", 0, 300, "adjustment"],
    ]);
    expect(l[0]?.description).toBe("Paid to Ravi: Team lunch share");
    expect(l[1]?.description).toBe("Received from Asha: Team lunch share");
    // nets to zero across the organisation
    expect(l.reduce((a, e) => a + e.debit - e.credit, 0)).toBe(0);
  });

  it("shows only one user's line in that user's ledger and exports the type", () => {
    const l = buildLedger([], [], [adj], "e2");
    expect(l.length).toBe(1);
    expect(l[0]).toMatchObject({ employeeId: "e2", credit: 300 });
    expect(ledgerToCsv(l)).toContain("Adjustment");
  });
});

describe("ledger category", () => {
  it("lists the categories of the claim lines and exports them", () => {
    const l = buildLedger([appr({ categories: ["Travel", "Meals", "Travel"] })], [pay({})]);
    expect(l[0]?.category).toBe("Meals, Travel");
    expect(l[1]?.category).toBe("");
    const csv = ledgerToCsv(l).split("\n");
    expect(csv[0]).toContain("Description,Category,Source,User");
    expect(csv[1]).toContain('"Meals, Travel"');
  });
});

describe("vendor payment", () => {
  const vp = (over: Partial<LedgerVendorPayment>): LedgerVendorPayment => ({
    id: "v1",
    payment_number: 1,
    created_at: "2026-12-04T10:00:00Z",
    paid_on: "2026-12-04",
    actor: "Admin",
    payee: "Sharma Stationers",
    amount: 2500,
    category_id: "cat-office",
    category: "Office Supplies",
    reference: "UTR9",
    note: "Printer paper",
    ...over,
  });

  it("is a debit (positive) with its VP number, category and payee, belonging to no user", () => {
    const l = buildLedger([appr({})], [pay({})], [], undefined, [vp({})]);
    const v = l.find((e) => e.type === "vendor")!;
    expect(v).toMatchObject({
      documentNo: "VP-0001",
      debit: 2500,
      credit: 0,
      category: "Office Supplies",
      categoryId: "cat-office",
      employeeId: "",
      employee: "",
      reference: "UTR9",
      description: "Paid to Sharma Stationers: Printer paper",
    });
    // entry numbers follow expense-date order, vendor payment posted last
    expect(l.map((e) => e.entryNo)).toEqual([1, 2, 3]);
    expect(l[2]?.type).toBe("vendor");
  });

  it("is left out of a single user's ledger", () => {
    const l = buildLedger([appr({})], [], [], "u1", [vp({})]);
    expect(l.some((e) => e.type === "vendor")).toBe(false);
  });

  it("exports as Vendor payment with a positive amount and its category", () => {
    const csv = ledgerToCsv(buildLedger([], [], [], undefined, [vp({})])).split("\n");
    expect(csv[1]).toContain(",Vendor payment,");
    expect(csv[1]).toContain(",Office Supplies,");
    expect(csv[1]).toContain(",2500.00,");
    expect(csv[1]).toMatch(/^2026-12-04,VP-0001,/);
    expect(csv[1]).toMatch(/,1,No$/);
  });

  it("shows Uncategorised when no category was picked", () => {
    const l = buildLedger([], [], [], undefined, [vp({ category_id: null, category: null })]);
    expect(l[0]?.category).toBe("Uncategorised");
  });
});

describe("partial approval", () => {
  it("posts the approved amount and says what was claimed", () => {
    const l = buildLedger([appr({ amount: 750, claimed: 1000 })], []);
    expect(l[0]!.debit).toBe(750);
    expect(l[0]!.description).toBe("Client visit (part approved, claimed 1000.00)");
  });

  it("keeps the plain title when approved in full", () => {
    const l = buildLedger([appr({ amount: 1000, claimed: 1000 })], []);
    expect(l[0]!.description).toBe("Client visit");
  });

  it("balances count the approved amount, falling back to the claimed total", () => {
    const b = employeeBalances(
      [
        { user_id: "u1", status: "approved", total_amount: 1000, approved_amount: 600 },
        { user_id: "u1", status: "approved", total_amount: 200, approved_amount: null },
      ],
      [{ employee_id: "u1", amount: 500 }],
    ).get("u1")!;
    expect(b.approved).toBe(800);
    expect(b.outstanding).toBe(300);
  });
});

describe("claim revision", () => {
  const rev = (over: Partial<LedgerRevision>): LedgerRevision => ({
    id: "r1",
    created_at: "2026-12-05T10:00:00Z",
    actor: "Boss",
    claim_id: "c1",
    claim_number: 1,
    posted_number: 3,
    title: "Client visit",
    employee_id: "u1",
    employee: "Abid",
    old_total: 1000,
    new_total: 700,
    comment: null,
    expense_date: "2026-11-28",
    submitted_at: "2026-11-29T09:00:00Z",
    ...over,
  });
  const approval = appr({
    amount: 900, // what is approved now, after both revisions
    claimed: 1000,
    posted_number: 3,
    expense_date: "2026-11-28",
    submitted_at: "2026-11-29T09:00:00Z",
  });
  const revisions = [
    rev({}),
    rev({
      id: "r2",
      created_at: "2026-12-06T10:00:00Z",
      old_total: 700,
      new_total: 900,
      comment: "Bill found",
    }),
  ];

  it("keeps the original approval and posts each revision under the same document number", () => {
    const l = buildLedger([approval], [], [], undefined, [], revisions);
    expect(l.map((e) => [e.type, e.documentNo, e.debit, e.credit])).toEqual([
      ["approved", "PRC-0003", 1000, 0],
      ["revision", "PRC-0003", 0, 300],
      ["revision", "PRC-0003", 200, 0],
    ]);
    // net of the claim's lines is what is approved now
    expect(l.reduce((a, e) => a + e.debit - e.credit, 0)).toBe(900);
  });

  it("posts on the expense date with the submission date, approved on the revision date", () => {
    const r = buildLedger([approval], [], [], undefined, [], revisions)[1]!;
    expect(r.date).toBe("2026-11-28");
    expect(r.submittedAt).toBe("2026-11-29T09:00:00Z");
    expect(r.approvedAt).toBe("2026-12-05T10:00:00Z");
    expect(r.approvedBy).toBe("Boss");
    expect(r.claimId).toBe("c1");
    expect(r.description).toBe("Client visit: approved revised from 1000.00 to 700.00");
  });

  it("shows only that user's revisions in a user's ledger", () => {
    const l = buildLedger([], [], [], "u2", [], revisions);
    expect(l).toEqual([]);
  });

  it("a claim with no revisions keeps its approved amount", () => {
    const l = buildLedger([approval], [], [], undefined, [], []);
    expect(l[0]!.debit).toBe(900);
  });
});

describe("reversal", () => {
  const rv = (over: Partial<LedgerReversal>): LedgerReversal => ({
    id: "x1",
    source_type: "payment",
    source_id: "p",
    reason: "Bounced",
    actor: "Boss",
    created_at: "2026-12-08T10:00:00Z",
    ...over,
  });

  it("posts the exact opposite with the same expense date and document number", () => {
    const l = buildLedger([appr({})], [pay({})], [], undefined, [], [], [rv({})]);
    const orig = l.find((e) => e.type === "payment" && !e.reversal)!;
    const rev = l.find((e) => e.reversal)!;
    expect(orig.reversed).toBe(true);
    expect(rev.type).toBe("payment");
    expect(rev.documentNo).toBe(orig.documentNo);
    expect(rev.date).toBe(orig.date);
    expect([rev.debit, rev.credit]).toEqual([orig.credit, orig.debit]);
    expect(createdBy(rev)).toBe("Boss");
    expect(rev.submittedAt).toBe("2026-12-08T10:00:00Z");
    expect(rev.approvedAt).toBe("2026-12-08T10:00:00Z");
    expect(rev.description).toBe("Reversal of Payment to Abid: Bounced");
    // the payment and its reversal cancel out
    expect(l.reduce((a, e) => a + e.debit - e.credit, 0)).toBeCloseTo(1000.1);
  });

  it("reverses both lines of an adjustment", () => {
    const l = buildLedger(
      [],
      [],
      [
        {
          id: "j",
          adjustment_number: 1,
          created_at: "2026-12-02T10:00:00Z",
          adjusted_on: "2026-12-02",
          actor: "Admin",
          from_id: "u1",
          from: "Abid",
          to_id: "u2",
          to: "Ravi",
          amount: 300,
          note: null,
        },
      ],
      undefined,
      [],
      [],
      [rv({ source_type: "adjustment", source_id: "j" })],
    );
    expect(l.filter((e) => e.reversal)).toHaveLength(2);
    expect(l.filter((e) => e.reversed)).toHaveLength(2);
    expect(l.filter((e) => e.employeeId === "u1").reduce((a, e) => a + e.debit - e.credit, 0)).toBe(
      0,
    );
  });

  it("reverses an approval line under the same PRC and keeps a reversal unreversable", () => {
    const l = buildLedger(
      [appr({ id: "ev", posted_number: 4, expense_date: "2026-11-30" })],
      [],
      [],
      undefined,
      [],
      [],
      [rv({ source_type: "approval", source_id: "ev", reason: "Posted twice" })],
    );
    expect(l.map((e) => [e.documentNo, e.date, e.debit, e.credit, !!e.reversal])).toEqual([
      ["PRC-0004", "2026-11-30", 1000.1, 0, false],
      ["PRC-0004", "2026-11-30", 0, 1000.1, true],
    ]);
    expect(l[1]!.reversed).toBe(false);
  });

  it("created by is the approver for claims and the poster otherwise", () => {
    const l = buildLedger([appr({ actor: "Asha" })], [pay({ actor: "Admin" })]);
    expect(l.map(createdBy)).toEqual(["Asha", "Admin"]);
  });

  it("the CSV says Created By", () => {
    expect(ledgerToCsv([]).split("\n")[0]).toContain("Created By");
  });
});

describe("expense line sources", () => {
  it("joins distinct, non-blank sources of a claim's lines", () => {
    const l = buildLedger([appr({ sources: ["Shop B", "", "shop b", " Shop A ", ""] })], []);
    expect(l[0]!.sources).toBe("Shop A, Shop B");
  });
  it("leaves the source blank on payment lines and adds a Source column to the export", () => {
    const l = buildLedger([appr({ sources: ["Shop A"] })], [pay({})]);
    expect(l.find((e) => e.type === "payment")!.sources).toBe("");
    const csv = ledgerToCsv(l).split("\n");
    expect(csv[0]).toContain(",Category,Source,User,");
    expect(csv.some((row) => row.includes(",Shop A,"))).toBe(true);
  });
});

describe("export of chosen columns", () => {
  const l = buildLedger([appr({ sources: ["Shop A"] })], [pay({})]);
  it("writes only the given columns, in the given order", () => {
    const csv = ledgerToCsv(l, ["amount", "documentNo", "date"]).split("\n");
    expect(csv[0]).toBe("Amount,Document No.,Expense Date");
    expect(csv).toHaveLength(3);
    expect(csv.every((row) => row.split(",").length === 3)).toBe(true);
  });
  it("writes the lines it is given and nothing else", () => {
    const only = l.filter((e) => e.type === "payment");
    expect(ledgerToCsv(only, ["documentNo"]).split("\n")).toEqual([
      "Document No.",
      only[0]!.documentNo,
    ]);
  });
  it("still writes every column when none are chosen", () => {
    expect(ledgerToCsv(l).split("\n")[0]).toMatch(
      /^Expense Date,.*,Posted By,.*Entry No\.,Reversed$/,
    );
  });
});

describe("Reversed column in the export", () => {
  it("says Yes for a reversed line and its reversal line, No otherwise", () => {
    const l = buildLedger([appr({})], [pay({})]);
    const rows = ledgerToCsv(l, ["documentNo", "reversed"]).split("\n");
    expect(rows[0]).toBe("Document No.,Reversed");
    expect(rows.slice(1).every((r) => r.endsWith(",No"))).toBe(true);
    expect(
      ledgerToCsv(
        [
          { ...l[0]!, reversed: true },
          { ...l[0]!, reversal: true },
        ],
        ["reversed"],
      ),
    ).toBe("Reversed\nYes\nYes");
  });
});

describe("buildLedger with stored lines", () => {
  const ap = (id: string, claim: string, n: number, at: string): LedgerApproval =>
    ({
      id,
      claim_id: claim,
      created_at: at,
      expense_date: at,
      claim_number: n,
      posted_number: null,
      title: `T${n}`,
      amount: 10,
      employee_id: id === "a1" ? "u1" : "u2",
      employee: id === "a1" ? "One" : "Two",
    }) as unknown as LedgerApproval;
  const lines = [
    {
      entry_no: 7,
      source_type: "approval",
      source_id: "a1",
      side: 0,
      is_reversal: false,
      reversed: true,
    },
    {
      entry_no: 9,
      source_type: "approval",
      source_id: "a2",
      side: 0,
      is_reversal: false,
      reversed: false,
    },
    {
      entry_no: 12,
      source_type: "approval",
      source_id: "a1",
      side: 0,
      is_reversal: true,
      reversed: true,
    },
  ] as LedgerLine[];
  const approvals = [
    ap("a1", "c1", 1, "2026-01-01T00:00:00Z"),
    ap("a2", "c2", 2, "2026-01-02T00:00:00Z"),
  ];

  it("takes Entry No. and Reversed from the stored lines, whatever the user filter", () => {
    const all = buildLedger(approvals, [], [], undefined, [], [], [], lines);
    const one = buildLedger([approvals[1]!], [], [], "u2", [], [], [], lines);
    expect(all.map((e) => [e.entryNo, e.isReversed])).toEqual([
      [7, true],
      [9, false],
    ]);
    expect(one.map((e) => e.entryNo)).toEqual([9]);
  });

  it("numbers a line the database has not numbered yet after the highest number", () => {
    const e = buildLedger(
      [ap("a3", "c3", 3, "2026-01-03T00:00:00Z")],
      [],
      [],
      undefined,
      [],
      [],
      [],
      lines,
    );
    expect(e[0]!.entryNo).toBe(13);
    expect(e[0]!.isReversed).toBeUndefined();
  });
});
