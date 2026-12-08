import { describe, expect, it } from "vitest";

import {
  categoryCap,
  checkSubmittable,
  effectiveThreshold,
  claimRef,
  formatINR,
  homePathFor,
  needsReceipt,
  isLoginId,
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
