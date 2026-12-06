import { describe, expect, it } from "vitest";

import {
  checkSubmittable,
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

  it("validates receipt files", () => {
    expect(validateReceiptFile({ size: 1000, type: "application/pdf" })).toBeNull();
    expect(validateReceiptFile({ size: 1000, type: "text/html" })).not.toBeNull();
    expect(validateReceiptFile({ size: 6 * 1024 * 1024, type: "image/png" })).not.toBeNull();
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
