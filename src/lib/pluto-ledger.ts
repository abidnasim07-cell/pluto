import { keepPreviousData, useQuery } from "@tanstack/react-query";

import { toCsv } from "@/lib/export";
import { db } from "@/lib/reimbursement";

/**
 * Pluto Ledger: one row of the database view `pluto_ledger`. Everything on the row, the
 * Entry No., expense date, document no., description, category, source, user, created by, debit,
 * credit and dates, is worked out in the database. This file only asks for rows and shows them.
 */
export interface PlutoLedgerRow {
  org_id: string;
  entry_no: number;
  expense_date: string;
  type: "approved" | "revision" | "payment" | "adjustment" | "vendor";
  type_label: string;
  document_no: string;
  claim_id: string | null;
  description: string;
  category: string;
  sources: string;
  category_id: string | null;
  employee_id: string | null;
  employee: string;
  posted_by: string;
  approved_by: string;
  created_by: string;
  reference: string | null;
  /** Signed: positive for approvals and vendor payments, negative for payments and reversals. */
  amount: number;
  submitted_at: string | null;
  approved_at: string | null;
  /** The entry was reversed, or this line is the reversal. */
  reversed: boolean;
  is_reversal: boolean;
  source_type: "approval" | "revision" | "payment" | "adjustment" | "vendor";
  source_id: string;
  side: number;
  posted_at: string;
  /** Financial year of the expense date, April to March, e.g. "2026-27". */
  fy: string;
  /** Month of the expense date, YYYY-MM. */
  month: string;
  claim_title: string;
  items_count: number | null;
  bills_count: number | null;
  /** Yes: every line of the claim has a bill, Partly: some do, No: none do, blank: not a claim. */
  bill_status: "" | "Yes" | "Partly" | "No";
  claimed_amount: number | null;
  claim_approved_amount: number | null;
  cut_reason: string;
  /** Lines with a bill out of all lines, e.g. "2/3"; blank when not a claim. */
  bills: string;
  /** Address that opens the claim in Pluto; blank when not a claim. */
  claim_link: string;
}

export type PlutoSortKey =
  | "expense_date"
  | "fy"
  | "document_no"
  | "type_label"
  | "description"
  | "category"
  | "sources"
  | "employee"
  | "created_by"
  | "reference"
  | "amount"
  | "submitted_at"
  | "approved_at"
  | "entry_no"
  | "reversed"
  | "bill_status"
  | "claimed_amount"
  | "claim_approved_amount"
  | "cut_reason";

export interface PlutoLedgerFilters {
  type: "" | PlutoLedgerRow["type"];
  /** "no" hides reversed entries and their reversal lines; blank shows everything. */
  reversed: "" | "no" | "yes";
  from: string;
  to: string;
  employee: string;
  /** Category name; a claim with several categories matches any of them. */
  category: string;
  /** Financial year such as "2026-27". */
  fy: string;
  find: string;
}

export const DEFAULT_PLUTO_FILTERS: PlutoLedgerFilters = {
  type: "",
  reversed: "",
  from: "",
  to: "",
  employee: "",
  category: "",
  fy: "",
  find: "",
};

const FIND_COLUMNS = [
  "document_no",
  "description",
  "category",
  "sources",
  "employee",
  "created_by",
  "reference",
];

type Query = ReturnType<ReturnType<typeof db.from>["select"]>;

function applyFilters(q: Query, f: PlutoLedgerFilters): Query {
  let r = q;
  if (f.type) r = r.eq("type", f.type);
  if (f.reversed === "no") r = r.eq("reversed", false);
  if (f.reversed === "yes") r = r.eq("reversed", true);
  if (f.from) r = r.gte("expense_date", f.from);
  if (f.to) r = r.lte("expense_date", f.to);
  if (f.employee) r = r.eq("employee_id", f.employee);
  if (f.category) r = r.ilike("category", `%${f.category.replace(/[%_\\]/g, "")}%`);
  if (f.fy) r = r.eq("fy", f.fy);
  // characters that mean something inside a PostgREST filter are dropped from what the person types
  const term = f.find.replace(/[,()%*\\"']/g, " ").trim();
  if (term) r = r.or(FIND_COLUMNS.map((c) => `${c}.ilike.*${term}*`).join(","));
  return r;
}

function applySort(q: Query, sort: { key: PlutoSortKey; dir: "asc" | "desc" }): Query {
  const asc = sort.dir === "asc";
  const r = q.order(sort.key, { ascending: asc, nullsFirst: false });
  return sort.key === "entry_no" ? r : r.order("entry_no", { ascending: asc });
}

/** Every row that matches, in the order asked for. The API gives at most 1000 at a time. */
async function fetchAll(
  filters: PlutoLedgerFilters,
  sort: { key: PlutoSortKey; dir: "asc" | "desc" },
): Promise<PlutoLedgerRow[]> {
  const all: PlutoLedgerRow[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await applySort(
      applyFilters(db.from("pluto_ledger").select("*"), filters),
      sort,
    ).range(from, from + 999);
    if (error) throw error;
    all.push(...((data ?? []) as PlutoLedgerRow[]));
    if (!data || data.length < 1000) break;
  }
  return all;
}

/** All entries that match the filters, newest first by default. */
export function usePlutoLedger(
  enabled: boolean,
  filters: PlutoLedgerFilters,
  sort: { key: PlutoSortKey; dir: "asc" | "desc" },
) {
  return useQuery({
    queryKey: ["admin", "pluto-ledger", filters, sort],
    enabled,
    placeholderData: keepPreviousData,
    queryFn: () => fetchAll(filters, sort),
  });
}

/**
 * Totals over every row that matches the filters (not only the loaded page): the signed net, and
 * the amount per type. Only two small columns are read, a thousand rows at a time.
 */
export function usePlutoLedgerTotals(enabled: boolean, filters: PlutoLedgerFilters) {
  return useQuery({
    queryKey: ["admin", "pluto-ledger-totals", filters],
    enabled,
    placeholderData: keepPreviousData,
    queryFn: async () => {
      let paise = 0;
      const byType: Record<string, number> = {};
      for (let from = 0; ; from += 1000) {
        const { data, error } = await applyFilters(
          db.from("pluto_ledger").select("type, amount"),
          filters,
        )
          .order("entry_no", { ascending: true })
          .range(from, from + 999);
        if (error) throw error;
        for (const r of (data ?? []) as Array<{ type: string; amount: number }>) {
          const p = Math.round(Number(r.amount) * 100);
          paise += p;
          byType[r.type] = (byType[r.type] ?? 0) + p;
        }
        if (!data || data.length < 1000) break;
      }
      const rupees = Object.fromEntries(Object.entries(byType).map(([k, v]) => [k, v / 100]));
      return { net: paise / 100, byType: rupees };
    },
  });
}

/** Every line of one document (an entry and its reversal), for the document card. */
export function usePlutoLedgerDocument(
  source: { type: PlutoLedgerRow["source_type"]; id: string } | null,
) {
  return useQuery({
    queryKey: ["admin", "pluto-ledger-doc", source?.type, source?.id],
    enabled: !!source,
    queryFn: async () => {
      const { data, error } = await db
        .from("pluto_ledger")
        .select("*")
        .eq("source_type", source!.type)
        .eq("source_id", source!.id)
        .order("entry_no", { ascending: true });
      if (error) throw error;
      return (data ?? []) as PlutoLedgerRow[];
    },
  });
}

const CSV_HEAD = [
  "Expense Date",
  "FY",
  "Month",
  "Document No.",
  "Type",
  "Description",
  "Category",
  "Source",
  "User",
  "Created By",
  "Reference",
  "Amount",
  "Submission Date",
  "Approval Date",
  "Entry No.",
  "Reversed",
  "Claim",
  "Bill",
  "Bills",
  "Claimed Amount",
  "Claim Approved Amount",
  "Cut Reason",
  "Claim Link",
];

/** All rows that match the filters and sort, as CSV text for Excel. */
export async function plutoLedgerCsv(
  filters: PlutoLedgerFilters,
  sort: { key: PlutoSortKey; dir: "asc" | "desc" },
): Promise<string> {
  const all = await fetchAll(filters, sort);
  return toCsv([
    CSV_HEAD,
    ...all.map((r) => [
      r.expense_date,
      r.fy,
      r.month,
      r.document_no,
      r.type_label,
      r.description,
      r.category,
      r.sources,
      r.employee,
      r.created_by,
      r.reference,
      r.amount,
      r.submitted_at,
      r.approved_at,
      r.entry_no,
      r.reversed ? "Yes" : "No",
      r.claim_title,
      r.bill_status,
      r.bills,
      r.claimed_amount,
      r.claim_approved_amount,
      r.cut_reason,
      r.claim_link,
    ]),
  ]);
}
