import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { KeyRound, ShieldCheck, ShieldOff, UserCheck, UserMinus, UserPlus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import {
  EmptyState,
  ListSurface,
  PageHeader,
  RibbonAction,
  RibbonSeparator,
} from "@/components/bc/page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
  head: () => ({ meta: [{ title: "Employees — Pluto" }] }),
  component: Users,
});

type UserRow = Profile & { roles: AppRole[] };

function Users() {
  const { isAdmin, loading, orgCode } = useAuth();
  const qc = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<"add" | "reset" | null>(null);
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");

  const q = useQuery({
    queryKey: ["admin", "users"],
    enabled: isAdmin,
    queryFn: async () => {
      const [p, r] = await Promise.all([
        db
          .from("profiles")
          .select("id, full_name, email, department, username")
          .order("created_at"),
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

  const manage = useMutation({
    mutationFn: async (body: Record<string, string>) => {
      const { data, error } = await db.functions.invoke("manage-employee", { body });
      if (error) {
        // The function answers with a JSON error body; show its message when there is one.
        const ctx = (error as { context?: Response }).context;
        const detail = ctx
          ? ((await ctx.json().catch(() => null)) as { error?: string } | null)
          : null;
        throw new Error(detail?.error ?? error.message);
      }
      return data as { login_id?: string };
    },
    onSuccess: (res, vars) => {
      void qc.invalidateQueries({ queryKey: ["admin", "users"] });
      toast.success(
        vars["action"] === "create"
          ? `Created ${res.login_id}. Share the login ID and password with the employee.`
          : "Password changed",
      );
      setDialog(null);
      setName("");
      setUsername("");
      setPassword("");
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
      <PageHeader title="Employees" subtitle="Add employees and choose what they can do">
        <RibbonAction icon={UserPlus} tone="primary" onClick={() => setDialog("add")}>
          Add employee
        </RibbonAction>
        <RibbonAction icon={KeyRound} disabled={!sel?.username} onClick={() => setDialog("reset")}>
          Reset password
        </RibbonAction>
        <RibbonSeparator />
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
          <EmptyState>{q.isLoading ? "Loading…" : "No employees yet."}</EmptyState>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Login ID</TableHead>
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
                  <TableCell>{u.username ? `${u.username}@${orgCode}` : u.email}</TableCell>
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
      <Dialog open={dialog !== null} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent>
          <form
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              if (dialog === "add")
                manage.mutate({ action: "create", full_name: name, username, password });
              else if (sel) manage.mutate({ action: "reset_password", user_id: sel.id, password });
            }}
            className="space-y-4"
          >
            <DialogHeader>
              <DialogTitle>{dialog === "add" ? "Add employee" : "Reset password"}</DialogTitle>
              <DialogDescription>
                {dialog === "add"
                  ? "They sign in with the login ID and password you set here. No email or verification is needed."
                  : `New password for ${sel?.full_name ?? "this employee"}.`}
              </DialogDescription>
            </DialogHeader>
            {dialog === "add" && (
              <>
                <div className="space-y-2">
                  <Label htmlFor="emp-name">Full name</Label>
                  <Input
                    id="emp-name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="emp-user">Login ID</Label>
                  <div className="flex items-center gap-2">
                    <Input
                      id="emp-user"
                      value={username}
                      onChange={(e) => setUsername(e.target.value.toLowerCase())}
                      placeholder="abid"
                      autoCapitalize="none"
                      required
                    />
                    <span className="text-sm text-muted-foreground">@{orgCode}</span>
                  </div>
                </div>
              </>
            )}
            <div className="space-y-2">
              <Label htmlFor="emp-pass">Password</Label>
              <Input
                id="emp-pass"
                type="text"
                autoComplete="off"
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialog(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={manage.isPending}>
                {manage.isPending
                  ? "Please wait…"
                  : dialog === "add"
                    ? "Create account"
                    : "Change password"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
