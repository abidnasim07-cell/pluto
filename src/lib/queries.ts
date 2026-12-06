import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";

import { db, errMsg, type Category, type Claim } from "@/lib/reimbursement";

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
