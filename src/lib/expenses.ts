import { db } from "@/lib/reimbursement";

/** The employee's open draft claim; one is created when there is none. */
export async function ensureDraftClaim(userId: string): Promise<string> {
  const existing = await db
    .from("claims")
    .select("id")
    .eq("user_id", userId)
    .eq("status", "draft")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (existing.error) throw existing.error;
  const id = (existing.data as { id: string } | null)?.id;
  if (id) return id;
  const title = `Expenses – ${new Date().toLocaleDateString("en-IN", { month: "short", year: "numeric" })}`;
  const created = await db.from("claims").insert({ title }).select("id").single();
  if (created.error) throw created.error;
  return (created.data as { id: string }).id;
}
