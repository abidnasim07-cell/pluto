import { useQuery } from "@tanstack/react-query";

import type { ReceiptLine } from "@/lib/receipt-pack";
import {
  claimRef,
  db,
  docRef,
  personName,
  type Claim,
  type ClaimItem,
  type ClaimStatus,
} from "@/lib/reimbursement";

interface Row {
  id: string;
  claim_id: string;
  description: string;
  source: string | null;
  amount: number | string;
  approved_amount: number | string | null;
  expense_date: string;
  receipt_path: string;
  expense_categories: { name: string } | null;
  claims: {
    id: string;
    title: string;
    claim_number: number | null;
    posted_number: number | null;
    status: ClaimStatus;
    submitted_at: string | null;
    reviewed_at: string | null;
    approval_reversed_at: string | null;
    profiles: { full_name: string | null; email: string | null } | null;
  };
}

/**
 * What the ledger holds as approved for one line: nothing until the claim is approved, ₹0 once
 * its approval was reversed, else the line's approved amount (the full amount when not cut).
 */
export function lineApproved(
  claim: { status: ClaimStatus; approval_reversed_at?: string | null },
  item: { amount: number | string; approved_amount?: number | string | null },
): number | null {
  if (claim.status !== "approved" && claim.status !== "paid") return null;
  if (claim.approval_reversed_at) return 0;
  return Number(item.approved_amount ?? item.amount);
}

/** Every receipt attached to a submitted (non-draft) claim in the organisation. */
export function useReceiptLines(enabled: boolean) {
  return useQuery({
    queryKey: ["receipts", "all"],
    enabled,
    queryFn: async () => {
      const page = 1000;
      const out: ReceiptLine[] = [];
      for (let from = 0; from < 20_000; from += page) {
        const { data, error } = await db
          .from("claim_items")
          .select(
            "id, claim_id, description, source, amount, approved_amount, expense_date, receipt_path, expense_categories(name), claims!inner(id, title, claim_number, posted_number, status, submitted_at, reviewed_at, approval_reversed_at, profiles!claims_user_id_fkey(full_name, email))",
          )
          .not("receipt_path", "is", null)
          .neq("claims.status", "draft")
          .order("expense_date", { ascending: false })
          .range(from, from + page - 1);
        if (error) throw error;
        const rows = (data ?? []) as unknown as Row[];
        for (const r of rows) {
          out.push({
            itemId: r.id,
            claimId: r.claim_id,
            documentNo: docRef(r.claims),
            claimNo: claimRef(r.claims.claim_number),
            claimTitle: r.claims.title,
            status: r.claims.status,
            user: personName(r.claims.profiles),
            date: r.expense_date,
            description: r.description,
            source: r.source ?? "",
            category: r.expense_categories?.name ?? "Uncategorised",
            amount: Number(r.amount),
            approved: lineApproved(r.claims, r),
            path: r.receipt_path,
            submittedAt: r.claims.submitted_at,
            reviewedAt: r.claims.reviewed_at,
          });
        }
        if (rows.length < page) break;
      }
      return out;
    },
  });
}

/** The receipts of one claim, from what the claim card already loaded. */
export function claimReceiptLines(
  claim: Pick<
    Claim,
    | "id"
    | "title"
    | "claim_number"
    | "posted_number"
    | "status"
    | "submitted_at"
    | "reviewed_at"
    | "approval_reversed_at"
  > & { profiles?: { full_name: string | null; email: string | null } | null },
  items: Array<
    Pick<
      ClaimItem,
      | "id"
      | "description"
      | "source"
      | "amount"
      | "approved_amount"
      | "expense_date"
      | "receipt_path"
    > & { expense_categories?: { name: string } | null }
  >,
): ReceiptLine[] {
  return items
    .filter((i) => !!i.receipt_path)
    .map((i) => ({
      itemId: i.id,
      claimId: claim.id,
      documentNo: docRef(claim),
      claimNo: claimRef(claim.claim_number),
      claimTitle: claim.title,
      status: claim.status,
      user: personName(claim.profiles ?? null),
      date: i.expense_date,
      description: i.description,
      source: i.source ?? "",
      category: i.expense_categories?.name ?? "Uncategorised",
      amount: Number(i.amount),
      approved: lineApproved(claim, i),
      path: i.receipt_path!,
      submittedAt: claim.submitted_at,
      reviewedAt: claim.reviewed_at,
    }));
}
