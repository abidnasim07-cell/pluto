import { describe, expect, it } from "vitest";

import {
  buildCuts,
  buildRevision,
  categoryCap,
  claimAmount,
  countsAsApproved,
  netApproved,
  isPartlyApproved,
  itemApproved,
  recentlyCut,
  checkSubmittable,
  effectiveThreshold,
  claimRef,
  formatINR,
  homePathFor,
  missingField,
  needsReceipt,
  isLoginId,
  loginKind,
  normalizeOrgCode,
  parseAmount,
  safeFileName,
  sumAmounts,
  validateReceiptFile,
  type ClaimItem,
} from "./reimbursement";

const item = (over: Partial<ClaimItem>): ClaimItem => ({
  id: "i",
  claim_id: "c",
  expense_date: "2026-12-01",
  category_id: null,
  description: "Cab",
  amount: 100,
  receipt_path: null,
  ...over,
});

describe("reimbursement helpers", () => {
  it("formats claim references and rupees", () => {
    expect(claimRef(7)).toBe("RC-0007");
    expect(claimRef(12345)).toBe("RC-12345");
    expect(formatINR(1234.5)).toContain("1,234.50");
    expect(formatINR(null)).toContain("0.00");
  });

  it("sums amounts without floating point drift", () => {
    expect(sumAmounts([{ amount: 0.1 }, { amount: 0.2 }])).toBe(0.3);
    expect(sumAmounts([{ amount: "10.10" }, { amount: 5 }])).toBe(15.1);
    expect(sumAmounts([])).toBe(0);
  });

  it("parses user-typed amounts strictly", () => {
    expect(parseAmount("1,250.5")).toBe(1250.5);
    expect(parseAmount("₹ 99")).toBe(99);
    expect(parseAmount("0")).toBeNull();
    expect(parseAmount("-5")).toBeNull();
    expect(parseAmount("12.345")).toBeNull();
    expect(parseAmount("abc")).toBeNull();
    expect(parseAmount("10000000")).toBeNull();
  });

  it("requires receipts from the threshold upwards", () => {
    expect(needsReceipt(499.99)).toBe(false);
    expect(needsReceipt(500)).toBe(true);
  });

  it("uses the organisation receipt threshold when given", () => {
    expect(needsReceipt(1000, 2000)).toBe(false);
    expect(needsReceipt(2000, 2000)).toBe(true);
    expect(checkSubmittable([item({ amount: 800 })], 1000).ok).toBe(true);
    expect(checkSubmittable([item({ amount: 800 })], 700).ok).toBe(false);
  });

  it("blocks submission of empty claims and missing receipts", () => {
    expect(checkSubmittable([]).ok).toBe(false);
    const missing = checkSubmittable([item({ amount: 800 }), item({ amount: 20 })]);
    expect(missing.ok).toBe(false);
    expect(missing.problems[0]).toContain("1 expense");
    expect(
      checkSubmittable([item({ amount: 800, receipt_path: "u/c/r.pdf" }), item({ amount: 20 })]).ok,
    ).toBe(true);
  });

  it("applies per-category receipt thresholds and caps", () => {
    const cats = [
      { id: "food", name: "Food", is_active: true, receipt_threshold: 100, max_amount: 500 },
      { id: "misc", name: "Misc", is_active: true },
    ];
    expect(effectiveThreshold("food", cats, 1000)).toBe(100);
    expect(effectiveThreshold("misc", cats, 1000)).toBe(1000);
    expect(effectiveThreshold(null, cats, 1000)).toBe(1000);
    expect(categoryCap("food", cats)).toBe(500);
    expect(categoryCap("misc", cats)).toBeNull();
    // 150 in Food needs a receipt even though the organisation threshold is 1000
    expect(checkSubmittable([item({ amount: 150, category_id: "food" })], 1000, cats).ok).toBe(
      false,
    );
    expect(checkSubmittable([item({ amount: 150, category_id: "misc" })], 1000, cats).ok).toBe(
      true,
    );
    const capped = checkSubmittable(
      [item({ amount: 600, category_id: "food", receipt_path: "u/c/r.pdf" })],
      1000,
      cats,
    );
    expect(capped.ok).toBe(false);
    expect(capped.problems[0]).toContain("Food");
  });

  it("blocks expenses that miss a mandatory field", () => {
    const cats = [{ id: "food", name: "Food", is_active: true }];
    const all = ["category", "description", "source"] as const;
    const full = { categoryId: "food", description: "Lunch with client", source: "Cafe" };
    expect(missingField(full, all, cats)).toBeNull();
    expect(missingField({ ...full, categoryId: "" }, all, cats)).toBe("category");
    expect(missingField({ ...full, source: "  " }, all, cats)).toBe("source");
    // an empty description is saved as the category name or "Expense"
    for (const description of ["", " ", "Expense", "food"])
      expect(missingField({ ...full, description }, all, cats)).toBe("description");
    expect(missingField({}, [], cats)).toBeNull();
    const line = item({ amount: 20, category_id: null });
    expect(checkSubmittable([line], 500, cats).ok).toBe(true);
    expect(checkSubmittable([line], 500, cats, ["category"]).problems).toEqual([
      "Choose a category for every expense.",
    ]);
  });

  it("validates receipt files", () => {
    expect(validateReceiptFile({ size: 1000, type: "application/pdf" })).toBeNull();
    expect(validateReceiptFile({ size: 1000, type: "text/html" })).not.toBeNull();
    expect(validateReceiptFile({ size: 6 * 1024 * 1024, type: "image/png" })).toBeNull();
    expect(validateReceiptFile({ size: 11 * 1024 * 1024, type: "image/png" })).not.toBeNull();
    // HEIC is converted to JPEG before upload, so the converted file is what gets checked
    expect(validateReceiptFile({ size: 1000, type: "image/jpeg" })).toBeNull();
  });

  it("sanitises file names", () => {
    expect(safeFileName("my receipt (1).pdf")).toBe("my_receipt_1_.pdf");
    expect(safeFileName("../../etc/passwd")).not.toContain("/");
    expect(safeFileName("???")).toBe("receipt");
  });

  it("sends people to the right panel", () => {
    expect(homePathFor({ hasOrg: false, isApprover: true })).toBe("/onboarding");
    expect(homePathFor({ hasOrg: true, isApprover: true })).toBe("/admin");
    expect(homePathFor({ hasOrg: true, isApprover: false })).toBe("/app");
  });

  it("normalises organisation codes", () => {
    expect(normalizeOrgCode(" DP-SV ")).toBe("dpsv");
    expect(normalizeOrgCode("")).toBe("");
  });

  it("tells employee login ids from emails", () => {
    expect(isLoginId("abid@dpsv")).toBe(true);
    expect(isLoginId(" boss@example.com ")).toBe(false);
    expect(isLoginId("abid")).toBe(false);
    expect(isLoginId("abid@")).toBe(false);
  });
});

describe("document numbers", () => {
  it("shows Draft until a claim has an RC, and PRC once posted", async () => {
    const { claimRef, docRef, postedRef, docSearchText } = await import("@/lib/reimbursement");
    expect(claimRef(null)).toBe("Draft");
    expect(claimRef(7)).toBe("RC-0007");
    expect(postedRef(3)).toBe("PRC-0003");
    expect(docRef({ claim_number: null })).toBe("Draft");
    expect(docRef({ claim_number: 7 })).toBe("RC-0007");
    expect(docRef({ claim_number: 7, posted_number: 3 })).toBe("PRC-0003");
    // older claims have no PRC and keep showing their RC
    expect(docRef({ claim_number: 12, posted_number: null })).toBe("RC-0012");
    expect(docSearchText({ claim_number: 7, posted_number: 3 })).toContain("rc-0007");
    expect(docSearchText({ claim_number: 7, posted_number: 3 })).toContain("prc-0003");
  });
});

describe("partial approval", () => {
  const lines = [
    { id: "a", amount: 400 },
    { id: "b", amount: 100.5 },
  ];

  it("approves in full when nothing is edited", () => {
    const r = buildCuts(lines, {});
    expect(r).toEqual({ ok: true, cuts: [], approvedTotal: 500.5, claimedTotal: 500.5 });
  });

  it("sends a cut with its reason and totals in paise", () => {
    const r = buildCuts(lines, { a: { approved: "₹ 1,50.25", reason: " Hotel cap " } });
    expect(r).toEqual({
      ok: true,
      cuts: [{ item_id: "a", approved_amount: 150.25, reason: "Hotel cap" }],
      approvedTotal: 250.75,
      claimedTotal: 500.5,
    });
  });

  it("treats the claimed amount typed back in as approved in full", () => {
    const r = buildCuts(lines, { b: { approved: "100.50", reason: "" } });
    expect(r.ok && r.cuts).toEqual([]);
  });

  it("allows ₹0 on a line", () => {
    const r = buildCuts(lines, { a: { approved: "0", reason: "Personal" } });
    expect(r.ok && r.approvedTotal).toBe(100.5);
  });

  it("rejects bad input", () => {
    expect(buildCuts(lines, { a: { approved: "abc", reason: "x" } })).toMatchObject({
      ok: false,
      itemId: "a",
      error: "Enter a valid approved amount",
    });
    expect(buildCuts(lines, { a: { approved: "-5", reason: "x" } })).toMatchObject({ ok: false });
    expect(buildCuts(lines, { a: { approved: "1.234", reason: "x" } })).toMatchObject({
      ok: false,
    });
    expect(buildCuts(lines, { a: { approved: "401", reason: "x" } })).toMatchObject({
      ok: false,
      error: "Approved amount cannot be more than claimed",
    });
    expect(buildCuts(lines, { a: { approved: "10", reason: "  " } })).toMatchObject({
      ok: false,
      itemId: "a",
      error: "Give a reason for every line approved for less than claimed",
    });
  });

  it("asks for a rejection when every line is cut to zero", () => {
    const r = buildCuts(lines, {
      a: { approved: "0", reason: "x" },
      b: { approved: "0", reason: "y" },
    });
    expect(r).toEqual({ ok: false, error: "Nothing is left to approve: reject the claim instead" });
  });

  it("claim amount and part approved flag", () => {
    const c = { status: "approved" as const, total_amount: 500, approved_amount: 300 };
    expect(claimAmount(c)).toBe(300);
    expect(isPartlyApproved(c)).toBe(true);
    expect(isPartlyApproved({ ...c, approved_amount: 500 })).toBe(false);
    expect(claimAmount({ ...c, approved_amount: null })).toBe(500);
    expect(claimAmount({ ...c, status: "submitted" })).toBe(500);
    expect(isPartlyApproved({ ...c, status: "rejected" })).toBe(false);
    expect(itemApproved({ amount: 80, approved_amount: 0 })).toBe(0);
    expect(itemApproved({ amount: 80 })).toBe(80);
  });

  it("recently cut claims, newest first, within 30 days", () => {
    const now = new Date("2026-12-09T10:00:00Z");
    const c = (id: string, reviewed: string, approved: number) => ({
      id,
      status: "approved" as const,
      total_amount: 100,
      approved_amount: approved,
      reviewed_at: reviewed,
    });
    const out = recentlyCut(
      [
        c("old", "2026-10-01T10:00:00Z", 50),
        c("full", "2026-12-08T10:00:00Z", 100),
        c("a", "2026-12-01T10:00:00Z", 50),
        c("b", "2026-12-08T10:00:00Z", 10),
      ],
      now,
    );
    expect(out.map((x) => x.id)).toEqual(["b", "a"]);
  });
});

describe("claim revision", () => {
  const lines = [
    { id: "a", amount: 400, approved_amount: 200 },
    { id: "b", amount: 100, approved_amount: 100 },
    { id: "c", amount: 50 }, // approved before line amounts existed: counts in full
  ];

  it("raises a line up to what was claimed", () => {
    expect(buildRevision(lines, { a: { approved: "400", reason: "Bill found" } })).toEqual({
      ok: true,
      changes: [{ item_id: "a", approved_amount: 400, reason: "Bill found" }],
      oldTotal: 350,
      newTotal: 550,
    });
  });

  it("lowers the whole claim to zero", () => {
    const r = buildRevision(lines, {
      a: { approved: "0", reason: "x" },
      b: { approved: "0", reason: "x" },
      c: { approved: "0", reason: "x" },
    });
    expect(r.ok && r.newTotal).toBe(0);
  });

  it("checks amounts, reasons and that something changed", () => {
    expect(buildRevision(lines, { a: { approved: "401", reason: "x" } })).toMatchObject({
      ok: false,
      itemId: "a",
      error: "Approved amount cannot be more than claimed",
    });
    expect(buildRevision(lines, { a: { approved: "300", reason: " " } })).toMatchObject({
      ok: false,
      error: "Give a reason for every line you change",
    });
    expect(buildRevision(lines, {})).toMatchObject({
      ok: false,
      error: "Change at least one line",
    });
    expect(buildRevision(lines, { a: { approved: "200", reason: "" } })).toMatchObject({
      ok: false,
      error: "Change at least one line",
    });
    expect(
      buildRevision(lines, {
        a: { approved: "250", reason: "x" },
        b: { approved: "50", reason: "y" },
      }),
    ).toMatchObject({ ok: false, error: "The changes cancel out: the approved total is the same" });
  });

  it("revised claims count as recently changed, from the revision date", () => {
    const now = new Date("2026-12-09T10:00:00Z");
    const c = {
      status: "approved" as const,
      total_amount: 100,
      approved_amount: 100,
      reviewed_at: "2026-09-01T10:00:00Z",
      revised_at: "2026-12-08T10:00:00Z",
    };
    expect(recentlyCut([c], now)).toHaveLength(1);
    expect(recentlyCut([{ ...c, revised_at: null }], now)).toHaveLength(0);
  });
});

describe("approval reversal", () => {
  it("a claim whose approval was reversed no longer counts as approved", () => {
    expect(countsAsApproved({ status: "approved" })).toBe(true);
    expect(countsAsApproved({ status: "approved", approval_reversed_at: "2026-12-09" })).toBe(
      false,
    );
    expect(countsAsApproved({ status: "submitted" })).toBe(false);
  });
});

describe("netApproved", () => {
  it("counts like Reports: after cuts and revisions, zero once reversed, null if not approved", () => {
    expect(netApproved({ status: "approved", total_amount: 400, approved_amount: 250 })).toBe(250);
    expect(netApproved({ status: "paid", total_amount: 400, approved_amount: null })).toBe(400);
    expect(
      netApproved({
        status: "approved",
        total_amount: 400,
        approved_amount: 400,
        approval_reversed_at: "2026-12-09",
      }),
    ).toBe(0);
    expect(netApproved({ status: "submitted", total_amount: 400 })).toBeNull();
    expect(netApproved({ status: "rejected", total_amount: 400 })).toBeNull();
  });
});

describe("loginKind", () => {
  it("tells users from admins by the form of the login", () => {
    expect(loginKind(" abid@dpsv ")).toBe("user");
    expect(loginKind("abid@dpsv.pluto-login.app")).toBe("user");
    expect(loginKind("boss@example.com")).toBe("admin");
  });

  it("rejects an incomplete login", () => {
    for (const v of ["", "abid", "abid@", "@dpsv", "a b@dpsv", "boss@example."])
      expect(loginKind(v)).toBeNull();
  });
});
