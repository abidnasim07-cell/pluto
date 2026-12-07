/** Reads a receipt photo in the browser (no server, no API key) and guesses amount, date and shop. */

export interface ReceiptGuess {
  amount: number | null;
  /** YYYY-MM-DD */
  date: string | null;
  vendor: string | null;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const TOTAL_WORDS =
  /(grand\s*total|net\s*(amount|payable)|amount\s*(due|payable|paid)|total\s*(amount|due|payable|inr|rs)?|balance\s*due|bill\s*amount|\btotal\b|\bpayable\b|\bpaid\b)/i;
const SKIP_WORDS =
  /(sub\s*total|subtotal|gst|cgst|sgst|igst|tax|discount|change|cash\s*tendered|round)/i;

function toNumber(raw: string): number | null {
  const n = Number(raw.replace(/[,\s]/g, ""));
  return Number.isFinite(n) && n > 0 && n < 10_000_000 ? Math.round(n * 100) / 100 : null;
}

/** Money-looking numbers on a line: 1,250.00  450  ₹ 99.5 (long digit runs such as phone numbers are ignored). */
function moneyIn(line: string): number[] {
  const out: number[] = [];
  const re =
    /(?:₹|rs\.?|inr)?\s*(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d{1,7}(?:\.\d{1,2})?)(?!\d)/gi;
  for (const m of line.matchAll(re)) {
    const raw = m[1] ?? "";
    if (!raw.includes(".") && !raw.includes(",") && raw.length > 6) continue;
    const n = toNumber(raw);
    if (n !== null) out.push(n);
  }
  return out;
}

export function guessAmount(text: string): number | null {
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  // 1) a line that says total / amount due: take the last one (the grand total comes last)
  let labelled: number | null = null;
  for (const line of lines) {
    if (!TOTAL_WORDS.test(line) || SKIP_WORDS.test(line)) continue;
    const nums = moneyIn(line);
    if (nums.length > 0) labelled = nums[nums.length - 1] ?? labelled;
  }
  if (labelled !== null) return labelled;
  // 2) otherwise the largest amount that has decimals
  const withDecimals = lines
    .filter((l) => !SKIP_WORDS.test(l))
    .flatMap((l) => [...l.matchAll(/\d[\d,]*\.\d{2}(?!\d)/g)].map((m) => toNumber(m[0])))
    .filter((n): n is number => n !== null);
  return withDecimals.length > 0 ? Math.max(...withDecimals) : null;
}

function iso(y: number, m: number, d: number): string | null {
  const full = y < 100 ? 2000 + y : y;
  const dt = new Date(full, m - 1, d);
  if (dt.getFullYear() !== full || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
  return `${full}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export function guessDate(text: string, now: Date = new Date()): string | null {
  const found: string[] = [];
  for (const m of text.matchAll(/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})\b/g)) {
    const v = iso(Number(m[3]), Number(m[2]), Number(m[1])); // Indian receipts are day first
    if (v) found.push(v);
  }
  for (const m of text.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) {
    const v = iso(Number(m[1]), Number(m[2]), Number(m[3]));
    if (v) found.push(v);
  }
  for (const m of text.matchAll(/\b(\d{1,2})[\s-]([A-Za-z]{3})[a-z]*[\s,-]+(\d{4}|\d{2})\b/g)) {
    const mon = MONTHS.indexOf((m[2] ?? "").toLowerCase());
    if (mon === -1) continue;
    const v = iso(Number(m[3]), mon + 1, Number(m[1]));
    if (v) found.push(v);
  }
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const oldest = `${now.getFullYear() - 2}-01-01`;
  return found.find((d) => d <= today && d >= oldest) ?? null;
}

export function guessVendor(text: string): string | null {
  for (const raw of text.split(/\r?\n/).slice(0, 8)) {
    const line = raw
      .replace(/[^\p{L}\p{N} &'.-]/gu, " ")
      .replace(/\s+/g, " ")
      .trim();
    const letters = (line.match(/\p{L}/gu) ?? []).length;
    if (letters < 3 || letters < line.length / 2) continue;
    if (/^(tax invoice|invoice|bill|receipt|cash memo|gstin|gst|ph|tel|phone)\b/i.test(line))
      continue;
    return line.length > 40 ? line.slice(0, 40).trim() : line;
  }
  return null;
}

export function parseReceiptText(text: string, now: Date = new Date()): ReceiptGuess {
  return { amount: guessAmount(text), date: guessDate(text, now), vendor: guessVendor(text) };
}

/**
 * Runs OCR on an image. The engine (about 2 MB of code and language data) is fetched on first use
 * only, so it costs nothing until someone actually attaches a receipt.
 */
export async function readReceipt(image: Blob): Promise<ReceiptGuess> {
  const { createWorker } = await import("tesseract.js");
  const worker = await createWorker("eng");
  try {
    const { data } = await worker.recognize(image);
    return parseReceiptText(data.text);
  } finally {
    await worker.terminate();
  }
}
