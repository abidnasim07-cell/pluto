import { describe, expect, it } from "vitest";

import { guessAmount, guessDate, guessVendor, parseReceiptText } from "@/lib/receipt-ocr";

const NOW = new Date("2026-12-06T10:00:00");

const RECEIPT = `Sharma Sweets & Snacks
12 Park Street, Kolkata
GSTIN 19ABCDE1234F1Z5
Date: 04/12/2026   Time 13:22
Samosa x2        60.00
Thali            280.00
Sub Total        340.00
CGST 2.5%          8.50
SGST 2.5%          8.50
Grand Total      357.00
Thank you`;

describe("receipt reading", () => {
  it("finds the grand total, not the sub total or tax", () => {
    expect(guessAmount(RECEIPT)).toBe(357);
  });

  it("handles rupee signs and Indian grouping", () => {
    expect(guessAmount("Total Amount: ₹ 1,24,500.00")).toBe(124500);
    expect(guessAmount("TOTAL Rs. 450")).toBe(450);
  });

  it("falls back to the largest decimal amount when no total is labelled", () => {
    expect(guessAmount("Tea 20.00\nSnack 45.50\nChange 4.50")).toBe(45.5);
    expect(guessAmount("no numbers here")).toBeNull();
  });

  it("ignores phone numbers", () => {
    expect(guessAmount("Total 9830012345")).toBeNull();
  });

  it("reads day-first dates and rejects future ones", () => {
    expect(guessDate("Date 04/12/2026", NOW)).toBe("2026-12-04");
    expect(guessDate("4-Dec-26", NOW)).toBe("2026-12-04");
    expect(guessDate("12 March 2026", NOW)).toBe("2026-03-12");
    expect(guessDate("Date 25/12/2026", NOW)).toBeNull();
    expect(guessDate("31/02/2026", NOW)).toBeNull();
  });

  it("takes the shop name from the top", () => {
    expect(guessVendor(RECEIPT)).toBe("Sharma Sweets & Snacks");
    expect(guessVendor("TAX INVOICE\nBlue Dart Express\n")).toBe("Blue Dart Express");
  });

  it("parses a whole receipt", () => {
    expect(parseReceiptText(RECEIPT, NOW)).toEqual({
      amount: 357,
      date: "2026-12-04",
      vendor: "Sharma Sweets & Snacks",
    });
  });
});
