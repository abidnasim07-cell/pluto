import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { KeyRound, UserCheck, UserPlus, UserX } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import { EmptyState, ListSurface, PageHeader, RibbonAction } from "@/components/bc/page";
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

type Emp = Profile & { deactivated_at?: string | null };

export const Route = createFileRoute("/admin/employees")({
  head: () => ({ meta: [{ title: "Employees — Pluto" }] }),
  component: Users,
});

type UserRow = Emp & { roles: AppRole[] };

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
          .select("id, full_name, email, department, username, deactivated_at")
          .order("created_at"),
        db.from("user_roles").select("user_id, role"),
      ]);
      if (p.error) throw p.error;
      if (r.error) throw r.error;
      const roles = new Map<string, AppRole[]>();
      for (const row of (r.data ?? []) as Array<{ user_id: string; role: AppRole }>) {
        roles.set(row.user_id, [...(roles.get(row.user_id) ?? []), row.role]);
      }
      return ((p.data ?? []) as Emp[]).map<UserRow>((u) => ({
        ...u,
        roles: roles.get(u.id) ?? [],
      }));
    },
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
          : vars["action"] === "deactivate"
            ? "Employee deactivated. They can no longer sign in."
            : vars["action"] === "reactivate"
              ? "Employee reactivated"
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

  // admin side accounts live on the Admins page; this list is employees only
  const rows = (q.data ?? []).filter((u) => u.roles.includes("employee"));
  const sel = rows.find((u) => u.id === selectedId);

  return (
    <>
      <PageHeader title="Employees" subtitle="Add employees, reset passwords, deactivate leavers">
        <RibbonAction icon={UserPlus} tone="primary" onClick={() => setDialog("add")}>
          Add employee
        </RibbonAction>
        <RibbonAction
          icon={KeyRound}
          disabled={!sel?.username}
          title={sel?.username ? undefined : "Select an employee in the list first"}
          onClick={() => setDialog("reset")}
        >
          Reset password
        </RibbonAction>
        {sel?.deactivated_at ? (
          <RibbonAction
            icon={UserCheck}
            disabled={manage.isPending}
            onClick={() => manage.mutate({ action: "reactivate", user_id: sel.id })}
          >
            Reactivate
          </RibbonAction>
        ) : (
          <RibbonAction
            icon={UserX}
            disabled={!sel || manage.isPending}
            onClick={() => {
              if (
                sel &&
                window.confirm(
                  `Deactivate ${sel.full_name ?? "this employee"}? They will not be able to sign in. Their claims stay.`,
                )
              )
                manage.mutate({ action: "deactivate", user_id: sel.id });
            }}
          >
            Deactivate
          </RibbonAction>
        )}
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
                <TableHead>Status</TableHead>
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
                  <TableCell>{u.deactivated_at ? "Deactivated" : "Active"}</TableCell>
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
                minLength={8}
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
