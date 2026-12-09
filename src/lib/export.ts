/** Small client-side export helpers: CSV that opens cleanly in Excel, and print-to-PDF. */

import { orgDay } from "@/lib/dates";

/** Quote a cell. Cells starting with a formula character are prefixed so spreadsheets do not run them. */
export function csvCell(value: string | number | null | undefined): string {
  const v = value === null || value === undefined ? "" : String(value);
  const safe = /^[=+\-@\t\r]/.test(v) && Number.isNaN(Number(v)) ? `'${v}` : v;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function toCsv(rows: Array<Array<string | number | null | undefined>>): string {
  return rows.map((r) => r.map(csvCell).join(",")).join("\r\n");
}

/** Saves text as a file. A BOM is added so Excel reads rupee signs and other characters correctly. */
export function downloadText(
  filename: string,
  text: string,
  type = "text/csv;charset=utf-8",
): void {
  const url = URL.createObjectURL(new Blob(["﻿", text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function downloadCsv(
  name: string,
  rows: Array<Array<string | number | null | undefined>>,
): void {
  downloadText(`pluto-${name}-${orgDay()}.csv`, toCsv(rows));
}

/** Opens the browser print dialog, where "Save as PDF" is available. */
export function printPage(): void {
  window.print();
}
