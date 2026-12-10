import { zipSync } from "fflate";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";

import { fetchReceiptFile, isCloudinaryPath, isCloudinaryPdf } from "@/lib/receipts";
import { STATUS_LABEL, db, type ClaimStatus } from "@/lib/reimbursement";
import { orgDay } from "@/lib/dates";

/** One receipt with everything needed to print it under its document numbers. */
export interface ReceiptLine {
  itemId: string;
  claimId: string;
  /** PRC once posted, otherwise RC. */
  documentNo: string;
  claimNo: string;
  claimTitle: string;
  status: ClaimStatus;
  user: string;
  date: string;
  description: string;
  /** Vendor or platform the spend was made through; empty when not given. */
  source?: string;
  category: string;
  amount: number;
  approved: number | null;
  path: string;
  submittedAt: string | null;
  reviewedAt: string | null;
}

export interface ReceiptGroup {
  claimId: string;
  documentNo: string;
  lines: ReceiptLine[];
}

/** Groups receipts by claim, keeping the order they came in, lines by date. */
export function groupByClaim(lines: ReceiptLine[]): ReceiptGroup[] {
  const map = new Map<string, ReceiptGroup>();
  for (const l of lines) {
    const g = map.get(l.claimId) ?? { claimId: l.claimId, documentNo: l.documentNo, lines: [] };
    g.lines.push(l);
    map.set(l.claimId, g);
  }
  for (const g of map.values()) g.lines.sort((a, b) => a.date.localeCompare(b.date));
  return [...map.values()];
}

/** Lower-case file-safe name part. */
export function slug(s: string, max = 40): string {
  return (
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, max)
      .replace(/-+$/g, "") || "receipt"
  );
}

/** Extension of a stored receipt path ("cld:image:pluto/...jpg" → "jpg"). */
export function extOf(path: string): string {
  const m = /\.([a-z0-9]+)$/i.exec(path);
  return (m?.[1] ?? "bin").toLowerCase();
}

/** File name inside a ZIP: one folder per document, numbered lines. */
export function zipName(l: ReceiptLine, index: number): string {
  return `${l.documentNo}/${String(index + 1).padStart(2, "0")}-${slug(l.description)}.${extOf(l.path)}`;
}

/** The standard PDF fonts only know Latin-1: swap the rupee sign and drop anything else unknown. */
export function pdfText(s: string): string {
  return s
    .replace(/₹/g, "Rs. ")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/[^\x20-\x7e\xa0-\xff]/gu, "?");
}

const money = (n: number) =>
  "Rs. " + n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const day = (v: string | null) =>
  v
    ? new Date(v.length === 10 ? `${v}T00:00:00` : v).toLocaleDateString("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      })
    : "-";

/** CSV index of the receipts in a pack. */
export function indexCsv(lines: ReceiptLine[]): string {
  const esc = (v: string | number | null) => {
    const s = v === null ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const head = [
    "Document no.",
    "Claim no.",
    "User",
    "Date",
    "Description",
    "Source",
    "Category",
    "Amount",
    "Approved",
    "Status",
    "File",
  ];
  const rows = groupByClaim(lines).flatMap((g) =>
    g.lines.map((l, i) =>
      [
        l.documentNo,
        l.claimNo,
        l.user,
        l.date,
        l.description,
        l.source ?? "",
        l.category,
        l.amount.toFixed(2),
        l.approved === null ? "" : l.approved.toFixed(2),
        STATUS_LABEL[l.status],
        zipName(l, i),
      ]
        .map(esc)
        .join(","),
    ),
  );
  return [head.join(","), ...rows].join("\n");
}

// ---- Fetching receipts -------------------------------------------------------------------------

/** Short-lived links for many receipts at once. Needs the "Receipts and print" right.
 * Cloudinary PDFs get no link: Cloudinary won't deliver them directly, see fetchReceiptFile. */
export async function signReceipts(lines: ReceiptLine[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const cloud = lines.filter((l) => isCloudinaryPath(l.path) && !isCloudinaryPdf(l.path));
  for (let i = 0; i < cloud.length; i += 100) {
    const chunk = cloud.slice(i, i + 100);
    const { data, error } = await db.functions.invoke("receipt-media", {
      body: {
        action: "sign-urls",
        items: chunk.map((l) => ({ id: l.itemId, claimId: l.claimId, path: l.path })),
      },
    });
    if (error) throw new Error(error.message || "Could not open the receipts");
    if (data && typeof data === "object" && "error" in data)
      throw new Error(String((data as { error: unknown }).error));
    for (const [id, url] of Object.entries((data as { urls: Record<string, string> }).urls ?? {}))
      out.set(id, url);
  }
  // Older receipts kept in Supabase storage.
  for (const l of lines.filter((x) => !isCloudinaryPath(x.path))) {
    const { data } = await db.storage.from("receipts").createSignedUrl(l.path, 300);
    if (data) out.set(l.itemId, data.signedUrl);
  }
  return out;
}

interface Fetched {
  line: ReceiptLine;
  bytes: Uint8Array | null;
  type: string;
}

type Signer = (lines: ReceiptLine[]) => Promise<Map<string, string>>;

async function fetchAll(
  lines: ReceiptLine[],
  onProgress?: (done: number, total: number) => void,
  sign: Signer = signReceipts,
): Promise<Fetched[]> {
  const urls = await sign(lines);
  const out: Fetched[] = new Array(lines.length);
  let done = 0;
  let next = 0;
  const worker = async () => {
    while (next < lines.length) {
      const i = next++;
      const line = lines[i]!;
      const url = urls.get(line.itemId);
      let bytes: Uint8Array | null = null;
      let type = "";
      try {
        if (url) {
          const res = await fetch(url);
          if (res.ok) {
            type = res.headers.get("content-type") ?? "";
            bytes = new Uint8Array(await res.arrayBuffer());
          }
        } else if (isCloudinaryPdf(line.path)) {
          const blob = await fetchReceiptFile(line.claimId, line.path);
          type = blob.type;
          bytes = new Uint8Array(await blob.arrayBuffer());
        }
      } catch {
        /* counted as missing below */
      }
      out[i] = { line, bytes, type };
      onProgress?.(++done, lines.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, lines.length) }, worker));
  return out;
}

// ---- PDF ---------------------------------------------------------------------------------------

const A4: [number, number] = [595.28, 841.89];
const M = 40;

function kindOf(f: Fetched): "pdf" | "jpg" | "png" | "other" {
  const ext = extOf(f.line.path);
  const b = f.bytes;
  if (b && b[0] === 0x25 && b[1] === 0x50) return "pdf";
  if (b && b[0] === 0xff && b[1] === 0xd8) return "jpg";
  if (b && b[0] === 0x89 && b[1] === 0x50) return "png";
  if (f.type.includes("pdf") || ext === "pdf") return "pdf";
  return "other";
}

/** Turns any image the browser can read (webp, gif, heic on Safari...) into a JPEG. */
async function toJpeg(bytes: Uint8Array): Promise<Uint8Array | null> {
  try {
    const bmp = await createImageBitmap(new Blob([bytes as BlobPart]));
    const c = document.createElement("canvas");
    c.width = bmp.width;
    c.height = bmp.height;
    const ctx = c.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(bmp, 0, 0);
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.9));
    return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
  } catch {
    return null;
  }
}

function stamp(page: PDFPage, font: PDFFont, bold: PDFFont, l: ReceiptLine, n: string) {
  const { width, height } = page.getSize();
  page.drawRectangle({ x: 0, y: height - 26, width, height: 26, color: rgb(0.98, 0.76, 0.12) });
  page.drawText(pdfText(`${l.documentNo}  ·  ${n}`), {
    x: 12,
    y: height - 17,
    size: 9,
    font: bold,
  });
  const right = pdfText(
    `${l.user}  ·  ${day(l.date)}  ·  ${money(l.approved ?? l.amount)}  ·  ${l.description}${l.source ? `  ·  ${l.source}` : ""}`,
  ).slice(0, 110);
  page.drawText(right, {
    x: Math.max(160, width - 12 - font.widthOfTextAtSize(right, 8)),
    y: height - 17,
    size: 8,
    font,
  });
}

function coverPage(pdf: PDFDocument, font: PDFFont, bold: PDFFont, g: ReceiptGroup) {
  const page = pdf.addPage(A4);
  const [w, h] = A4;
  const first = g.lines[0]!;
  let y = h - M;
  page.drawRectangle({ x: 0, y: h - 70, width: w, height: 70, color: rgb(0.98, 0.76, 0.12) });
  page.drawText("Pluto", { x: M, y: h - 32, size: 11, font: bold });
  page.drawText("Receipts cover sheet", { x: M, y: h - 50, size: 18, font: bold });
  page.drawText(pdfText(g.documentNo), {
    x: w - M - bold.widthOfTextAtSize(pdfText(g.documentNo), 18),
    y: h - 50,
    size: 18,
    font: bold,
  });
  y = h - 100;
  const field = (label: string, value: string, x: number) => {
    page.drawText(label, { x, y, size: 8, font, color: rgb(0.4, 0.4, 0.4) });
    page.drawText(pdfText(value).slice(0, 48), { x, y: y - 13, size: 10, font: bold });
  };
  field("Document no.", g.documentNo, M);
  field("Claim no.", first.claimNo, M + 130);
  field("Status", STATUS_LABEL[first.status], M + 260);
  field("User", first.user, M + 390);
  y -= 36;
  field("Title", first.claimTitle, M);
  field("Submitted", day(first.submittedAt), M + 260);
  field("Reviewed", day(first.reviewedAt), M + 390);
  y -= 44;

  const cols = [M, M + 22, M + 92, M + 250, M + 340, M + 410, M + 470];
  const heads = ["#", "Date", "Description", "Source", "Category", "Claimed", "Approved"];
  page.drawRectangle({
    x: M - 4,
    y: y - 5,
    width: w - 2 * M + 8,
    height: 18,
    color: rgb(0.95, 0.95, 0.95),
  });
  heads.forEach((t, i) => page.drawText(t, { x: cols[i]!, y, size: 8, font: bold }));
  y -= 18;
  let claimed = 0;
  let approved = 0;
  g.lines.forEach((l, i) => {
    if (y < M + 40) return;
    claimed += l.amount;
    approved += l.approved ?? l.amount;
    const cells = [
      String(i + 1),
      day(l.date),
      pdfText(l.description).slice(0, 30),
      pdfText(l.source ?? "").slice(0, 16) || "-",
      pdfText(l.category).slice(0, 13),
      money(l.amount),
      l.approved === null ? "-" : money(l.approved),
    ];
    cells.forEach((t, c) => page.drawText(t, { x: cols[c]!, y, size: 8.5, font }));
    y -= 15;
  });
  y -= 6;
  page.drawLine({ start: { x: M, y: y + 10 }, end: { x: w - M, y: y + 10 }, thickness: 0.5 });
  page.drawText("Total of receipts in this pack", { x: cols[2]!, y: y - 2, size: 9, font: bold });
  page.drawText(money(claimed), { x: cols[5]!, y: y - 2, size: 9, font: bold });
  page.drawText(money(approved), { x: cols[6]!, y: y - 2, size: 9, font: bold });
  page.drawText(
    pdfText(`Printed ${new Date().toLocaleString("en-GB")} · ${g.lines.length} receipt(s) follow`),
    { x: M, y: M - 10, size: 8, font, color: rgb(0.4, 0.4, 0.4) },
  );
}

export interface PackResult {
  bytes: Uint8Array;
  missing: ReceiptLine[];
}

/** One PDF: per claim a cover sheet, then each receipt on its own page(s), stamped with its numbers. */
export async function buildReceiptPdf(
  lines: ReceiptLine[],
  opts: {
    cover?: boolean;
    onProgress?: (done: number, total: number) => void;
    /** Only for tests: where the receipt links come from. */
    sign?: Signer;
  } = {},
): Promise<PackResult> {
  const groups = groupByClaim(lines);
  const ordered = groups.flatMap((g) => g.lines);
  const fetched = await fetchAll(ordered, opts.onProgress, opts.sign);
  const byId = new Map(fetched.map((f) => [f.line.itemId, f]));
  const pdf = await PDFDocument.create();
  pdf.setTitle(groups.length === 1 ? `Receipts ${groups[0]!.documentNo}` : "Receipts");
  pdf.setCreator("Pluto");
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const missing: ReceiptLine[] = [];

  for (const g of groups) {
    if (opts.cover !== false) coverPage(pdf, font, bold, g);
    for (const [i, l] of g.lines.entries()) {
      const f = byId.get(l.itemId);
      const label = `line ${i + 1} of ${g.lines.length}`;
      if (!f?.bytes) {
        missing.push(l);
        continue;
      }
      const kind = kindOf(f);
      try {
        if (kind === "pdf") {
          const src = await PDFDocument.load(f.bytes, { ignoreEncryption: true });
          const pages = await pdf.copyPages(src, src.getPageIndices());
          for (const p of pages) {
            pdf.addPage(p);
            stamp(p, font, bold, l, label);
          }
          continue;
        }
        const jpg = kind === "jpg" ? f.bytes : kind === "png" ? null : await toJpeg(f.bytes);
        const img = jpg ? await pdf.embedJpg(jpg) : await pdf.embedPng(f.bytes);
        const page = pdf.addPage(A4);
        const [w, h] = A4;
        const boxW = w - 2 * M;
        const boxH = h - 2 * M - 26;
        const scale = Math.min(boxW / img.width, boxH / img.height, 1.5);
        const iw = img.width * scale;
        const ih = img.height * scale;
        page.drawImage(img, { x: (w - iw) / 2, y: M + (boxH - ih) / 2, width: iw, height: ih });
        stamp(page, font, bold, l, label);
      } catch {
        missing.push(l);
      }
    }
  }
  if (pdf.getPageCount() === 0) pdf.addPage(A4);
  return { bytes: await pdf.save(), missing };
}

/** ZIP of the original files, one folder per document, with an index.csv. */
export async function buildReceiptZip(
  lines: ReceiptLine[],
  onProgress?: (done: number, total: number) => void,
): Promise<PackResult> {
  const groups = groupByClaim(lines);
  const ordered = groups.flatMap((g) => g.lines);
  const fetched = await fetchAll(ordered, onProgress);
  const files: Record<string, Uint8Array> = {};
  const missing: ReceiptLine[] = [];
  for (const g of groups) {
    g.lines.forEach((l, i) => {
      const f = fetched.find((x) => x.line.itemId === l.itemId);
      if (f?.bytes) files[zipName(l, i)] = f.bytes;
      else missing.push(l);
    });
  }
  files["index.csv"] = new TextEncoder().encode(indexCsv(ordered));
  return { bytes: zipSync(files, { level: 0 }), missing };
}

// ---- Output ------------------------------------------------------------------------------------

export function saveBytes(bytes: Uint8Array, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Prints a PDF: a hidden frame on desktop; phones open it in a new tab to print from there. */
export function printPdf(bytes: Uint8Array) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" }));
  const phone = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  if (phone) {
    window.open(url, "_blank", "noopener");
    setTimeout(() => URL.revokeObjectURL(url), 120_000);
    return;
  }
  const frame = document.createElement("iframe");
  frame.style.position = "fixed";
  frame.style.right = "0";
  frame.style.bottom = "0";
  frame.style.width = "0";
  frame.style.height = "0";
  frame.style.border = "0";
  frame.src = url;
  frame.onload = () => {
    try {
      frame.contentWindow?.focus();
      frame.contentWindow?.print();
    } catch {
      window.open(url, "_blank", "noopener");
    }
    setTimeout(() => {
      frame.remove();
      URL.revokeObjectURL(url);
    }, 120_000);
  };
  document.body.appendChild(frame);
}

/** "receipts-PRC-0004" or "receipts-12-items-2026-12-09". */
export function packName(lines: ReceiptLine[]): string {
  const groups = groupByClaim(lines);
  const today = orgDay();
  return groups.length === 1
    ? `receipts-${groups[0]!.documentNo}`
    : `receipts-${lines.length}-items-${today}`;
}
