import { describe, expect, it } from "vitest";

import { orgDay } from "./dates";

describe("orgDay", () => {
  it("is already the next day in India after midnight IST, while UTC is still the day before", () => {
    // 00:20 IST on 10 Dec = 18:50 UTC on 9 Dec (the time the expense failed).
    const at = new Date("2026-12-09T18:50:00Z");
    expect(orgDay(0, at)).toBe("2026-12-10");
    expect(orgDay(-1, at)).toBe("2026-12-09");
  });

  it("matches the UTC date during the Indian day", () => {
    expect(orgDay(0, new Date("2026-12-09T10:00:00Z"))).toBe("2026-12-09");
  });

  it("crosses month and year ends", () => {
    expect(orgDay(-1, new Date("2027-01-01T00:00:00Z"))).toBe("2026-12-31");
    expect(orgDay(1, new Date("2026-02-28T12:00:00Z"))).toBe("2026-03-01");
  });
});

describe("errMsg", () => {
  it("turns the expense date rule into plain words", async () => {
    const { errMsg } = await import("./reimbursement");
    expect(
      errMsg({
        message:
          'new row for relation "claim_items" violates check constraint "claim_items_expense_date_check"',
      }),
    ).toMatch(/can't be in the future/);
    expect(errMsg(new Error("Wrong registration code"))).toBe("Wrong registration code");
    expect(errMsg(null)).toBe("Something went wrong");
  });
});
