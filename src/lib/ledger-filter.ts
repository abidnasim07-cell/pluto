import {
  LEDGER_TYPE_LABEL,
  createdBy,
  isReversedLine,
  type LedgerEntry,
  type LedgerType,
} from "@/lib/ledger";

/** The views of the ledger. */
export type LedgerView = "all" | LedgerType | "reversal";

/** Text fields a person can filter on ("Filter list by"). */
export const TEXT_FILTERS = [
  { key: "documentNo", label: "Document no." },
  { key: "description", label: "Description" },
  { key: "category", label: "Category" },
  { key: "sources", label: "Source" },
  { key: "createdBy", label: "Created by" },
  { key: "reference", label: "Reference" },
] as const;
export type TextFilterKey = (typeof TEXT_FILTERS)[number]["key"];

/** True for an entry that was reversed and for the reversal line itself. */
export const isReversedEntry = (e: LedgerEntry): boolean => isReversedLine(e);

/** The Reversed filter: "no" hides reversed and reversal entries, "yes" shows only them, blank shows all. */
export type ReversedFilter = "" | "yes" | "no";

export interface LedgerFilters {
  view: LedgerView;
  reversed: ReversedFilter;
  /** Free text over every text column ("Find entries"). */
  find: string;
  /** Expense date range, YYYY-MM-DD. Blank means open. */
  from: string;
  to: string;
  /** Amount range on the size of the amount (sign ignored). Blank means open. */
  amountMin: string;
  amountMax: string;
  text: Partial<Record<TextFilterKey, string>>;
}

export const EMPTY_FILTERS: LedgerFilters = {
  view: "all",
  reversed: "",
  find: "",
  from: "",
  to: "",
  amountMin: "",
  amountMax: "",
  text: {},
};

/** What the ledger opens with: reversed and reversal entries are hidden. */
export const DEFAULT_FILTERS: LedgerFilters = { ...EMPTY_FILTERS, reversed: "no" };

/** The Reversals view is made of reversed entries, so the default must not hide them. */
export const withView = (f: LedgerFilters, view: LedgerView): LedgerFilters => ({
  ...f,
  view,
  reversed: view === "reversal" && f.reversed === "no" ? "" : f.reversed,
});

const fieldValue = (e: LedgerEntry, k: TextFilterKey): string =>
  k === "createdBy" ? createdBy(e) : (e[k] ?? "");

/**
 * A text filter holds one or more terms separated by "|" (either one matches). A term that starts
 * with "=" must match the whole value, like Business Central; any other term matches part of it.
 */
export function matchesText(value: string, filter: string): boolean {
  const terms = filter
    .split("|")
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);
  if (terms.length === 0) return true;
  const v = value.toLowerCase();
  return terms.some((t) => (t.startsWith("=") ? v === t.slice(1).trim() : v.includes(t)));
}

const num = (s: string): number | null => {
  if (!s.trim()) return null;
  const n = Number(s.replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
};

/** How many filters are set, not counting the view. The ribbon shows it. */
export function activeFilterCount(f: LedgerFilters): number {
  return (
    Number(f.reversed !== "") +
    Number(Boolean(f.find.trim())) +
    Number(Boolean(f.from)) +
    Number(Boolean(f.to)) +
    Number(num(f.amountMin) !== null) +
    Number(num(f.amountMax) !== null) +
    Object.values(f.text).filter((v) => v && v.trim()).length
  );
}

export function filterLedger(entries: LedgerEntry[], f: LedgerFilters): LedgerEntry[] {
  const find = f.find.trim().toLowerCase();
  const min = num(f.amountMin);
  const max = num(f.amountMax);
  return entries.filter((e) => {
    if (f.view === "reversal" ? !e.reversal : f.view !== "all" && e.type !== f.view) return false;
    if (f.reversed === "no" && isReversedEntry(e)) return false;
    if (f.reversed === "yes" && !isReversedEntry(e)) return false;
    const day = e.date.slice(0, 10);
    if (f.from && day < f.from) return false;
    if (f.to && day > f.to) return false;
    const size = Math.abs(e.debit - e.credit);
    if (min !== null && size < min) return false;
    if (max !== null && size > max) return false;
    for (const [k, v] of Object.entries(f.text)) {
      if (v && !matchesText(fieldValue(e, k as TextFilterKey), v)) return false;
    }
    if (!find) return true;
    return [
      e.description,
      e.category,
      e.sources,
      e.employee,
      e.documentNo,
      e.reference ?? "",
      createdBy(e),
    ].some((s) => s.toLowerCase().includes(find));
  });
}

export type SortKey =
  | "date"
  | "documentNo"
  | "type"
  | "reversed"
  | "description"
  | "category"
  | "sources"
  | "employee"
  | "createdBy"
  | "reference"
  | "amount"
  | "submittedAt"
  | "approvedAt"
  | "entryNo";
export type SortDir = "asc" | "desc";

const sortValue = (e: LedgerEntry, k: SortKey): string | number => {
  switch (k) {
    case "date":
      return e.date.slice(0, 10);
    case "type":
      return LEDGER_TYPE_LABEL[e.type];
    case "createdBy":
      return createdBy(e);
    case "reversed":
      return isReversedEntry(e) ? "Yes" : "No";
    case "amount":
      return e.debit - e.credit;
    case "submittedAt":
      return e.submittedAt ?? "";
    case "approvedAt":
      return e.approvedAt ?? "";
    case "reference":
      return e.reference ?? "";
    case "entryNo":
      return e.entryNo;
    default:
      return e[k];
  }
};

/** Sorts a copy. Ties always fall back to the entry number, so the order is stable. */
export function sortLedger(entries: LedgerEntry[], key: SortKey, dir: SortDir): LedgerEntry[] {
  const sign = dir === "asc" ? 1 : -1;
  return [...entries].sort((a, b) => {
    const x = sortValue(a, key);
    const y = sortValue(b, key);
    const c =
      typeof x === "number" && typeof y === "number"
        ? x - y
        : String(x).localeCompare(String(y), undefined, { numeric: true, sensitivity: "base" });
    return c * sign || (a.entryNo - b.entryNo) * sign;
  });
}
