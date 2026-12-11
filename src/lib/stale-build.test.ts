import { describe, expect, it } from "vitest";
import { failedFileUrls, isStaleBuildError } from "./stale-build";

describe("isStaleBuildError", () => {
  it("spots missing page files in each browser", () => {
    expect(
      isStaleBuildError(
        new TypeError("Failed to fetch dynamically imported module: https://x/assets/a.js"),
      ),
    ).toBe(true);
    expect(isStaleBuildError(new TypeError("Importing a module script failed."))).toBe(true);
    expect(isStaleBuildError(new Error("error loading dynamically imported module"))).toBe(true);
    expect(isStaleBuildError(new Error("Unable to preload CSS for /assets/a.css"))).toBe(true);
  });
  it("leaves real app errors alone", () => {
    expect(isStaleBuildError(new Error("Cannot read properties of undefined"))).toBe(false);
    expect(isStaleBuildError(new TypeError("Failed to fetch"))).toBe(false);
    expect(isStaleBuildError(null)).toBe(false);
  });
});

describe("failedFileUrls", () => {
  it("finds the same-site module named in a failed import", () => {
    const err = new TypeError(
      `Failed to fetch dynamically imported module: ${window.location.origin}/assets/admin-CUSrBF9E.js`,
    );
    expect(isStaleBuildError(err)).toBe(true);
    expect(failedFileUrls(err)).toEqual([`${window.location.origin}/assets/admin-CUSrBF9E.js`]);
  });
  it("ignores other sites", () => {
    expect(failedFileUrls(new Error("Failed to fetch https://evil.example/x.js"))).toEqual([]);
  });
});
