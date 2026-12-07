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
      status: "paid",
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
    const r = buildReport(data, { basis: "approved", range: "all" }, NOW);
    expect(r.claimed).toBe(530.5);
    expect(r.approved).toBe(390.5);
    expect(r.paid).toBe(250.5);
    expect(r.waiting).toBe(80);
    expect(r.rejected).toBe(60);
    expect(r.claimCount).toBe(5);
  });

  it("shares auto approval and review time", () => {
    const r = buildReport(data, { basis: "approved", range: "all" }, NOW);
    expect(r.autoApprovedShare).toBeCloseTo(1 / 3);
    expect(r.avgReviewHours).toBeCloseTo(4);
  });

  it("charts only approved spend by default and months are sorted", () => {
    const r = buildReport(data, { basis: "approved", range: "all" }, NOW);
    expect(r.byMonth.map((m) => m.key)).toEqual(["2026-10", "2026-11"]);
    expect(r.byCategory[0]).toMatchObject({ label: "Travel", amount: 250.5 });
    expect(r.byEmployee.map((e) => e.label)).toEqual(["Ravi", "Asha"]);
  });

  it("cross-filters: picking a category narrows numbers but keeps sibling bars", () => {
    const r = buildReport(data, { basis: "approved", range: "all", category: "travel" }, NOW);
    expect(r.claimed).toBe(250.5);
    expect(r.byCategory.map((c) => c.label).sort()).toEqual(["Food", "Travel"]);
    expect(r.byEmployee.map((e) => e.label)).toEqual(["Ravi"]);
  });

  it("filters by date range", () => {
    const recent = [...data, item({ amount: 10, claimId: "c7", date: "2026-11-20" })];
    const r = buildReport(recent, { basis: "approved", range: "30d" }, NOW);
    expect(r.byMonth.map((m) => m.key)).toEqual(["2026-11"]);
    expect(r.claimed).toBe(10);
    expect(rangeStart("fy", NOW)).toBe("2026-04-01");
    expect(rangeStart("fy", new Date("2027-02-01T00:00:00"))).toBe("2026-04-01");
    expect(rangeStart("all", NOW)).toBeNull();
    expect(monthLabel("2026-04")).toBe("Apr 26");
  });
});
