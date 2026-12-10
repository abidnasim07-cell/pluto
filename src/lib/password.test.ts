import { describe, expect, it } from "vitest";

import { passwordProblem } from "./password";

describe("passwordProblem", () => {
  it("needs the current password", () => {
    expect(passwordProblem("", "newpass123", "newpass123")).toMatch(/current/);
  });
  it("needs at least 8 characters", () => {
    expect(passwordProblem("oldpass12", "short", "short")).toMatch(/8/);
  });
  it("needs both new passwords to match", () => {
    expect(passwordProblem("oldpass12", "newpass123", "newpass124")).toMatch(/match/);
  });
  it("must differ from the current one", () => {
    expect(passwordProblem("samepass1", "samepass1", "samepass1")).toMatch(/different/);
  });
  it("accepts a valid change", () => {
    expect(passwordProblem("oldpass12", "newpass123", "newpass123")).toBeNull();
  });
});
