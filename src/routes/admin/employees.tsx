import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { ShieldCheck, ShieldOff, UserCheck, UserMinus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import {
  EmptyState,
  ListSurface,
  PageHeader,
  RibbonAction,
  RibbonSeparator,
} from "@/components/bc/page";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useAuth } from "@/lib/auth";
import { db, errMsg, type AppRole, type Profile } from "@/lib/reimbursement";

export const Route = createFileRoute("/admin/employees")({
  head: () => ({ meta: [{ title: "Users — Pluto" }] }),
  component: Users,
});

type UserRow = Profile & { roles: AppRole[] };

function Users() {
  const { isAdmin, loading } = useAuth();
  const qc = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const q = useQuery({
    queryKey: ["admin", "users"],
    enabled: isAdmin,
    queryFn: async () => {
      const [p, r] = await Promise.all([
        db.from("profiles").select("id, full_name, email, department").order("created_at"),
        db.from("user_roles").select("user_id, role"),
      ]);
      if (p.error) throw p.error;
      if (r.error) throw r.error;
      const roles = new Map<string, AppRole[]>();
      for (const row of (r.data ?? []) as Array<{ user_id: string; role: AppRole }>) {
        roles.set(row.user_id, [...(roles.get(row.user_id) ?? []), row.role]);
      }
      return ((p.data ?? []) as Profile[]).map<UserRow>((u) => ({
        ...u,
        roles: roles.get(u.id) ?? [],
      }));
    },
  });

  const setRole = useMutation({
    mutationFn: async (a: { userId: string; role: AppRole; enabled: boolean }) => {
      const { error } = await db.rpc("set_user_role", {
        p_user_id: a.userId,
        p_role: a.role,
        p_enabled: a.enabled,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Role updated");
      void qc.invalidateQueries({ queryKey: ["admin", "users"] });
    },
    onError: (e) => toast.error(errMsg(e)),
  });

  if (loading) return null;
  if (!isAdmin) return <p className="p-6 text-sm">Only admins can open this page.</p>;

  const rows = q.data ?? [];
  const sel = rows.find((u) => u.id === selectedId);
  const act = (role: AppRole, enabled: boolean) =>
    sel && setRole.mutate({ userId: sel.id, role, enabled });

  return (
    <>
      <PageHeader title="Users" subtitle="Select a user to change what they can do">
        <RibbonAction
          icon={UserCheck}
          disabled={!sel || sel.roles.includes("approver") || setRole.isPending}
          onClick={() => act("approver", true)}
        >
          Make approver
        </RibbonAction>
        <RibbonAction
          icon={UserMinus}
          disabled={!sel || !sel.roles.includes("approver") || setRole.isPending}
          onClick={() => act("approver", false)}
        >
          Remove approver
        </RibbonAction>
        <RibbonSeparator />
        <RibbonAction
          icon={ShieldCheck}
          disabled={!sel || sel.roles.includes("admin") || setRole.isPending}
          onClick={() => act("admin", true)}
        >
          Make admin
        </RibbonAction>
        <RibbonAction
          icon={ShieldOff}
          tone="danger"
          disabled={!sel || !sel.roles.includes("admin") || setRole.isPending}
          onClick={() => act("admin", false)}
        >
          Remove admin
        </RibbonAction>
      </PageHeader>
      <ListSurface>
        {rows.length === 0 ? (
          <EmptyState>{q.isLoading ? "Loading…" : "No users yet."}</EmptyState>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Email</TableHead>
                <TableHead>Roles</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((u) => (
                <TableRow
                  key={u.id}
                  className="cursor-pointer"
                  data-state={u.id === selectedId ? "selected" : undefined}
                  onClick={() => setSelectedId(u.id)}
                >
                  <TableCell>{u.full_name ?? "—"}</TableCell>
                  <TableCell>{u.email}</TableCell>
                  <TableCell className="space-x-1">
                    {u.roles.map((r) => (
                      <Badge key={r} variant="secondary" className="rounded-sm capitalize">
                        {r}
                      </Badge>
                    ))}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </ListSurface>
    </>
  );
}
