import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { useAuth } from "@/lib/auth";
import { useCategories } from "@/lib/queries";
import { db, errMsg, checkSubmittable, type ClaimItem } from "@/lib/reimbursement";

const QUERY = "(max-width: 767px)";

/** True on phone-sized screens. Desktop layouts stay exactly as they were. */
export function useIsMobile(): boolean {
  const [mobile, setMobile] = useState(
    () => typeof window !== "undefined" && window.matchMedia(QUERY).matches,
  );
  useEffect(() => {
    const mq = window.matchMedia(QUERY);
    const on = () => setMobile(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return mobile;
}

export function haptic(ms = 10): void {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* not supported */
  }
}

const MAX_EDGE = 2000;

/** Decodes at a reduced size where the browser can, so a 12 to 48 megapixel photo never sits in memory in full. */
async function decodeSmall(file: Blob): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file, {
      resizeWidth: 1600,
      resizeQuality: "medium",
      imageOrientation: "from-image",
    });
  } catch {
    return await createImageBitmap(file);
  }
}

/**
 * Shrinks a phone photo before upload (long edge 2000px, JPEG) so a receipt goes up in a second.
 * PDFs and small files are returned unchanged. Big photos are decoded at a reduced size: decoding the
 * full picture is what makes some phones run out of memory and restart the browser.
 */
export async function compressImage(file: File): Promise<File> {
  if (!file.type.startsWith("image/") || file.type === "image/gif") return file;
  if (file.size < 250 * 1024) return file;
  let canvas: HTMLCanvasElement | null = null;
  try {
    const bitmap = await decodeSmall(file);
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const w = Math.round(bitmap.width * scale);
    const h = Math.round(bitmap.height * scale);
    canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(bitmap, 0, 0, w, h);
    bitmap.close?.();
    const blob = await new Promise<Blob | null>((res) => canvas!.toBlob(res, "image/jpeg", 0.8));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" });
  } catch {
    return file;
  } finally {
    if (canvas) {
      canvas.width = 0; // hands the pixel memory back right away
      canvas.height = 0;
    }
  }
}

const CAT_KEY = "pluto.recentCategories";

export function recentCategories(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(CAT_KEY) ?? "[]") as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function rememberCategory(id: string): void {
  try {
    const next = [id, ...recentCategories().filter((x) => x !== id)].slice(0, 6);
    localStorage.setItem(CAT_KEY, JSON.stringify(next));
  } catch {
    /* storage unavailable */
  }
}

export function useClaimItems(claimId: string | null | undefined) {
  return useQuery({
    queryKey: ["claim-items", claimId],
    enabled: !!claimId,
    queryFn: async () => {
      const { data, error } = await db
        .from("claim_items")
        .select("*, expense_categories(name)")
        .eq("claim_id", claimId)
        .order("expense_date", { ascending: false });
      if (error) throw error;
      return (data ?? []) as ClaimItem[];
    },
  });
}

/** Submit, withdraw or delete a claim, with the same checks the database enforces. */
export function useClaimActions(claimId: string, items: ClaimItem[] | undefined) {
  const { receiptThreshold, requiredFields } = useAuth();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["claims"] });
    void qc.invalidateQueries({ queryKey: ["claim", claimId] });
    void qc.invalidateQueries({ queryKey: ["claim-events", claimId] });
    void qc.invalidateQueries({ queryKey: ["claim-items", claimId] });
  };
  const rpc = useMutation({
    mutationFn: async (a: { fn: "submit_claim" | "reopen_claim"; done: string }) => {
      const { error } = await db.rpc(a.fn, { p_claim_id: claimId });
      if (error) throw error;
      return a.done;
    },
    onSuccess: (done) => {
      haptic(15);
      toast.success(done);
      refresh();
    },
    onError: (e) => toast.error(errMsg(e)),
  });
  const remove = useMutation({
    mutationFn: async () => {
      const { error } = await db.from("claims").delete().eq("id", claimId);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Claim deleted");
      void qc.invalidateQueries({ queryKey: ["claims"] });
      void navigate({ to: "/app/claims", replace: true });
    },
    onError: (e) => toast.error(errMsg(e)),
  });
  const cats = useCategories();
  const check = checkSubmittable(items ?? [], receiptThreshold, cats.data, requiredFields);
  return {
    check,
    busy: rpc.isPending || remove.isPending,
    submit: () => {
      if (!check.ok) {
        toast.error(check.problems[0] ?? "This claim cannot be submitted yet");
        return;
      }
      const n = items?.length ?? 0;
      rpc.mutate({
        fn: "submit_claim",
        done:
          n > 1 ? `Sent for approval as ${n} claims, one for each expense` : "Sent for approval",
      });
    },
    reopen: (done: string) => rpc.mutate({ fn: "reopen_claim", done }),
    remove: () => remove.mutate(),
  };
}

export const statusTone = {
  draft: {
    dot: "bg-slate-400",
    chip: "bg-slate-100 text-slate-600",
    ring: "bg-slate-100 text-slate-500",
  },
  submitted: {
    dot: "bg-amber-500",
    chip: "bg-amber-100 text-amber-800",
    ring: "bg-amber-100 text-amber-600",
  },
  approved: {
    dot: "bg-emerald-500",
    chip: "bg-emerald-100 text-emerald-800",
    ring: "bg-emerald-100 text-emerald-600",
  },
  rejected: { dot: "bg-red-500", chip: "bg-red-100 text-red-800", ring: "bg-red-100 text-red-600" },
  paid: { dot: "bg-sky-500", chip: "bg-sky-100 text-sky-800", ring: "bg-sky-100 text-sky-600" },
} as const;
