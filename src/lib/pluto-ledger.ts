import { keepPreviousData, useQuery } from "@tanstack/react-query";

import { toCsv } from "@/lib/export";
import { db } from "@/lib/reimbursement";

/**
 * Pluto Ledger (Ledger 2): one row of the database view `pluto_ledger`. Everything on the row, the
 * Entry No., posting date, document no., description, category, source, user, created by, debit,
 * credit and dates, is worked out in the database. This file only asks for rows and shows them.
 */
export interface PlutoLedgerRow {
  org_id: string;
  entry_no: number;
  posting_date: string;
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
}

export type PlutoSortKey =
  | "posting_date"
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
  | "reversed";

export interface PlutoLedgerFilters {
  type: "" | PlutoLedgerRow["type"];
  /** "no" hides reversed entries and their reversal lines; blank shows everything. */
  reversed: "" | "no" | "yes";
  from: string;
  to: string;
  employee: string;
  find: string;
}

export const DEFAULT_PLUTO_FILTERS: PlutoLedgerFilters = {
  type: "",
  reversed: "no",
  from: "",
  to: "",
  employee: "",
  find: "",
};

export const PLUTO_PAGE = 200;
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
  if (f.from) r = r.gte("posting_date", f.from);
  if (f.to) r = r.lte("posting_date", f.to);
  if (f.employee) r = r.eq("employee_id", f.employee);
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

/** The rows that match, newest first by default; `total` counts all matches, not just those loaded. */
export function usePlutoLedger(
  enabled: boolean,
  filters: PlutoLedgerFilters,
  sort: { key: PlutoSortKey; dir: "asc" | "desc" },
  limit: number,
) {
  return useQuery({
    queryKey: ["admin", "pluto-ledger", filters, sort, limit],
    enabled,
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const q = applySort(
        applyFilters(db.from("pluto_ledger").select("*", { count: "exact" }), filters),
        sort,
      ).range(0, limit - 1);
      const { data, error, count } = await q;
      if (error) throw error;
      return { rows: (data ?? []) as PlutoLedgerRow[], total: count ?? 0 };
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
  "Posting Date",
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
];

/** All rows that match the filters and sort (not just the loaded page), as CSV text for Excel. */
export async function plutoLedgerCsv(
  filters: PlutoLedgerFilters,
  sort: { key: PlutoSortKey; dir: "asc" | "desc" },
): Promise<string> {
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
  return toCsv([
    CSV_HEAD,
    ...all.map((r) => [
      r.posting_date,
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
    ]),
  ]);
}
