import { describe, expect, it } from "vitest";

import { csvCell, toCsv } from "@/lib/export";

describe("csv export", () => {
  it("quotes cells and escapes quotes", () => {
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell(null)).toBe('""');
    expect(csvCell(12.5)).toBe('"12.5"');
  });

  it("neutralises spreadsheet formulas but keeps negative numbers", () => {
    expect(csvCell("=SUM(A1)")).toBe('"\'=SUM(A1)"');
    expect(csvCell("@cmd")).toBe('"\'@cmd"');
    expect(csvCell(-250)).toBe('"-250"');
    expect(csvCell("-250.5")).toBe('"-250.5"');
  });

  it("joins rows with CRLF", () => {
    expect(
      toCsv([
        ["a", "b"],
        [1, 2],
      ]),
    ).toBe('"a","b"\r\n"1","2"');
  });
});
