import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { KeyRound, ShieldPlus, UserMinus } from "lucide-react";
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
import { db, errMsg, type AppRole } from "@/lib/reimbursement";

export const Route = createFileRoute("/admin/admins")({
  head: () => ({ meta: [{ title: "Admins — Pluto" }] }),
  component: Admins,
});

interface AdminRow {
  id: string;
  full_name: string | null;
  email: string | null;
  role: AppRole;
}

type DialogKind = "add" | "reset" | "remove" | null;

/** Only the super admin can open this page: it creates admins, resets their passwords and removes them. */
function Admins() {
  const { isSuperAdmin, loading, userId } = useAuth();
  const qc = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<DialogKind>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const q = useQuery({
    queryKey: ["admin", "admins"],
    enabled: isSuperAdmin,
    queryFn: async () => {
      const [p, r] = await Promise.all([
        db.from("profiles").select("id, full_name, email").order("created_at"),
        db.from("user_roles").select("user_id, role").in("role", ["admin", "super_admin"]),
      ]);
      if (p.error) throw p.error;
      if (r.error) throw r.error;
      const roles = new Map(
        ((r.data ?? []) as Array<{ user_id: string; role: AppRole }>).map((x) => [
          x.user_id,
          x.role,
        ]),
      );
      return ((p.data ?? []) as Array<Omit<AdminRow, "role">>)
        .filter((u) => roles.has(u.id))
        .map<AdminRow>((u) => ({ ...u, role: roles.get(u.id) as AppRole }));
    },
  });

  const manage = useMutation({
    mutationFn: async (body: Record<string, string>) => {
      // Changing your own password needs no edge function: you are already signed in.
      if (body["action"] === "reset_password" && body["user_id"] === userId) {
        const { error: selfErr } = await db.auth.updateUser({ password: body["password"] ?? "" });
        if (selfErr) throw selfErr;
        return;
      }
      const { error } = await db.functions.invoke("manage-admin", { body });
      if (error) {
        const ctx = (error as { context?: Response }).context;
        const detail = ctx
          ? ((await ctx.json().catch(() => null)) as { error?: string } | null)
          : null;
        throw new Error(detail?.error ?? error.message);
      }
    },
    onSuccess: (_res, vars) => {
      void qc.invalidateQueries({ queryKey: ["admin", "admins"] });
      toast.success(
        vars["action"] === "create"
          ? "Admin created. Share the email and password with them."
          : vars["action"] === "delete"
            ? "Admin removed"
            : "Password changed",
      );
      if (vars["action"] === "delete") setSelectedId(null);
      setDialog(null);
      setName("");
      setEmail("");
      setPassword("");
    },
    onError: (e) => toast.error(errMsg(e)),
  });

  if (loading) return null;
  if (!isSuperAdmin) return <p className="p-6 text-sm">Only the super admin can open this page.</p>;

  const rows = q.data ?? [];
  const sel = rows.find((u) => u.id === selectedId);
  const canChange = !!sel && sel.role === "admin" && sel.id !== userId;
  const canReset = !!sel && (sel.id === userId || sel.role === "admin");

  return (
    <>
      <PageHeader title="Admins" subtitle="Create admins, reset their passwords and remove them">
        <RibbonAction icon={ShieldPlus} tone="primary" onClick={() => setDialog("add")}>
          Add admin
        </RibbonAction>
        <RibbonAction
          icon={KeyRound}
          disabled={!canReset}
          title={canReset ? undefined : "Select an admin in the list first"}
          onClick={() => setDialog("reset")}
        >
          Reset password
        </RibbonAction>
        <RibbonSeparator />
        <RibbonAction
          icon={UserMinus}
          tone="danger"
          disabled={!canChange}
          title={canChange ? undefined : "Select an admin (not yourself) first"}
          onClick={() => setDialog("remove")}
        >
          Remove admin
        </RibbonAction>
      </PageHeader>
      <ListSurface>
        {rows.length === 0 ? (
          <EmptyState>{q.isLoading ? "Loading…" : "No admins yet."}</EmptyState>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Login email</TableHead>
                <TableHead>Role</TableHead>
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
                  <TableCell>
                    <Badge variant="secondary" className="rounded-sm">
                      {u.role === "super_admin" ? "Super admin" : "Admin"}
                    </Badge>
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
                manage.mutate({ action: "create", full_name: name, email, password });
              else if (dialog === "reset" && sel)
                manage.mutate({ action: "reset_password", user_id: sel.id, password });
              else if (dialog === "remove" && sel)
                manage.mutate({ action: "delete", user_id: sel.id });
            }}
            className="space-y-4"
          >
            <DialogHeader>
              <DialogTitle>
                {dialog === "add"
                  ? "Add admin"
                  : dialog === "reset"
                    ? "Reset password"
                    : "Remove admin"}
              </DialogTitle>
              <DialogDescription>
                {dialog === "add"
                  ? "An admin signs in with this email and password and can approve claims, record payments and see reports. Admin accounts are separate from employee accounts."
                  : dialog === "reset"
                    ? sel?.id === userId
                      ? "Choose a new password for your own account."
                      : `New password for ${sel?.full_name ?? "this admin"}.`
                    : `${sel?.full_name ?? "This admin"} will no longer be able to sign in. Claims they approved keep their name.`}
              </DialogDescription>
            </DialogHeader>
            {dialog === "add" && (
              <>
                <div className="space-y-2">
                  <Label htmlFor="adm-name">Full name</Label>
                  <Input
                    id="adm-name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="adm-email">Email</Label>
                  <Input
                    id="adm-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    autoCapitalize="none"
                    required
                  />
                </div>
              </>
            )}
            {dialog !== "remove" && (
              <div className="space-y-2">
                <Label htmlFor="adm-pass">Password</Label>
                <Input
                  id="adm-pass"
                  type="text"
                  autoComplete="off"
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </div>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialog(null)}>
                Cancel
              </Button>
              <Button
                type="submit"
                variant={dialog === "remove" ? "destructive" : "default"}
                disabled={manage.isPending}
              >
                {manage.isPending
                  ? "Please wait…"
                  : dialog === "add"
                    ? "Create admin"
                    : dialog === "reset"
                      ? "Change password"
                      : "Remove admin"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
