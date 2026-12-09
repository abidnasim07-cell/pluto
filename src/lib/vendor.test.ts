import { describe, expect, it } from "vitest";

import { checkVendorPayment } from "./vendor";

const base = { payee: "Sharma Stationers", amount: "2,500.50", paidOn: "2026-12-04" };

describe("vendor payment form", () => {
  it("accepts a payee, a positive amount and a date", () => {
    expect(checkVendorPayment(base)).toEqual({
      ok: true,
      payee: "Sharma Stationers",
      amount: 2500.5,
    });
    expect(checkVendorPayment({ ...base, payee: "  Acme  ", amount: "₹ 10" })).toMatchObject({
      ok: true,
      payee: "Acme",
      amount: 10,
    });
  });

  it("rejects zero, negative, too many decimals and non numbers", () => {
    for (const amount of ["0", "-5", "0.00", "12.345", "abc", "", "1e3"]) {
      expect(checkVendorPayment({ ...base, amount })).toEqual({
        ok: false,
        error: "Enter an amount greater than zero",
      });
    }
  });

  it("needs a payee and a date", () => {
    expect(checkVendorPayment({ ...base, payee: "   " })).toEqual({
      ok: false,
      error: "Enter who was paid",
    });
    expect(checkVendorPayment({ ...base, payee: "x".repeat(201) })).toMatchObject({ ok: false });
    expect(checkVendorPayment({ ...base, paidOn: "" })).toEqual({
      ok: false,
      error: "Enter the date paid",
    });
  });
});
