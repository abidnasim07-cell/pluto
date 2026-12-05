import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useAuth } from "@/lib/auth";
import {
  STATUS_LABEL,
  claimRef,
  db,
  formatDate,
  formatINR,
  personName,
  sumAmounts,
  type AppRole,
  type Category,
  type Claim,
  type ClaimStatus,
  type Profile,
} from "@/lib/reimbursement";

export const Route = createFileRoute("/_app/admin")({
  head: () => ({ meta: [{ title: "Admin — Pluto Reimbursements" }] }),
  component: AdminPage,
});

function errMsg(e: unknown): string {
  return e instanceof Error
    ? e.message
    : typeof e === "object" && e && "message" in e
      ? String((e as { message: unknown }).message)
      : "Something went wrong";
}

function AdminPage() {
  const { isAdmin, loading } = useAuth();
  if (loading) return null;
  if (!isAdmin) return <p className="text-sm">Only admins can open this page.</p>;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Admin</h1>
      <Tabs defaultValue="payments">
        <TabsList>
          <TabsTrigger value="payments">Payments</TabsTrigger>
          <TabsTrigger value="report">Report</TabsTrigger>
          <TabsTrigger value="users">Users</TabsTrigger>
          <TabsTrigger value="categories">Categories</TabsTrigger>
        </TabsList>
        <TabsContent value="payments">
          <Payments />
        </TabsContent>
        <TabsContent value="report">
          <Report />
        </TabsContent>
        <TabsContent value="users">
          <Users />
        </TabsContent>
        <TabsContent value="categories">
          <Categories />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function useAllClaims() {
  return useQuery({
    queryKey: ["claims", "all"],
    queryFn: async () => {
      const { data, error } = await db
        .from("claims")
        .select("*, profiles!claims_user_id_fkey(full_name, email)")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as Claim[];
    },
  });
}

function Payments() {
  const all = useAllClaims();
  const due = (all.data ?? []).filter((c) => c.status === "approved");
  const total = sumAmounts(due.map((c) => ({ amount: c.total_amount })));
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">
          Approved and waiting for payment · {due.length} claim{due.length === 1 ? "" : "s"} ·{" "}
          {formatINR(total)}
        </CardTitle>
      </CardHeader>
      <CardContent className="p-0">
        {due.length === 0 ? (
          <p className="px-6 pb-6 text-sm text-muted-foreground">
            No approved claims are waiting for payment.
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Claim</TableHead>
                <TableHead>Employee</TableHead>
                <TableHead>Approved</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {due.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="font-mono text-xs">{claimRef(c.claim_number)}</TableCell>
                  <TableCell>{personName(c.profiles)}</TableCell>
                  <TableCell>{formatDate(c.reviewed_at)}</TableCell>
                  <TableCell className="text-right">{formatINR(c.total_amount)}</TableCell>
                  <TableCell className="text-right">
                    <Link
                      to="/claims/$id"
                      params={{ id: c.id }}
                      className="text-sm underline underline-offset-4"
                    >
                      Open to pay
                    </Link>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}

function Report() {
  const all = useAllClaims();
  const byCategory = useQuery({
    queryKey: ["report", "by-category"],
    queryFn: async () => {
      const { data, error } = await db
        .from("claim_items")
        .select("amount, expense_categories(name), claims!inner(status)")
        .in("claims.status", ["approved", "paid"]);
      if (error) throw error;
      return (data ?? []) as unknown as Array<{
        amount: number;
        expense_categories: { name: string } | null;
      }>;
    },
  });

  const statusTotals = useMemo(() => {
    const out = new Map<ClaimStatus, { count: number; amount: number }>();
    for (const c of all.data ?? []) {
      const cur = out.get(c.status) ?? { count: 0, amount: 0 };
      out.set(c.status, {
        count: cur.count + 1,
        amount: cur.amount + Math.round(Number(c.total_amount) * 100) / 100,
      });
    }
    return out;
  }, [all.data]);

  const categoryTotals = useMemo(() => {
    const m = new Map<string, number>();
    for (const it of byCategory.data ?? []) {
      const k = it.expense_categories?.name ?? "Uncategorised";
      m.set(k, (m.get(k) ?? 0) + Math.round(Number(it.amount) * 100));
    }
    return [...m.entries()]
      .map(([name, paise]) => ({ name, amount: paise / 100 }))
      .sort((a, b) => b.amount - a.amount);
  }, [byCategory.data]);

  const statuses: ClaimStatus[] = ["draft", "submitted", "approved", "rejected", "paid"];

  function exportCsv() {
    const rows = [
      [
        "Claim",
        "Employee",
        "Title",
        "Status",
        "Submitted",
        "Total (INR)",
        "Paid on",
        "Payment reference",
      ],
    ];
    for (const c of all.data ?? []) {
      rows.push([
        claimRef(c.claim_number),
        personName(c.profiles),
        c.title,
        STATUS_LABEL[c.status],
        c.submitted_at?.slice(0, 10) ?? "",
        String(c.total_amount),
        c.paid_at?.slice(0, 10) ?? "",
        c.payment_reference ?? "",
      ]);
    }
    // Prefix cells that start with a formula character so spreadsheets do not execute them.
    const esc = (v: string) => {
      const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const csv = rows.map((r) => r.map(esc).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `reimbursement-claims-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-5">
        {statuses.map((s) => {
          const t = statusTotals.get(s);
          return (
            <Card key={s}>
              <CardHeader className="pb-1">
                <CardTitle className="text-sm font-medium text-muted-foreground">
                  {STATUS_LABEL[s]}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-lg font-semibold">{formatINR(t?.amount ?? 0)}</div>
                <div className="text-xs text-muted-foreground">{t?.count ?? 0} claims</div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Approved and paid spend by category</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {categoryTotals.length === 0 ? (
            <p className="px-6 pb-6 text-sm text-muted-foreground">No approved spend yet.</p>
          ) : (
            <Table>
              <TableBody>
                {categoryTotals.map((r) => (
                  <TableRow key={r.name}>
                    <TableCell>{r.name}</TableCell>
                    <TableCell className="text-right">{formatINR(r.amount)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Button variant="outline" onClick={exportCsv} disabled={(all.data ?? []).length === 0}>
        Export all claims (CSV)
      </Button>
    </div>
  );
}

function Users() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["admin", "users"],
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
      return ((p.data ?? []) as Profile[]).map((u) => ({ ...u, roles: roles.get(u.id) ?? [] }));
    },
  });

  const toggle = useMutation({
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

  return (
    <Card>
      <CardContent className="p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Email</TableHead>
              <TableHead>Roles</TableHead>
              <TableHead className="text-right">Change</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(q.data ?? []).map((u) => (
              <TableRow key={u.id}>
                <TableCell>{u.full_name ?? "—"}</TableCell>
                <TableCell>{u.email}</TableCell>
                <TableCell className="space-x-1">
                  {u.roles.map((r) => (
                    <Badge key={r} variant="secondary">
                      {r}
                    </Badge>
                  ))}
                </TableCell>
                <TableCell className="space-x-2 text-right">
                  {(["approver", "admin"] as const).map((role) => {
                    const has = u.roles.includes(role);
                    return (
                      <Button
                        key={role}
                        size="sm"
                        variant={has ? "outline" : "secondary"}
                        disabled={toggle.isPending}
                        onClick={() => toggle.mutate({ userId: u.id, role, enabled: !has })}
                      >
                        {has ? `Remove ${role}` : `Make ${role}`}
                      </Button>
                    );
                  })}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

function Categories() {
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const q = useQuery({
    queryKey: ["admin", "categories"],
    queryFn: async () => {
      const { data, error } = await db.from("expense_categories").select("*").order("name");
      if (error) throw error;
      return (data ?? []) as Category[];
    },
  });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["admin", "categories"] });
    void qc.invalidateQueries({ queryKey: ["categories"] });
  };
  const add = useMutation({
    mutationFn: async () => {
      const n = name.trim();
      if (!n) throw new Error("Enter a category name");
      const { error } = await db.from("expense_categories").insert({ name: n });
      if (error) throw error;
    },
    onSuccess: () => {
      setName("");
      refresh();
    },
    onError: (e) => toast.error(errMsg(e)),
  });
  const setActive = useMutation({
    mutationFn: async (a: { id: string; active: boolean }) => {
      const { error } = await db
        .from("expense_categories")
        .update({ is_active: a.active })
        .eq("id", a.id);
      if (error) throw error;
    },
    onSuccess: refresh,
    onError: (e) => toast.error(errMsg(e)),
  });

  return (
    <Card>
      <CardContent className="space-y-4 p-4">
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            add.mutate();
          }}
        >
          <Input
            placeholder="New category"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Button type="submit" disabled={add.isPending}>
            Add
          </Button>
        </form>
        <ul className="divide-y">
          {(q.data ?? []).map((c) => (
            <li key={c.id} className="flex items-center justify-between py-2 text-sm">
              <span className={c.is_active ? "" : "text-muted-foreground line-through"}>
                {c.name}
              </span>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setActive.mutate({ id: c.id, active: !c.is_active })}
              >
                {c.is_active ? "Disable" : "Enable"}
              </Button>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
