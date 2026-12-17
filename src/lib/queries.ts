import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";

import type {
  LedgerAdjustment,
  LedgerApproval,
  LedgerLine,
  LedgerRevision,
  LedgerReversal,
  LedgerSource,
  LedgerPayment,
  LedgerVendorPayment,
} from "@/lib/ledger";
import type { ReportItem } from "@/lib/report";
import {
  db,
  docRef,
  errMsg,
  personName,
  type Category,
  type Claim,
  type ClaimRevision,
} from "@/lib/reimbursement";

const WITH_CLAIMANT = "*, profiles!claims_user_id_fkey(full_name, email)";

export function useMyClaims(userId: string | null) {
  return useQuery({
    queryKey: ["claims", "mine", userId],
    enabled: !!userId,
    queryFn: async () => {
      const { data, error } = await db
        .from("claims")
        .select("*")
        .eq("user_id", userId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as Claim[];
    },
  });
}

export function useAllClaims(enabled: boolean) {
  return useQuery({
    queryKey: ["claims", "all"],
    enabled,
    queryFn: async () => {
      const { data, error } = await db
        .from("claims")
        .select(WITH_CLAIMANT)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as Claim[];
    },
  });
}

export function usePendingApprovals(enabled: boolean) {
  return useQuery({
    queryKey: ["approvals", "pending"],
    enabled,
    queryFn: async () => {
      const { data, error } = await db
        .from("claims")
        .select(WITH_CLAIMANT)
        .eq("status", "submitted")
        .order("submitted_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as Claim[];
    },
  });
}

export function useReviewedClaims(enabled: boolean) {
  return useQuery({
    queryKey: ["approvals", "reviewed"],
    enabled,
    queryFn: async () => {
      const { data, error } = await db
        .from("claims")
        .select(WITH_CLAIMANT)
        .in("status", ["approved", "rejected"])
        .eq("auto_approved", false)
        .order("reviewed_at", { ascending: false })
        .limit(50);
      if (error) throw error;
      return (data ?? []) as Claim[];
    },
  });
}

/** Categories for pickers and lists. Archived ones only come back with includeArchived. */
export function useCategories(includeInactive = false, includeArchived = false) {
  return useQuery({
    queryKey: ["categories", includeInactive, includeArchived],
    queryFn: async () => {
      // Archived categories never show in a picker; old lines still read their name.
      let q = db.from("expense_categories").select("*").order("name");
      if (!includeArchived) q = q.is("deleted_at", null);
      if (!includeInactive) q = q.eq("is_active", true);
      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []) as Category[];
    },
  });
}

export function useCreateClaim() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const { data, error } = await db
        .from("claims")
        .insert({ title: "New expense claim" })
        .select("id")
        .single();
      if (error) throw error;
      return (data as { id: string }).id;
    },
    onSuccess: (id) => {
      void qc.invalidateQueries({ queryKey: ["claims"] });
      void navigate({ to: "/app/claims/$id", params: { id } });
    },
    onError: (e) => toast.error(errMsg(e)),
  });
}

interface PaymentRow {
  id: string;
  payment_number: number;
  employee_id: string;
  amount: number;
  paid_on: string;
  reference: string | null;
  note: string | null;
  created_at: string;
  employee: { full_name: string | null; email: string | null } | null;
  poster: { full_name: string | null; email: string | null } | null;
}

/** Payments made to employees (admins see the whole organisation). */
/** Reversed rows are left out unless `includeReversed` (the ledger shows both lines). */
export function useEmployeePayments(enabled: boolean, includeReversed = false) {
  return useQuery({
    queryKey: ["payments", includeReversed],
    enabled,
    queryFn: async () => {
      let query = db
        .from("employee_payments")
        .select(
          "id, payment_number, employee_id, amount, paid_on, reference, note, created_at, employee:profiles!employee_payments_employee_id_fkey(full_name, email), poster:profiles!employee_payments_created_by_fkey(full_name, email)",
        )
        .order("created_at", { ascending: false });
      if (!includeReversed) query = query.is("reversed_at", null);
      const { data, error } = await query;
      if (error) throw error;
      return ((data ?? []) as unknown as PaymentRow[]).map<LedgerPayment>((r) => ({
        id: r.id,
        payment_number: r.payment_number,
        created_at: r.created_at,
        paid_on: r.paid_on,
        actor: personName(r.poster),
        employee_id: r.employee_id,
        employee: personName(r.employee),
        amount: Number(r.amount),
        reference: r.reference,
        note: r.note,
      }));
    },
  });
}

interface AdjustmentRow {
  id: string;
  adjustment_number: number;
  from_user: string;
  to_user: string;
  amount: number;
  adjusted_on: string;
  note: string | null;
  created_at: string;
  from_p: { full_name: string | null; email: string | null } | null;
  to_p: { full_name: string | null; email: string | null } | null;
  poster: { full_name: string | null; email: string | null } | null;
}

interface ApprovalRow {
  id: string;
  claim_id: string;
  created_at: string;
  profiles: { full_name: string | null; email: string | null } | null;
  claims:
    | (Claim & {
        claim_items?: Array<{
          expense_date: string;
          source?: string | null;
          expense_categories: { name: string } | null;
        }> | null;
      })
    | null;
}

/** Every approval of a claim, with its expense dates and categories: the debit side of the ledger. */
export function useLedgerApprovals(enabled: boolean) {
  return useQuery({
    queryKey: ["admin", "ledger"],
    enabled,
    queryFn: async () => {
      const { data, error } = await db
        .from("claim_events")
        .select(
          "id, claim_id, created_at, profiles!claim_events_actor_id_fkey(full_name, email), claims(claim_number, posted_number, title, total_amount, approved_amount, user_id, auto_approved, submitted_at, claim_items(expense_date, source, expense_categories(name)), profiles!claims_user_id_fkey(full_name, email))",
        )
        .eq("to_status", "approved")
        .order("created_at", { ascending: true });
      if (error) throw error;
      return ((data ?? []) as unknown as ApprovalRow[])
        .filter((r) => r.claims)
        .map<LedgerApproval>((r) => ({
          id: r.id,
          created_at: r.created_at,
          actor: personName(r.profiles),
          claim_id: r.claim_id,
          claim_number: r.claims!.claim_number,
          posted_number: r.claims!.posted_number ?? null,
          title: r.claims!.title,
          employee_id: r.claims!.user_id,
          employee: personName(r.claims!.profiles),
          // The ledger posts what was approved (less than claimed when lines were cut).
          amount: Number(r.claims!.approved_amount ?? r.claims!.total_amount),
          claimed: Number(r.claims!.total_amount),
          auto_approved: !!r.claims!.auto_approved,
          submitted_at: r.claims!.submitted_at,
          expense_date:
            (r.claims!.claim_items ?? [])
              .map((i) => i.expense_date)
              .sort()
              .at(-1) ?? null,
          categories: (r.claims!.claim_items ?? []).map(
            (i) => i.expense_categories?.name ?? "Uncategorised",
          ),
          sources: (r.claims!.claim_items ?? []).map((i) => i.source ?? ""),
        }));
    },
  });
}

interface RevisionRow {
  id: string;
  claim_id: string;
  old_total: number;
  new_total: number;
  comment: string | null;
  created_at: string;
  profiles: { full_name: string | null; email: string | null } | null;
  claims: {
    claim_number: number | null;
    posted_number: number | null;
    title: string;
    user_id: string;
    submitted_at: string | null;
    claim_items: Array<{
      expense_date: string;
      source?: string | null;
      expense_categories: { name: string } | null;
    }> | null;
    profiles: { full_name: string | null; email: string | null } | null;
  } | null;
}

/** Revisions of approved claims: extra ledger lines under the claim's same PRC number. */
export function useLedgerRevisions(enabled: boolean) {
  return useQuery({
    queryKey: ["admin", "ledger-revisions"],
    enabled,
    queryFn: async () => {
      const { data, error } = await db
        .from("claim_revisions")
        .select(
          "id, claim_id, old_total, new_total, comment, created_at, profiles!claim_revisions_created_by_fkey(full_name, email), claims(claim_number, posted_number, title, user_id, submitted_at, claim_items(expense_date, source, expense_categories(name)), profiles!claims_user_id_fkey(full_name, email))",
        )
        .order("created_at", { ascending: true });
      if (error) throw error;
      return ((data ?? []) as unknown as RevisionRow[])
        .filter((r) => r.claims)
        .map<LedgerRevision>((r) => ({
          id: r.id,
          created_at: r.created_at,
          actor: personName(r.profiles),
          claim_id: r.claim_id,
          claim_number: r.claims!.claim_number,
          posted_number: r.claims!.posted_number ?? null,
          title: r.claims!.title,
          employee_id: r.claims!.user_id,
          employee: personName(r.claims!.profiles),
          old_total: Number(r.old_total),
          new_total: Number(r.new_total),
          comment: r.comment,
          submitted_at: r.claims!.submitted_at,
          expense_date:
            (r.claims!.claim_items ?? [])
              .map((i) => i.expense_date)
              .sort()
              .at(-1) ?? null,
          categories: (r.claims!.claim_items ?? []).map(
            (i) => i.expense_categories?.name ?? "Uncategorised",
          ),
          sources: (r.claims!.claim_items ?? []).map((i) => i.source ?? ""),
        }));
    },
  });
}

/** Reversals of ledger entries (admins). */
/** Stored ledger lines: the fixed Entry No. and Reversed flag of every line. */
export function useLedgerLines(enabled: boolean) {
  return useQuery({
    queryKey: ["admin", "ledger-lines"],
    enabled,
    queryFn: async () => {
      const all: LedgerLine[] = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await db
          .from("ledger_lines")
          .select("entry_no, source_type, source_id, side, is_reversal, reversed")
          .order("entry_no", { ascending: true })
          .range(from, from + 999);
        if (error) throw error;
        all.push(...((data ?? []) as unknown as LedgerLine[]));
        if (!data || data.length < 1000) break;
      }
      return all;
    },
  });
}

export function useLedgerReversals(enabled: boolean) {
  return useQuery({
    queryKey: ["admin", "ledger-reversals"],
    enabled,
    queryFn: async () => {
      const { data, error } = await db
        .from("ledger_reversals")
        .select(
          "id, source_type, source_id, reason, created_at, profiles!ledger_reversals_created_by_fkey(full_name, email)",
        )
        .order("created_at", { ascending: true });
      if (error) throw error;
      return (
        (data ?? []) as unknown as Array<{
          id: string;
          source_type: LedgerSource;
          source_id: string;
          reason: string;
          created_at: string;
          profiles: { full_name: string | null; email: string | null } | null;
        }>
      ).map<LedgerReversal>((r) => ({
        id: r.id,
        source_type: r.source_type,
        source_id: r.source_id,
        reason: r.reason,
        created_at: r.created_at,
        actor: personName(r.profiles),
      }));
    },
  });
}

/** Revisions of one claim, oldest first, with who made them. */
export function useClaimRevisions(claimId: string) {
  return useQuery({
    queryKey: ["claim-revisions", claimId],
    queryFn: async () => {
      const { data, error } = await db
        .from("claim_revisions")
        .select("*, profiles!claim_revisions_created_by_fkey(full_name, email)")
        .eq("claim_id", claimId)
        .order("created_at", { ascending: true });
      if (error) throw error;
      return (data ?? []) as ClaimRevision[];
    },
  });
}

/** User to user adjustments. Admins see the organisation, a user sees their own. */
/** Reversed rows are left out unless `includeReversed` (the ledger shows both lines). */
export function useAdjustments(enabled: boolean, includeReversed = false) {
  return useQuery({
    queryKey: ["adjustments", includeReversed],
    enabled,
    queryFn: async () => {
      let query = db
        .from("user_adjustments")
        .select(
          "id, adjustment_number, from_user, to_user, amount, adjusted_on, note, created_at, from_p:profiles!user_adjustments_from_user_fkey(full_name, email), to_p:profiles!user_adjustments_to_user_fkey(full_name, email), poster:profiles!user_adjustments_created_by_fkey(full_name, email)",
        )
        .order("created_at", { ascending: false });
      if (!includeReversed) query = query.is("reversed_at", null);
      const { data, error } = await query;
      if (error) throw error;
      return ((data ?? []) as unknown as AdjustmentRow[]).map<LedgerAdjustment>((r) => ({
        id: r.id,
        adjustment_number: r.adjustment_number,
        created_at: r.created_at,
        adjusted_on: r.adjusted_on,
        actor: personName(r.poster),
        from_id: r.from_user,
        from: personName(r.from_p),
        to_id: r.to_user,
        to: personName(r.to_p),
        amount: Number(r.amount),
        note: r.note,
      }));
    },
  });
}

interface VendorPaymentRow {
  id: string;
  payment_number: number;
  payee: string;
  paid_on: string;
  amount: number;
  category_id: string | null;
  reference: string | null;
  note: string | null;
  created_at: string;
  expense_categories: { name: string } | null;
  poster: { full_name: string | null; email: string | null } | null;
}

/** Payments made straight to vendors. Admins only (the table is admin-only in the database). */
/** Reversed rows are left out unless `includeReversed` (the ledger shows both lines). */
export function useVendorPayments(enabled: boolean, includeReversed = false) {
  return useQuery({
    queryKey: ["vendor-payments", includeReversed],
    enabled,
    queryFn: async () => {
      let query = db
        .from("vendor_payments")
        .select(
          "id, payment_number, payee, paid_on, amount, category_id, reference, note, created_at, expense_categories(name), poster:profiles!vendor_payments_created_by_fkey(full_name, email)",
        )
        .order("created_at", { ascending: false });
      if (!includeReversed) query = query.is("reversed_at", null);
      const { data, error } = await query;
      if (error) throw error;
      return ((data ?? []) as unknown as VendorPaymentRow[]).map<LedgerVendorPayment>((r) => ({
        id: r.id,
        payment_number: r.payment_number,
        created_at: r.created_at,
        paid_on: r.paid_on,
        actor: personName(r.poster),
        payee: r.payee,
        amount: Number(r.amount),
        category_id: r.category_id,
        category: r.expense_categories?.name ?? null,
        reference: r.reference,
        note: r.note,
      }));
    },
  });
}

/** Everyone who can be paid or adjusted: the organisation's users (they have a login name). */
export function useOrgUsers(enabled: boolean) {
  return useQuery({
    queryKey: ["admin", "payable-users"],
    enabled,
    queryFn: async () => {
      const { data, error } = await db
        .from("profiles")
        .select("id, full_name, email, username")
        .not("username", "is", null);
      if (error) throw error;
      return (data ?? []) as Array<{
        id: string;
        full_name: string | null;
        email: string | null;
        username: string | null;
      }>;
    },
  });
}

/** Claims the system approved on its own because they were within the organisation limit. */
export function useAutoApprovedClaims(enabled: boolean) {
  return useQuery({
    queryKey: ["approvals", "auto"],
    enabled,
    queryFn: async () => {
      const { data, error } = await db
        .from("claims")
        .select(WITH_CLAIMANT)
        .eq("auto_approved", true)
        .order("reviewed_at", { ascending: false })
        .limit(100);
      if (error) throw error;
      return (data ?? []) as Claim[];
    },
  });
}

interface ReportRow {
  amount: number;
  approved_amount: number | null;
  cut_reason: string | null;
  description: string;
  expense_date: string;
  category_id: string | null;
  expense_categories: { name: string } | null;
  claims: {
    id: string;
    claim_number: number | null;
    posted_number: number | null;
    status: Claim["status"];
    user_id: string;
    auto_approved: boolean | null;
    submitted_at: string | null;
    reviewed_at: string | null;
    approval_reversed_at?: string | null;
    profiles: { full_name: string | null; email: string | null } | null;
  };
}

/** Every expense line of every non-draft claim in the organisation, for the reports dashboard. */
export function useReportItems(enabled: boolean) {
  return useQuery({
    queryKey: ["report", "items"],
    enabled,
    queryFn: async () => {
      const page = 1000;
      const out: ReportItem[] = [];
      for (let from = 0; from < 50_000; from += page) {
        const { data, error } = await db
          .from("claim_items")
          .select(
            "amount, approved_amount, cut_reason, description, expense_date, category_id, expense_categories(name), claims!inner(id, claim_number, posted_number, status, user_id, auto_approved, submitted_at, reviewed_at, approval_reversed_at, profiles!claims_user_id_fkey(full_name, email))",
          )
          .neq("claims.status", "draft")
          .order("expense_date", { ascending: true })
          .range(from, from + page - 1);
        if (error) throw error;
        const rows = (data ?? []) as unknown as ReportRow[];
        for (const r of rows) {
          out.push({
            amount: Number(r.amount),
            date: r.expense_date,
            categoryId: r.category_id,
            category: r.expense_categories?.name ?? "Uncategorised",
            status: r.claims.status,
            employeeId: r.claims.user_id,
            employee: personName(r.claims.profiles),
            claimId: r.claims.id,
            autoApproved: !!r.claims.auto_approved,
            submittedAt: r.claims.submitted_at,
            reviewedAt: r.claims.reviewed_at,
            approvalReversed: !!r.claims.approval_reversed_at,
            documentNo: docRef(r.claims),
            approvedAmount:
              r.claims.status === "approved"
                ? Number(r.approved_amount ?? r.amount)
                : Number(r.amount),
            cutReason: r.cut_reason,
            description: r.description,
          });
        }
        if (rows.length < page) break;
      }
      return out;
    },
  });
}
