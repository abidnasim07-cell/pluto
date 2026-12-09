import { describe, expect, it } from "vitest";

import {
  buildLedger,
  type LedgerAdjustment,
  type LedgerApproval,
  type LedgerPayment,
  type LedgerRevision,
  type LedgerVendorPayment,
} from "@/lib/ledger";
import { buildReport, cutOf, monthLabel, rangeStart, spendOf, type ReportItem } from "@/lib/report";

const base = {
  categoryId: "food",
  category: "Food",
  employeeId: "e1",
  employee: "Asha",
  autoApproved: false,
  submittedAt: "2026-11-01T10:00:00Z",
  reviewedAt: "2026-11-01T14:00:00Z",
};
const item = (o: Partial<ReportItem>): ReportItem => ({
  amount: 100,
  date: "2026-11-05",
  status: "approved",
  claimId: "c1",
  ...base,
  ...o,
});

const NOW = new Date("2026-12-06T10:00:00");

/** The ledger a set of report lines would produce: one approval per approved claim. */
function ledgerOf(
  items: ReportItem[],
  payments: LedgerPayment[] = [],
  adjustments: LedgerAdjustment[] = [],
  vendors: LedgerVendorPayment[] = [],
) {
  const byClaim = new Map<string, ReportItem[]>();
  for (const i of items.filter((x) => x.status === "approved"))
    byClaim.set(i.claimId, [...(byClaim.get(i.claimId) ?? []), i]);
  const approvals = [...byClaim.entries()].map<LedgerApproval>(([claimId, rows], n) => ({
    id: claimId,
    created_at: rows[0]!.reviewedAt ?? "2026-11-01T10:00:00Z",
    actor: "Admin",
    claim_id: claimId,
    claim_number: n + 1,
    title: claimId,
    employee_id: rows[0]!.employeeId,
    employee: rows[0]!.employee,
    // the ledger posts what was approved (less than claimed when lines were cut)
    amount: rows.reduce((a, r) => a + (r.approvedAmount ?? r.amount), 0),
    claimed: rows.reduce((a, r) => a + r.amount, 0),
    expense_date: rows[0]!.date,
    categories: rows.map((r) => r.category),
  }));
  return buildLedger(approvals, payments, adjustments, undefined, vendors);
}
const pay = (n: number, id: string, name: string, amount: number, on: string): LedgerPayment => ({
  id: `p${n}`,
  payment_number: n,
  created_at: `${on}T10:00:00Z`,
  paid_on: on,
  actor: "Admin",
  employee_id: id,
  employee: name,
  amount,
  reference: null,
  note: null,
});

describe("report", () => {
  const data = [
    item({ amount: 100, claimId: "c1" }),
    item({
      amount: 250.5,
      claimId: "c2",
      status: "approved",
      categoryId: "travel",
      category: "Travel",
      employeeId: "e2",
      employee: "Ravi",
      date: "2026-10-20",
    }),
    item({ amount: 80, claimId: "c3", status: "submitted", reviewedAt: null }),
    item({ amount: 60, claimId: "c4", status: "rejected" }),
    item({ amount: 999, claimId: "c5", status: "draft" }),
    item({ amount: 40, claimId: "c6", autoApproved: true, reviewedAt: "2026-11-01T10:00:00Z" }),
  ];

  it("computes headline numbers without drafts", () => {
    const r = buildReport(data, { basis: "approved", range: "all" }, ledgerOf(data), NOW);
    expect(r.claimed).toBe(530.5);
    expect(r.approved).toBe(390.5);
    expect(r.paid).toBe(0);
    expect(r.due).toBe(390.5);
    expect(r.waiting).toBe(80);
    expect(r.rejected).toBe(60);
    expect(r.claimCount).toBe(5);
  });

  it("shares auto approval and review time", () => {
    const r = buildReport(data, { basis: "approved", range: "all" }, ledgerOf(data), NOW);
    expect(r.autoApprovedShare).toBeCloseTo(1 / 3);
    expect(r.avgReviewHours).toBeCloseTo(4);
  });

  it("charts only approved spend by default and months are sorted", () => {
    const r = buildReport(data, { basis: "approved", range: "all" }, ledgerOf(data), NOW);
    expect(r.byMonth.map((m) => m.key)).toEqual(["2026-10", "2026-11"]);
    expect(r.byCategory[0]).toMatchObject({ label: "Travel", amount: 250.5 });
    expect(r.byEmployee.map((e) => e.label)).toEqual(["Ravi", "Asha"]);
  });

  it("cross-filters: picking a category narrows numbers but keeps sibling bars", () => {
    const r = buildReport(
      data,
      { basis: "approved", range: "all", category: "travel" },
      ledgerOf(data),
      NOW,
    );
    expect(r.claimed).toBe(250.5);
    expect(r.byCategory.map((c) => c.label).sort()).toEqual(["Food", "Travel"]);
    expect(r.byEmployee.map((e) => e.label)).toEqual(["Ravi"]);
  });

  it("filters by date range", () => {
    const recent = [...data, item({ amount: 10, claimId: "c7", date: "2026-11-20" })];
    const r = buildReport(recent, { basis: "approved", range: "30d" }, ledgerOf(data), NOW);
    expect(r.byMonth.map((m) => m.key)).toEqual(["2026-11"]);
    expect(r.claimed).toBe(10);
    expect(rangeStart("fy", NOW)).toBe("2026-04-01");
    expect(rangeStart("fy", new Date("2027-02-01T00:00:00"))).toBe("2026-04-01");
    expect(rangeStart("all", NOW)).toBeNull();
    expect(monthLabel("2026-04")).toBe("Apr 26");
  });

  it("works out paid, due and advance per user from the ledger lines", () => {
    const led = ledgerOf(data, [
      pay(1, "e1", "Asha", 100, "2026-11-10"),
      pay(2, "e2", "Ravi", 500, "2026-11-11"),
      pay(3, "e3", "Meera", 70, "2026-11-12"),
    ]);
    const r = buildReport(data, { basis: "approved", range: "all" }, led, NOW);
    expect(r.approved).toBe(390.5);
    expect(r.paid).toBe(670);
    expect(r.due).toBe(-279.5);
    const by = Object.fromEntries(r.users.map((u) => [u.id, u]));
    expect(by["e1"]).toMatchObject({ claimed: 280, approved: 140, paid: 100, due: 40 });
    expect(by["e2"]).toMatchObject({ claimed: 250.5, approved: 250.5, paid: 500, due: -249.5 });
    expect(by["e3"]).toMatchObject({ claimed: 0, approved: 0, paid: 70, due: -70 });
    expect(r.users[0]?.id).toBe("e1");
  });

  it("an adjustment moves paid from the payer to the receiver and leaves the company total alone", () => {
    const payments = [pay(1, "e1", "Asha", 400, "2026-11-10")];
    const before = buildReport(
      data,
      { basis: "approved", range: "all" },
      ledgerOf(data, payments),
      NOW,
    );
    const adj: LedgerAdjustment = {
      id: "a1",
      adjustment_number: 1,
      created_at: "2026-11-15T10:00:00Z",
      adjusted_on: "2026-11-15",
      actor: "Admin",
      from_id: "e1",
      from: "Asha",
      to_id: "e2",
      to: "Ravi",
      amount: 150,
      note: null,
    };
    const after = buildReport(
      data,
      { basis: "approved", range: "all" },
      ledgerOf(data, payments, [adj]),
      NOW,
    );
    expect(after.paid).toBe(before.paid);
    expect(after.due).toBe(before.due);
    const by = Object.fromEntries(after.users.map((u) => [u.id, u]));
    expect(by["e1"]).toMatchObject({ paid: 250, due: -110 });
    expect(by["e2"]).toMatchObject({ paid: 150, due: 100.5 });
    // picking a user shows that user's paid
    const one = buildReport(
      data,
      { basis: "approved", range: "all", employee: "e2" },
      ledgerOf(data, payments, [adj]),
      NOW,
    );
    expect(one.paid).toBe(150);
  });

  it("hides due when a category is picked", () => {
    const led = ledgerOf(data, [pay(1, "e1", "Asha", 100, "2026-11-10")]);
    const cat = buildReport(data, { basis: "approved", range: "all", category: "food" }, led, NOW);
    expect(cat.due).toBeNull();
  });
  it("tile details add up to the tiles and follow the filters", () => {
    const led = ledgerOf(data, [
      pay(1, "e1", "Asha", 100, "2026-11-10"),
      pay(2, "e2", "Ravi", 500, "2026-11-11"),
    ]);
    const total = (xs: number[]) => Math.round(xs.reduce((a, b) => a + b, 0) * 100) / 100;
    const r = buildReport(data, { basis: "approved", range: "all" }, led, NOW);
    expect(total(r.detail.claimed.map((i) => i.amount))).toBe(r.claimed);
    expect(total(r.detail.approvedEntries!.map((e) => e.debit))).toBe(r.approved);
    expect(total(r.detail.paid.map((e) => e.credit - e.debit))).toBe(r.paid);
    expect(total(r.detail.due!.map((u) => u.due))).toBe(r.due);
    // newest first
    const dates = r.detail.claimed.map((i) => i.date);
    expect([...dates].sort().reverse()).toEqual(dates);

    // one user: every list narrows to that user
    const one = buildReport(data, { basis: "approved", range: "all", employee: "e2" }, led, NOW);
    expect(one.detail.paid.every((e) => e.employeeId === "e2")).toBe(true);
    expect(one.detail.due!.map((u) => u.id)).toEqual(["e2"]);
    expect(total(one.detail.due!.map((u) => u.due))).toBe(one.due);

    // a category: approved comes from expense lines and the due list is hidden
    const cat = buildReport(data, { basis: "approved", range: "all", category: "food" }, led, NOW);
    expect(cat.detail.approvedEntries).toBeNull();
    expect(total(cat.detail.approvedItems.map((i) => i.amount))).toBe(cat.approved);
    expect(cat.detail.due).toBeNull();
  });

  it("the due list skips users who are square and includes both lines of an adjustment", () => {
    const adj: LedgerAdjustment = {
      id: "a1",
      adjustment_number: 1,
      created_at: "2026-11-15T10:00:00Z",
      adjusted_on: "2026-11-15",
      actor: "Admin",
      from_id: "e1",
      from: "Asha",
      to_id: "e2",
      to: "Ravi",
      amount: 40,
      note: null,
    };
    // Asha: approved 140, paid 180 - 40 = 140 -> square. Ravi: approved 250.5, paid 40 -> due 210.5.
    const led = ledgerOf(data, [pay(1, "e1", "Asha", 180, "2026-11-10")], [adj]);
    const r = buildReport(data, { basis: "approved", range: "all" }, led, NOW);
    expect(r.detail.due!.map((u) => [u.id, u.due])).toEqual([["e2", 210.5]]);
    expect(r.detail.paid.filter((e) => e.type === "adjustment")).toHaveLength(2);
  });
  describe("vendor payments (direct spend)", () => {
    const vp = (
      n: number,
      amount: number,
      cat: string | null,
      on: string,
    ): LedgerVendorPayment => ({
      id: `v${n}`,
      payment_number: n,
      created_at: `${on}T10:00:00Z`,
      paid_on: on,
      actor: "Admin",
      payee: `Vendor ${n}`,
      amount,
      category_id: cat,
      category: cat === "food" ? "Food" : cat === "travel" ? "Travel" : null,
      reference: null,
      note: null,
    });
    const payments = [pay(1, "e1", "Asha", 100, "2026-11-10")];
    const vendors = [
      vp(1, 1000, "food", "2026-11-20"),
      vp(2, 300, "travel", "2026-10-05"),
      vp(3, 50, null, "2026-11-21"),
    ];

    it("leaves every user number and headline untouched", () => {
      const without = buildReport(
        data,
        { basis: "approved", range: "all" },
        ledgerOf(data, payments),
        NOW,
      );
      const withVp = buildReport(
        data,
        { basis: "approved", range: "all" },
        ledgerOf(data, payments, [], vendors),
        NOW,
      );
      for (const k of ["claimed", "approved", "paid", "due", "waiting", "claimCount"] as const)
        expect(withVp[k]).toEqual(without[k]);
      expect(withVp.users).toEqual(without.users);
      expect(withVp.detail.paid).toHaveLength(without.detail.paid.length);
      expect(withVp.detail.due).toEqual(without.detail.due);
      expect(without.directSpend).toEqual({ total: 0, entries: [], byCategory: [] });
    });

    it("totals direct spend by category, newest first", () => {
      const r = buildReport(
        data,
        { basis: "approved", range: "all" },
        ledgerOf(data, payments, [], vendors),
        NOW,
      );
      expect(r.directSpend.total).toBe(1350);
      expect(r.directSpend.byCategory).toEqual([
        { key: "food", label: "Food", amount: 1000 },
        { key: "travel", label: "Travel", amount: 300 },
        { key: "none", label: "Uncategorised", amount: 50 },
      ]);
      expect(r.directSpend.entries.map((e) => e.documentNo)).toEqual([
        "VP-0003",
        "VP-0001",
        "VP-0002",
      ]);
    });

    it("follows the period, category and month filters but not the user filter", () => {
      const led = ledgerOf(data, payments, [], vendors);
      const f = { basis: "approved" as const, range: "all" as const };
      expect(buildReport(data, { ...f, range: "30d" }, led, NOW).directSpend.total).toBe(1050);
      expect(buildReport(data, { ...f, category: "travel" }, led, NOW).directSpend.total).toBe(300);
      expect(buildReport(data, { ...f, category: "none" }, led, NOW).directSpend.total).toBe(50);
      expect(buildReport(data, { ...f, month: "2026-11" }, led, NOW).directSpend.total).toBe(1050);
      expect(buildReport(data, { ...f, employee: "e1" }, led, NOW).directSpend.total).toBe(1350);
      // Total spend: approved plus direct spend; a user filter leaves direct spend out.
      const all = buildReport(data, f, led, NOW);
      expect(all.totalSpend).toBe(Math.round((all.approved + 1350) * 100) / 100);
      const one = buildReport(data, { ...f, employee: "e1" }, led, NOW);
      expect(one.totalSpend).toBe(one.approved);
    });
  });
});

describe("partial approval in reports", () => {
  const data = [
    // c1: 500 claimed, 300 approved (one line cut from 400 to 200)
    item({ claimId: "c1", amount: 400, approvedAmount: 200, cutReason: "Hotel cap" }),
    item({ claimId: "c1", amount: 100, approvedAmount: 100 }),
    // c2: approved in full
    item({ claimId: "c2", amount: 250, approvedAmount: 250, category: "Travel", categoryId: "t" }),
    // c3: line cut to 0
    item({
      claimId: "c3",
      amount: 80,
      approvedAmount: 0,
      cutReason: "Personal",
      employeeId: "e2",
      employee: "Ravi",
    }),
    item({ claimId: "c3", amount: 20, approvedAmount: 20, employeeId: "e2", employee: "Ravi" }),
    // waiting: no approved amount yet, counts as claimed only
    item({ claimId: "c4", amount: 70, status: "submitted" }),
  ];
  const f = { basis: "approved" as const, range: "all" as const };

  it("spendOf and cutOf follow the approved amount", () => {
    expect(spendOf(data[0]!)).toBe(200);
    expect(cutOf(data[0]!)).toBe(200);
    expect(cutOf(data[1]!)).toBe(0);
    expect(spendOf(data[5]!)).toBe(70);
    expect(cutOf(data[5]!)).toBe(0);
    // older lines with no approved amount count in full
    expect(spendOf(item({ amount: 90 }))).toBe(90);
  });

  it("claimed keeps the claimed amount, approved and due use the approved amount", () => {
    const r = buildReport(data, f, ledgerOf(data), NOW);
    expect(r.claimed).toBe(920);
    expect(r.approved).toBe(570);
    expect(r.notApproved).toBe(280);
    expect(r.due).toBe(570);
    expect(r.waiting).toBe(70);
    const asha = r.users.find((u) => u.id === "e1")!;
    expect(asha.claimed).toBe(820); // all of her lines, waiting included
    expect(asha.approved).toBe(550);
    const ravi = r.users.find((u) => u.id === "e2")!;
    expect(ravi.claimed).toBe(100);
    expect(ravi.approved).toBe(20);
    expect(ravi.due).toBe(20);
  });

  it("lists the cut lines with their reasons", () => {
    const r = buildReport(data, f, ledgerOf(data), NOW);
    expect(r.detail.cut.map((i) => i.cutReason).sort()).toEqual(["Hotel cap", "Personal"]);
  });

  it("charts approved spend, not claimed, when split by category", () => {
    const r = buildReport(data, { ...f, category: "food" }, ledgerOf(data), NOW);
    expect(r.approved).toBe(320);
    expect(r.byCategory.find((s) => s.key === "food")?.amount).toBe(320);
  });

  it("shows nothing not approved when nothing was cut", () => {
    const full = [item({ amount: 100, approvedAmount: 100 })];
    expect(buildReport(full, f, ledgerOf(full), NOW).notApproved).toBe(0);
  });
});

describe("claim revisions in reports", () => {
  it("approved and due follow the revision lines", () => {
    const data = [item({ claimId: "c1", amount: 1000, approvedAmount: 600 })];
    const approvals: LedgerApproval[] = [
      {
        id: "a",
        created_at: "2026-11-02T10:00:00Z",
        actor: "Admin",
        claim_id: "c1",
        claim_number: 1,
        title: "Trip",
        employee_id: "e1",
        employee: "Asha",
        amount: 600,
        claimed: 1000,
        expense_date: "2026-11-05",
      },
    ];
    const revs: LedgerRevision[] = [
      {
        id: "r",
        created_at: "2026-12-01T10:00:00Z",
        actor: "Admin",
        claim_id: "c1",
        claim_number: 1,
        title: "Trip",
        employee_id: "e1",
        employee: "Asha",
        old_total: 1000,
        new_total: 600,
        comment: null,
        expense_date: "2026-11-05",
      },
    ];
    const led = buildLedger(
      approvals,
      [pay(1, "e1", "Asha", 800, "2026-11-10")],
      [],
      undefined,
      [],
      revs,
    );
    const r = buildReport(data, { basis: "approved", range: "all" }, led, NOW);
    expect(r.approved).toBe(600);
    expect(r.paid).toBe(800);
    expect(r.due).toBe(-200); // lowered after payment: the user holds an advance
    expect(r.users.find((u) => u.id === "e1")?.approved).toBe(600);
    expect(r.detail.approvedEntries?.map((e) => e.type).sort()).toEqual(["approved", "revision"]);
  });
});

describe("reversals in reports", () => {
  it("a reversed payment no longer counts as paid", () => {
    const data = [item({ claimId: "c1", amount: 500 })];
    const led = buildLedger(
      [],
      [pay(1, "e1", "Asha", 500, "2026-11-10")],
      [],
      undefined,
      [],
      [],
      [
        {
          id: "r",
          source_type: "payment",
          source_id: "p1",
          reason: "Bounced",
          actor: "Admin",
          created_at: "2026-12-01T10:00:00Z",
        },
      ],
    );
    const r = buildReport(data, { basis: "approved", range: "all" }, led, NOW);
    expect(r.paid).toBe(0);
  });

  it("an item whose approval was reversed is not approved spend", () => {
    const data = [
      item({ amount: 300, approvalReversed: true }),
      item({ claimId: "c2", amount: 100 }),
    ];
    const r = buildReport(data, { basis: "approved", range: "all", category: "food" }, [], NOW);
    expect(r.approved).toBe(100);
    expect(r.notApproved).toBe(0);
    expect(spendOf(data[0]!)).toBe(0);
  });
});
