import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { UserPlus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import {
  Avatar,
  ConfirmDialog,
  EmptyState,
  FindBox,
  ListPage,
  ListSurface,
  PageHeader,
  PageNote,
  RibbonAction,
  RowAction,
  pageWidth,
} from "@/components/bc/page";
import { ListPageSkeleton, TableSkeleton } from "@/components/skeletons";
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
import { NoAccess } from "@/components/no-access";
import { useAuth } from "@/lib/auth";
import { db, errMsg, type AppRole, type Profile } from "@/lib/reimbursement";

type Emp = Profile & { deactivated_at?: string | null };

export const Route = createFileRoute("/admin/employees")({
  head: () => ({ meta: [{ title: "Users — Pluto" }] }),
  component: Users,
});

type UserRow = Emp & { roles: AppRole[] };

function Users() {
  const { isAdmin, loading, orgCode, can, featureOn } = useAuth();
  const qc = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<"add" | "reset" | "deactivate" | null>(null);
  const [filter, setFilter] = useState("");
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
          ? `Created ${res.login_id}. Share the login ID and password with the user.`
          : vars["action"] === "deactivate"
            ? "User deactivated. They can no longer sign in."
            : vars["action"] === "reactivate"
              ? "User reactivated"
              : "Password changed",
      );
      setDialog(null);
      setName("");
      setUsername("");
      setPassword("");
    },
    onError: (e) => toast.error(errMsg(e)),
  });

  if (loading) return <ListPageSkeleton />;
  if (!isAdmin) return <PageNote>Only admins can open this page.</PageNote>;
  if (!can("users")) return <NoAccess right="users" featureOn={featureOn} />;

  // admin side accounts live on the Admins page; this list is employees only
  const rows = (q.data ?? []).filter((u) => u.roles.includes("employee"));
  const sel = rows.find((u) => u.id === selectedId);
  const loginId = (u: UserRow) => (u.username ? `${u.username}@${orgCode}` : (u.email ?? ""));
  const words = filter.trim().toLowerCase();
  const shown = rows.filter((u) =>
    `${u.full_name ?? ""} ${loginId(u)}`.toLowerCase().includes(words),
  );
  const openFor = (u: UserRow, what: "reset" | "deactivate") => {
    setSelectedId(u.id);
    setPassword("");
    setDialog(what);
  };

  return (
    <ListPage>
      <PageHeader title="Users">
        <RibbonAction
          icon={UserPlus}
          tone="primary"
          onClick={() => {
            setPassword("");
            setDialog("add");
          }}
        >
          New user
        </RibbonAction>
      </PageHeader>
      <div className={`${pageWidth} shrink-0 pt-3`}>
        <FindBox label="Find a user" value={filter} onChange={setFilter} />
      </div>
      <ListSurface>
        {q.isLoading ? (
          <TableSkeleton />
        ) : rows.length === 0 ? (
          <EmptyState>No users yet.</EmptyState>
        ) : shown.length === 0 ? (
          <EmptyState>No user matches.</EmptyState>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Login ID</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((u) => {
                const who = u.full_name ?? loginId(u);
                return (
                  <TableRow key={u.id}>
                    <TableCell>
                      <span className="flex items-center gap-3 font-medium">
                        <Avatar name={who} />
                        {u.full_name ?? "—"}
                      </span>
                    </TableCell>
                    <TableCell>{loginId(u)}</TableCell>
                    <TableCell className={u.deactivated_at ? "text-muted-foreground" : ""}>
                      {u.deactivated_at ? "Deactivated" : "Active"}
                    </TableCell>
                    <TableCell className="py-1 text-right whitespace-nowrap">
                      {u.username && (
                        <RowAction
                          label={`Reset password for ${who}`}
                          onClick={() => openFor(u, "reset")}
                        >
                          Reset password
                        </RowAction>
                      )}
                      {u.deactivated_at ? (
                        <RowAction
                          label={`Reactivate ${who}`}
                          disabled={manage.isPending}
                          onClick={() => manage.mutate({ action: "reactivate", user_id: u.id })}
                        >
                          Reactivate
                        </RowAction>
                      ) : (
                        <RowAction
                          label={`Deactivate ${who}`}
                          tone="danger"
                          disabled={manage.isPending}
                          onClick={() => openFor(u, "deactivate")}
                        >
                          Deactivate
                        </RowAction>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </ListSurface>
      <ConfirmDialog
        open={dialog === "deactivate" && !!sel}
        onOpenChange={(o) => !o && setDialog(null)}
        title={`Deactivate ${sel?.full_name ?? "this user"}?`}
        description="They will not be able to sign in. Their claims stay."
        confirmLabel="Deactivate"
        busy={manage.isPending}
        onConfirm={() => sel && manage.mutate({ action: "deactivate", user_id: sel.id })}
      />
      <Dialog
        open={dialog === "add" || dialog === "reset"}
        onOpenChange={(o) => !o && setDialog(null)}
      >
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
              <DialogTitle>{dialog === "add" ? "New user" : "Reset password"}</DialogTitle>
              <DialogDescription>
                {dialog === "add"
                  ? "Share the login ID and password with them."
                  : `New password for ${sel?.full_name ?? "this user"}.`}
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
    </ListPage>
  );
}
