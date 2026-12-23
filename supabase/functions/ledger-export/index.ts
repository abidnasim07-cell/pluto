// Read-only feed of the Pluto Ledger for Excel (Power Query "From Web") and similar tools.
//
// GET /functions/v1/ledger-export
//   Header   Authorization: Bearer plx_...   (a token made with create_ledger_export_token)
//   Query    format=csv (default) | json
//            reversed=all (default) | no (hide reversed entries and their reversal lines) | yes
//            from=YYYY-MM-DD, to=YYYY-MM-DD   (expense date)
//            fy=2026-27                       (financial year, April to March)
//            since_entry=N                    (only entries numbered above N: the ledger is append-only,
//                                              so a client can keep what it has and fetch just the new ones)
// The token opens the ledger of one organisation only, and nothing else. Deployed without the
// sign-in check of the platform (the token is the key); only a hash of it is stored.
import { createClient } from "npm:@supabase/supabase-js@2";

const COLUMNS: Array<[string, string]> = [
  ["expense_date", "Expense Date"],
  ["fy", "FY"],
  ["month", "Month"],
  ["document_no", "Document No."],
  ["type_label", "Type"],
  ["description", "Description"],
  ["category", "Category"],
  ["sources", "Source"],
  ["employee", "User"],
  ["created_by", "Created By"],
  ["reference", "Reference"],
  ["amount", "Amount"],
  ["submitted_at", "Submission Date"],
  ["approved_at", "Approval Date"],
  ["entry_no", "Entry No."],
  ["reversed", "Reversed"],
  ["claim_title", "Claim"],
  ["bill_status", "Bill"],
  ["bills", "Bills"],
  ["claimed_amount", "Claimed Amount"],
  ["claim_approved_amount", "Claim Approved Amount"],
  ["cut_reason", "Cut Reason"],
  ["claim_link", "Claim Link"],
];
// Where a claim (and its bills) opens. The bills sit behind the Pluto sign-in, so the link is safe to share.
const APP_URL = "https://cloudpluto.vercel.app";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
const reply = (body: string, status: number, type = "application/json") =>
  new Response(body, { status, headers: { ...headers, "Content-Type": type } });
const fail = (status: number, message: string) => reply(JSON.stringify({ error: message }), status);

async function sha256Hex(text: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const cell = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
// Amounts and the entry number are written as plain numbers so Excel reads them as numbers.
const NUMERIC = new Set(["amount", "entry_no"]);
// Amounts that are blank (not a claim) stay blank instead of becoming 0.
const NUMERIC_OR_BLANK = new Set(["claimed_amount", "claim_approved_amount"]);

Deno.serve(async (req) => {
  if (req.method !== "GET") return fail(405, "Method not allowed");

  const token = /^Bearer\s+(plx_[0-9a-f]{48})$/i.exec(req.headers.get("Authorization") ?? "")?.[1];
  if (!token) return fail(401, "A ledger export token is needed");

  const db = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    {
      auth: { persistSession: false },
    },
  );
  const { data: key } = await db
    .from("ledger_export_tokens")
    .select("id, org_id")
    .eq("token_hash", await sha256Hex(token))
    .is("revoked_at", null)
    .maybeSingle();
  if (!key) return fail(401, "This token is not valid");
  void db
    .from("ledger_export_tokens")
    .update({ last_used_at: new Date().toISOString() })
    .eq("id", key.id)
    .then(() => undefined);

  const url = new URL(req.url);
  const reversed = url.searchParams.get("reversed") ?? "all";
  const from = url.searchParams.get("from");
  const to = url.searchParams.get("to");
  const format = url.searchParams.get("format") ?? "csv";
  const fy = url.searchParams.get("fy");
  const sinceRaw = url.searchParams.get("since_entry");
  const since = sinceRaw === null ? null : Number(sinceRaw);
  if (!["all", "no", "yes"].includes(reversed) || !["csv", "json"].includes(format))
    return fail(400, "Unknown option");
  if ((from && !DATE.test(from)) || (to && !DATE.test(to)))
    return fail(400, "Dates are YYYY-MM-DD");
  if (fy && !/^\d{4}-\d{2}$/.test(fy)) return fail(400, "FY looks like 2026-27");
  if (since !== null && (!Number.isInteger(since) || since < 0))
    return fail(400, "since_entry is a whole number");

  const rows: Array<Record<string, unknown>> = [];
  for (let start = 0; ; start += 1000) {
    let q = db.from("pluto_ledger").select("*").eq("org_id", key.org_id);
    if (reversed === "no") q = q.eq("reversed", false);
    if (reversed === "yes") q = q.eq("reversed", true);
    if (from) q = q.gte("expense_date", from);
    if (to) q = q.lte("expense_date", to);
    if (fy) q = q.eq("fy", fy);
    if (since !== null) q = q.gt("entry_no", since);
    const { data, error } = await q
      .order("entry_no", { ascending: true })
      .range(start, start + 999);
    if (error) return fail(500, "Could not read the ledger");
    rows.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }

  // Derived columns: bills as "with bill/lines", and the link that opens the claim in Pluto.
  for (const r of rows) {
    r.bills = r.items_count == null ? "" : `${r.bills_count ?? 0}/${r.items_count}`;
    r.claim_link = r.claim_id ? `${APP_URL}/admin/claims/${r.claim_id}` : "";
  }

  if (format === "json") return reply(JSON.stringify(rows), 200);
  const lines = [
    COLUMNS.map(([, head]) => cell(head)).join(","),
    ...rows.map((r) =>
      COLUMNS.map(([k]) =>
        k === "reversed"
          ? cell(r[k] ? "Yes" : "No")
          : NUMERIC.has(k)
            ? String(Number(r[k] ?? 0))
            : NUMERIC_OR_BLANK.has(k)
              ? r[k] == null
                ? ""
                : String(Number(r[k]))
              : cell(r[k]),
      ).join(","),
    ),
  ];
  return reply(lines.join("\r\n"), 200, "text/csv; charset=utf-8");
});
