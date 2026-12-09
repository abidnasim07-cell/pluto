import { describe, expect, it } from "vitest";

import { cleanRights, holdsRight } from "./rights";

const base = { denied: [] as string[], disabledFeatures: [] as string[] };

describe("holdsRight", () => {
  it("gives the super admin every right, but not a feature that is off", () => {
    const a = { ...base, roles: ["super_admin"], denied: ["reverse"] };
    expect(holdsRight(a, "reverse")).toBe(true);
    expect(holdsRight({ ...a, disabledFeatures: ["reversals"] }, "reverse")).toBe(false);
  });
  it("gives an admin everything not denied", () => {
    const a = { ...base, roles: ["admin"], denied: ["vendor_payments"] };
    expect(holdsRight(a, "vendor_payments")).toBe(false);
    expect(holdsRight(a, "payments")).toBe(true);
  });
  it("lets an approver approve only", () => {
    const a = { ...base, roles: ["approver"] };
    expect(holdsRight(a, "approve")).toBe(true);
    expect(holdsRight(a, "partial_approve")).toBe(true);
    expect(holdsRight(a, "payments")).toBe(false);
    expect(holdsRight({ ...a, disabledFeatures: ["partial_approval"] }, "partial_approve")).toBe(
      false,
    );
  });
  it("gives an employee nothing", () => {
    expect(holdsRight({ ...base, roles: ["employee"] }, "approve")).toBe(false);
  });
  it("drops unknown rights", () => {
    expect(cleanRights(["approve", "bogus"])).toEqual(["approve"]);
  });
});
