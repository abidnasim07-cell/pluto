import { describe, expect, it } from "vitest";

import { isHeic } from "./receipt-file";

describe("isHeic", () => {
  it("spots HEIC by type or by file name (many browsers give no type)", () => {
    expect(isHeic({ name: "a.jpg", type: "image/heic" })).toBe(true);
    expect(isHeic({ name: "a.jpg", type: "image/heif" })).toBe(true);
    expect(isHeic({ name: "IMG_0001.HEIC", type: "" })).toBe(true);
    expect(isHeic({ name: "photo.heif", type: "application/octet-stream" })).toBe(true);
    expect(isHeic({ name: "a.jpg", type: "image/jpeg" })).toBe(false);
    expect(isHeic({ name: "a.pdf", type: "application/pdf" })).toBe(false);
  });
});
