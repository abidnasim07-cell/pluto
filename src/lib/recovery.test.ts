import { afterEach, describe, expect, it, vi } from "vitest";

import { autoRepairOnce, describeError } from "./recovery";

describe("describeError", () => {
  it("keeps the message and the cause chain", () => {
    const err = new Error("outer", { cause: new Error("inner") });
    const text = describeError(err);
    expect(text).toContain("outer");
    expect(text).toContain("caused by: Error: inner");
  });
  it("prints plain objects instead of [object Object]", () => {
    expect(describeError({ code: "42501", message: "denied" })).toContain("42501");
  });
});

describe("autoRepairOnce", () => {
  afterEach(() => {
    sessionStorage.clear();
    vi.restoreAllMocks();
  });
  it("repairs once, then lets the error screen show", () => {
    const replace = vi.fn();
    vi.spyOn(window, "location", "get").mockReturnValue({
      ...window.location,
      href: "http://localhost/admin",
      replace,
    } as Location);
    expect(autoRepairOnce()).toBe(true);
    expect(autoRepairOnce()).toBe(false);
  });
});
