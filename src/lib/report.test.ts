import { describe, expect, it } from "vitest";

import { buildReport, monthLabel, rangeStart, type ReportItem } from "@/lib/report";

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
    const r = buildReport(data, { basis: "approved", range: "all" }, [], NOW);
    expect(r.claimed).toBe(530.5);
    expect(r.approved).toBe(390.5);
    expect(r.paid).toBe(0);
    expect(r.due).toBe(390.5);
    expect(r.waiting).toBe(80);
    expect(r.rejected).toBe(60);
    expect(r.claimCount).toBe(5);
  });

  it("shares auto approval and review time", () => {
    const r = buildReport(data, { basis: "approved", range: "all" }, [], NOW);
    expect(r.autoApprovedShare).toBeCloseTo(1 / 3);
    expect(r.avgReviewHours).toBeCloseTo(4);
  });

  it("charts only approved spend by default and months are sorted", () => {
    const r = buildReport(data, { basis: "approved", range: "all" }, [], NOW);
    expect(r.byMonth.map((m) => m.key)).toEqual(["2026-10", "2026-11"]);
    expect(r.byCategory[0]).toMatchObject({ label: "Travel", amount: 250.5 });
    expect(r.byEmployee.map((e) => e.label)).toEqual(["Ravi", "Asha"]);
  });

  it("cross-filters: picking a category narrows numbers but keeps sibling bars", () => {
    const r = buildReport(data, { basis: "approved", range: "all", category: "travel" }, [], NOW);
    expect(r.claimed).toBe(250.5);
    expect(r.byCategory.map((c) => c.label).sort()).toEqual(["Food", "Travel"]);
    expect(r.byEmployee.map((e) => e.label)).toEqual(["Ravi"]);
  });

  it("filters by date range", () => {
    const recent = [...data, item({ amount: 10, claimId: "c7", date: "2026-11-20" })];
    const r = buildReport(recent, { basis: "approved", range: "30d" }, [], NOW);
    expect(r.byMonth.map((m) => m.key)).toEqual(["2026-11"]);
    expect(r.claimed).toBe(10);
    expect(rangeStart("fy", NOW)).toBe("2026-04-01");
    expect(rangeStart("fy", new Date("2027-02-01T00:00:00"))).toBe("2026-04-01");
    expect(rangeStart("all", NOW)).toBeNull();
    expect(monthLabel("2026-04")).toBe("Apr 26");
  });

  it("works out paid, due and advance per user from payments, not claim status", () => {
    const pays = [
      { amount: 100, employeeId: "e1", employee: "Asha", paidOn: "2026-11-10" },
      { amount: 500, employeeId: "e2", employee: "Ravi", paidOn: "2026-11-11" },
      { amount: 70, employeeId: "e3", employee: "Meera", paidOn: "2026-11-12" },
    ];
    const r = buildReport(data, { basis: "approved", range: "all" }, pays, NOW);
    expect(r.paid).toBe(670);
    expect(r.due).toBe(-279.5);
    const by = Object.fromEntries(r.users.map((u) => [u.id, u]));
    expect(by["e1"]).toMatchObject({ claimed: 280, approved: 140, paid: 100, due: 40 });
    expect(by["e2"]).toMatchObject({ claimed: 250.5, approved: 250.5, paid: 500, due: -249.5 });
    expect(by["e3"]).toMatchObject({ claimed: 0, approved: 0, paid: 70, due: -70 });
    // largest due first
    expect(r.users[0]?.id).toBe("e1");
  });

  it("limits paid to the chosen user and hides due when a category is picked", () => {
    const pays = [
      { amount: 100, employeeId: "e1", employee: "Asha", paidOn: "2026-11-10" },
      { amount: 500, employeeId: "e2", employee: "Ravi", paidOn: "2026-11-11" },
    ];
    const one = buildReport(data, { basis: "approved", range: "all", employee: "e2" }, pays, NOW);
    expect(one.paid).toBe(500);
    expect(one.users.length).toBe(2);
    const cat = buildReport(data, { basis: "approved", range: "all", category: "food" }, pays, NOW);
    expect(cat.due).toBeNull();
  });
});
