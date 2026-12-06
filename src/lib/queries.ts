import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";

import type { LedgerPayment } from "@/lib/ledger";
import { db, errMsg, personName, type Category, type Claim } from "@/lib/reimbursement";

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
        .order("submitted_at", { ascending: true });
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
        .in("status", ["approved", "rejected", "paid"])
        .eq("auto_approved", false)
        .order("reviewed_at", { ascending: false })
        .limit(50);
      if (error) throw error;
      return (data ?? []) as Claim[];
    },
  });
}

export function useCategories(includeInactive = false) {
  return useQuery({
    queryKey: ["categories", includeInactive],
    queryFn: async () => {
      let q = db.from("expense_categories").select("*").order("name");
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
export function useEmployeePayments(enabled: boolean) {
  return useQuery({
    queryKey: ["payments"],
    enabled,
    queryFn: async () => {
      const { data, error } = await db
        .from("employee_payments")
        .select(
          "id, payment_number, employee_id, amount, paid_on, reference, note, created_at, employee:profiles!employee_payments_employee_id_fkey(full_name, email), poster:profiles!employee_payments_created_by_fkey(full_name, email)",
        )
        .order("created_at", { ascending: true });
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
