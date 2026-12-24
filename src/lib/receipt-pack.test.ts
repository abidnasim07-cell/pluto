import { PDFDocument } from "pdf-lib";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  buildReceiptPdf,
  groupByClaim,
  indexCsv,
  packName,
  pdfText,
  zipName,
  type ReceiptLine,
} from "./receipt-pack";
import { extOf, slug } from "@/lib/receipt-names";

const line = (over: Partial<ReceiptLine> = {}): ReceiptLine => ({
  itemId: "11111111-1111-1111-1111-111111111111",
  claimId: "22222222-2222-2222-2222-222222222222",
  documentNo: "PRC-0004",
  claimNo: "RC-0012",
  claimTitle: "Delhi trip",
  status: "approved",
  user: "Asha",
  date: "2026-12-01",
  description: "Taxi to airport",
  category: "Travel",
  amount: 450,
  approved: 400,
  path: "cld:image:pluto/receipts/2222/1111.jpg",
  submittedAt: "2026-12-02T10:00:00Z",
  reviewedAt: "2026-12-03T10:00:00Z",
  ...over,
});

describe("receipt pack helpers", () => {
  it("groups by claim and sorts lines by date", () => {
    const g = groupByClaim([
      line({ itemId: "a", date: "2026-12-05" }),
      line({ itemId: "b", claimId: "c2", documentNo: "RC-0001" }),
      line({ itemId: "c", date: "2026-12-01" }),
    ]);
    expect(g.map((x) => x.documentNo)).toEqual(["PRC-0004", "RC-0001"]);
    expect(g[0]!.lines.map((l) => l.itemId)).toEqual(["c", "a"]);
  });
  it("names files by document number", () => {
    expect(extOf("cld:raw:pluto/x.PDF")).toBe("pdf");
    expect(slug("Taxi — to Airport!!")).toBe("taxi-to-airport");
    expect(zipName(line(), 1)).toBe("PRC-0004/02-taxi-to-airport.jpg");
    expect(packName([line()])).toBe("receipts-PRC-0004");
  });
  it("keeps PDF text in Latin-1", () => {
    expect(pdfText("₹450 – café 🚕")).toBe("Rs. 450 - café ?");
  });
  it("writes a CSV index", () => {
    const csv = indexCsv([line({ description: 'Taxi, "airport"' })]);
    expect(csv.split("\n")[1]).toContain('"Taxi, ""airport"""');
    expect(csv.split("\n")[1]).toContain("PRC-0004/01-taxi-airport.jpg");
  });
});

describe("buildReceiptPdf", () => {
  afterEach(() => vi.restoreAllMocks());

  it("adds a cover sheet and stamps each receipt; reports missing ones", async () => {
    const src = await PDFDocument.create();
    src.addPage([300, 400]);
    const pdfBytes = await src.save();
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(pdfBytes as BlobPart, { headers: { "content-type": "application/pdf" } }),
      ),
    );
    const res = await buildReceiptPdf(
      [line({ itemId: "a", path: "cld:raw:pluto/receipts/x/a.pdf" }), line({ itemId: "b" })],
      { sign: async () => new Map([["a", "https://x/a.pdf"]]) },
    );
    const out = await PDFDocument.load(res.bytes);
    expect(out.getPageCount()).toBe(2); // cover + the PDF receipt
    expect(res.missing.map((m) => m.itemId)).toEqual(["b"]);
    vi.unstubAllGlobals();
  });
});
