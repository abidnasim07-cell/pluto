import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { KeyRound, ShieldPlus, SlidersHorizontal, UserMinus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import {
  EmptyState,
  ListSurface,
  PageHeader,
  RibbonAction,
  RibbonSeparator,
} from "@/components/bc/page";
import { AdminRightsDialog } from "@/components/admin-rights-dialog";
import { ListPageSkeleton, TableSkeleton } from "@/components/skeletons";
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
import { RIGHTS, cleanRights, type Right } from "@/lib/rights";

const NO_RIGHTS_DENIED: Right[] = [];

export const Route = createFileRoute("/admin/admins")({
  head: () => ({ meta: [{ title: "Admins — Pluto" }] }),
  component: Admins,
});

interface AdminRow {
  id: string;
  full_name: string | null;
  email: string | null;
  role: AppRole;
  denied: Right[];
}

type DialogKind = "add" | "reset" | "remove" | null;

/** Only the super admin can open this page: it creates admins, resets their passwords and removes them. */
function Admins() {
  const { isSuperAdmin, loading, userId, disabledFeatures } = useAuth();
  const [setupId, setSetupId] = useState<string | null>(null);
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
      return ((p.data ?? []) as Array<Omit<AdminRow, "role">>)
        .filter((u) => roles.has(u.id))
        .map<AdminRow>((u) => ({
          ...u,
          role: roles.get(u.id) as AppRole,
          denied: denied.get(u.id) ?? [],
        }));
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

  if (loading) return <ListPageSkeleton />;
  if (!isSuperAdmin) return <p className="p-6 text-sm">Only the super admin can open this page.</p>;

  const rows = q.data ?? [];
  const sel = rows.find((u) => u.id === selectedId);
  const setupRow = rows.find((u) => u.id === setupId);
  const canChange = !!sel && sel.role === "admin" && sel.id !== userId;
  const canReset = !!sel && (sel.id === userId || sel.role === "admin");

  return (
    <>
      <PageHeader title="Admins">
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
        <RibbonSeparator />
        <RibbonAction
          icon={SlidersHorizontal}
          disabled={!sel}
          title={sel ? undefined : "Select an admin in the list first"}
          onClick={() => sel && setSetupId(sel.id)}
        >
          Rights
        </RibbonAction>
      </PageHeader>
      <ListSurface>
        {q.isLoading ? (
          <TableSkeleton />
        ) : rows.length === 0 ? (
          <EmptyState>No admins yet.</EmptyState>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Login email</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Rights</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((u) => (
                <TableRow
                  key={u.id}
                  className="cursor-pointer"
                  data-state={u.id === selectedId ? "selected" : undefined}
                  title="Open this admin's setup"
                  onClick={() => {
                    setSelectedId(u.id);
                    setSetupId(u.id);
                  }}
                >
                  <TableCell>{u.full_name ?? "—"}</TableCell>
                  <TableCell>{u.email}</TableCell>
                  <TableCell>
                    <Badge variant="secondary" className="rounded-sm">
                      {u.role === "super_admin" ? "Super admin" : "Admin"}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {u.role === "super_admin" || u.denied.length === 0
                      ? "All rights"
                      : `${RIGHTS.length - u.denied.length} of ${RIGHTS.length} rights`}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </ListSurface>
      <AdminRightsDialog
        admin={
          setupRow
            ? {
                id: setupRow.id,
                name: setupRow.full_name || setupRow.email || "Admin",
                isSuper: setupRow.role === "super_admin",
              }
            : null
        }
        denied={setupRow?.denied ?? NO_RIGHTS_DENIED}
        disabledFeatures={disabledFeatures}
        onClose={() => setSetupId(null)}
      />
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
                  ? ""
                  : dialog === "reset"
                    ? sel?.id === userId
                      ? "Choose a new password for your own account."
                      : `New password for ${sel?.full_name ?? "this admin"}.`
                    : `${sel?.full_name ?? "This admin"} will no longer be able to sign in.`}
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
