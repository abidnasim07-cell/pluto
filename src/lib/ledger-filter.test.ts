import { describe, expect, it } from "vitest";

import type { LedgerEntry } from "./ledger";
import {
  DEFAULT_FILTERS,
  EMPTY_FILTERS,
  activeFilterCount,
  filterLedger,
  matchesText,
  sortLedger,
  type LedgerFilters,
} from "./ledger-filter";

const entry = (over: Partial<LedgerEntry>): LedgerEntry => ({
  entryNo: 1,
  date: "2026-12-10",
  type: "approved",
  documentNo: "PRC-0001",
  claimId: "c1",
  description: "Taxi to client",
  category: "Local Conveyance",
  sources: "Rapido",
  employeeId: "u1",
  employee: "Abid Nasim",
  postedBy: "",
  approvedBy: "Auto approve",
  reference: null,
  debit: 75,
  credit: 0,
  submittedAt: null,
  approvedAt: null,
  ...over,
});

const rows = [
  entry({ entryNo: 1, documentNo: "PRC-0001", date: "2026-12-10" }),
  entry({
    entryNo: 2,
    documentNo: "PAY-0001",
    type: "payment",
    date: "2026-12-12",
    description: "Payment to Abid",
    category: "",
    sources: "",
    debit: 0,
    credit: 500,
    postedBy: "Admin",
    approvedBy: "",
    reference: "UTR1",
    claimId: null,
  }),
  entry({
    entryNo: 3,
    documentNo: "PRC-0002",
    date: "2026-12-14",
    description: "Banana",
    category: "Groceries",
    sources: "Local Purchase",
    employee: "Sourabh Jha",
    debit: 50,
  }),
];

const f = (over: Partial<LedgerFilters>): LedgerFilters => ({ ...EMPTY_FILTERS, ...over });

describe("matchesText", () => {
  it("matches part of the value, ignoring case", () => {
    expect(matchesText("Local Conveyance", "conv")).toBe(true);
    expect(matchesText("Local Conveyance", "meals")).toBe(false);
  });
  it("treats | as either-or and = as the whole value", () => {
    expect(matchesText("Groceries", "meals|grocer")).toBe(true);
    expect(matchesText("Groceries", "=grocer")).toBe(false);
    expect(matchesText("Groceries", "=groceries")).toBe(true);
  });
  it("matches everything when the filter is blank", () => {
    expect(matchesText("x", "  | ")).toBe(true);
  });
});

describe("filterLedger", () => {
  it("returns everything with no filters", () => {
    expect(filterLedger(rows, EMPTY_FILTERS)).toHaveLength(3);
  });
  it("filters by view", () => {
    expect(filterLedger(rows, f({ view: "payment" })).map((e) => e.entryNo)).toEqual([2]);
  });
  it("filters by posting date range, both ends included", () => {
    const r = filterLedger(rows, f({ from: "2026-12-12", to: "2026-12-14" }));
    expect(r.map((e) => e.entryNo)).toEqual([2, 3]);
  });
  it("filters by the size of the amount, sign ignored", () => {
    expect(filterLedger(rows, f({ amountMin: "60" })).map((e) => e.entryNo)).toEqual([1, 2]);
    expect(filterLedger(rows, f({ amountMax: "60" })).map((e) => e.entryNo)).toEqual([3]);
  });
  it("filters by a text field and by created by", () => {
    expect(filterLedger(rows, f({ text: { category: "grocer" } })).map((e) => e.entryNo)).toEqual([
      3,
    ]);
    expect(filterLedger(rows, f({ text: { createdBy: "admin" } })).map((e) => e.entryNo)).toEqual([
      2,
    ]);
  });
  it("find entries searches every text column", () => {
    expect(filterLedger(rows, f({ find: "utr1" })).map((e) => e.entryNo)).toEqual([2]);
    expect(filterLedger(rows, f({ find: "sourabh" })).map((e) => e.entryNo)).toEqual([3]);
  });
  it("combines filters with and", () => {
    expect(filterLedger(rows, f({ find: "prc", amountMin: "60" })).map((e) => e.entryNo)).toEqual([
      1,
    ]);
  });
});

describe("activeFilterCount", () => {
  it("counts set filters but not the view", () => {
    expect(activeFilterCount(f({ view: "payment" }))).toBe(0);
    expect(
      activeFilterCount(f({ find: "x", from: "2026-12-01", text: { category: "a", sources: "" } })),
    ).toBe(3);
  });
});

describe("sortLedger", () => {
  it("sorts by date both ways and does not change the input", () => {
    const before = rows.map((e) => e.entryNo);
    expect(sortLedger(rows, "date", "desc").map((e) => e.entryNo)).toEqual([3, 2, 1]);
    expect(sortLedger(rows, "date", "asc").map((e) => e.entryNo)).toEqual([1, 2, 3]);
    expect(rows.map((e) => e.entryNo)).toEqual(before);
  });
  it("sorts by signed amount", () => {
    expect(sortLedger(rows, "amount", "asc").map((e) => e.entryNo)).toEqual([2, 3, 1]);
  });
  it("sorts document numbers naturally and falls back to the entry number on ties", () => {
    expect(sortLedger(rows, "documentNo", "asc").map((e) => e.documentNo)).toEqual([
      "PAY-0001",
      "PRC-0001",
      "PRC-0002",
    ]);
    const same = [entry({ entryNo: 5 }), entry({ entryNo: 4 })];
    expect(sortLedger(same, "category", "asc").map((e) => e.entryNo)).toEqual([4, 5]);
  });
});

describe("reversed filter", () => {
  const withReversals = [
    entry({ entryNo: 1, reversed: true }),
    entry({ entryNo: 2, reversal: true, debit: 0, credit: 75 }),
    entry({ entryNo: 3 }),
  ];
  it("opens as No, which hides reversed and reversal entries", () => {
    expect(DEFAULT_FILTERS.reversed).toBe("no");
    expect(filterLedger(withReversals, DEFAULT_FILTERS).map((e) => e.entryNo)).toEqual([3]);
  });
  it("blank shows every entry", () => {
    expect(filterLedger(withReversals, f({ reversed: "" }))).toHaveLength(3);
  });
  it("Yes shows only reversed and reversal entries", () => {
    expect(filterLedger(withReversals, f({ reversed: "yes" })).map((e) => e.entryNo)).toEqual([
      1, 2,
    ]);
  });
  it("is counted as a filter only when it is set", () => {
    expect(activeFilterCount(f({ reversed: "no" }))).toBe(1);
    expect(activeFilterCount(f({ reversed: "" }))).toBe(0);
  });
  it("sorts by Yes/No", () => {
    expect(sortLedger(withReversals, "reversed", "desc").map((e) => e.entryNo)).toEqual([2, 1, 3]);
  });
});
