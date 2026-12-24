import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { ShieldPlus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import {
  Avatar,
  EmptyState,
  ListPage,
  ListSurface,
  PageHeader,
  PageNote,
  RibbonAction,
} from "@/components/bc/page";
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
import { manageAdmin, useAdmins } from "@/lib/admins";
import { useAuth } from "@/lib/auth";
import { errMsg } from "@/lib/reimbursement";
import { RIGHTS } from "@/lib/rights";

export const Route = createFileRoute("/admin/admins/")({
  head: () => ({ meta: [{ title: "Admins — Pluto" }] }),
  component: Admins,
});

/**
 * Only the super admin can open this page. Clicking an admin opens their setup page (rights,
 * password reset, removal and super admin transfer).
 */
function Admins() {
  const { isSuperAdmin, loading } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const q = useAdmins(isSuperAdmin);

  const create = useMutation({
    mutationFn: () => manageAdmin({ action: "create", full_name: name, email, password }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["admin", "admins"] });
      toast.success("Admin created. Share the email and password with them.");
      setAdding(false);
      setName("");
      setEmail("");
      setPassword("");
    },
    onError: (e) => toast.error(errMsg(e)),
  });

  if (loading) return <ListPageSkeleton />;
  if (!isSuperAdmin) return <PageNote>Only the super admin can open this page.</PageNote>;

  const rows = q.data ?? [];

  return (
    <ListPage>
      <PageHeader title="Admins" subtitle="Click an admin to open their setup.">
        <RibbonAction icon={ShieldPlus} tone="primary" onClick={() => setAdding(true)}>
          Add admin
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
                  title="Open this admin's setup"
                  onClick={() => void navigate({ to: "/admin/admins/$id", params: { id: u.id } })}
                >
                  <TableCell>
                    <span className="flex items-center gap-3">
                      <Avatar name={u.full_name ?? u.email ?? ""} />
                      <Link
                        to="/admin/admins/$id"
                        params={{ id: u.id }}
                        onClick={(e) => e.stopPropagation()}
                        className="font-medium text-primary underline-offset-2 hover:underline"
                      >
                        {u.full_name ?? "—"}
                      </Link>
                    </span>
                  </TableCell>
                  <TableCell>{u.email}</TableCell>
                  <TableCell>
                    <Badge variant="secondary" className="rounded-full">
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
      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent>
          <form
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              create.mutate();
            }}
            className="space-y-4"
          >
            <DialogHeader>
              <DialogTitle>Add admin</DialogTitle>
              <DialogDescription>Share the email and password with them.</DialogDescription>
            </DialogHeader>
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
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setAdding(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={create.isPending}>
                {create.isPending ? "Please wait…" : "Create admin"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </ListPage>
  );
}
