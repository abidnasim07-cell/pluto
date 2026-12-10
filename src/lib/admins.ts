import { useQuery } from "@tanstack/react-query";

import { db, type AppRole } from "@/lib/reimbursement";
import { cleanRights, type Right } from "@/lib/rights";

export interface AdminRow {
  id: string;
  full_name: string | null;
  email: string | null;
  role: AppRole;
  denied: Right[];
}

/** Every admin and the super admin of the organisation, with the rights each one is denied. */
export function useAdmins(enabled: boolean) {
  return useQuery({
    queryKey: ["admin", "admins"],
    enabled,
    queryFn: async () => {
      const [p, r, ar] = await Promise.all([
        db.from("profiles").select("id, full_name, email").order("created_at"),
        db.from("user_roles").select("user_id, role").in("role", ["admin", "super_admin"]),
        db.from("admin_rights").select("user_id, denied"),
      ]);
      if (p.error) throw p.error;
      if (r.error) throw r.error;
      if (ar.error) throw ar.error;
      const denied = new Map(
        ((ar.data ?? []) as Array<{ user_id: string; denied: string[] }>).map((x) => [
          x.user_id,
          cleanRights(x.denied),
        ]),
      );
      const roles = new Map(
        ((r.data ?? []) as Array<{ user_id: string; role: AppRole }>).map((x) => [
          x.user_id,
          x.role,
        ]),
      );
      return ((p.data ?? []) as Array<Omit<AdminRow, "role" | "denied">>)
        .filter((u) => roles.has(u.id))
        .map<AdminRow>((u) => ({
          ...u,
          role: roles.get(u.id) as AppRole,
          denied: denied.get(u.id) ?? [],
        }));
    },
  });
}

/** Calls the manage-admin edge function (create, reset_password, delete) and surfaces its error. */
export async function manageAdmin(body: Record<string, string>): Promise<void> {
  const { error } = await db.functions.invoke("manage-admin", { body });
  if (error) {
    const ctx = (error as { context?: Response }).context;
    const detail = ctx ? ((await ctx.json().catch(() => null)) as { error?: string } | null) : null;
    throw new Error(detail?.error ?? error.message);
  }
}
