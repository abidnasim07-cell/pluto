import { describe, expect, it } from "vitest";

import {
  parseReceiptPath,
  sha1Hex,
  signParams,
  signedDeliveryUrl,
} from "../../supabase/functions/receipt-media/sign";

describe("cloudinary signing", () => {
  it("matches the example in the Cloudinary docs", async () => {
    const sig = await signParams(
      {
        eager: "w_400,h_300,c_pad|w_260,h_200,c_crop",
        public_id: "sample_image",
        timestamp: 1315060510,
      },
      "abcd",
    );
    expect(sig).toBe("bfd09f95f331f558cbd1320e67aa8d488770583e");
  });
  it("sorts params and hashes", async () => {
    expect(await sha1Hex("abc")).toBe("a9993e364706816aba3e25717850c26c9cd0d89d");
    const a = await signParams({ b: "2", a: "1" }, "s");
    expect(a).toBe(await sha1Hex("a=1&b=2s"));
  });
  it("parses receipt paths", () => {
    expect(parseReceiptPath("cld:image:pluto/receipts/c/i.jpg")).toEqual({
      resourceType: "image",
      publicId: "pluto/receipts/c/i",
      format: "jpg",
    });
    expect(parseReceiptPath("uid/claim/file.png")).toBeNull();
  });
  it("builds a signed url", async () => {
    const u = await signedDeliveryUrl(
      "demo",
      { resourceType: "image", publicId: "a/b", format: "jpg" },
      "secret",
    );
    expect(u).toMatch(
      /^https:\/\/res\.cloudinary\.com\/demo\/image\/authenticated\/s--[\w-]{8}--\/a\/b\.jpg$/,
    );
  });
});
