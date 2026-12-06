import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Banknote, BookOpen } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";

import {
  EmptyState,
  ListSurface,
  PageHeader,
  RibbonAction,
  SectionTitle,
} from "@/components/bc/page";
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
import { employeeBalances, payRef } from "@/lib/ledger";
import { useAllClaims, useEmployeePayments } from "@/lib/queries";
import { db, errMsg, formatDate, formatINR, parseAmount, personName } from "@/lib/reimbursement";

export const Route = createFileRoute("/admin/payments")({
  head: () => ({ meta: [{ title: "Payments — Pluto" }] }),
  component: Payments,
});

function today(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function Payments() {
  const { isAdmin, loading } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const claims = useAllClaims(isAdmin);
  const payments = useEmployeePayments(isAdmin);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [paidOn, setPaidOn] = useState(today());
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");

  const rows = useMemo(() => {
    const approved = (claims.data ?? []).filter(
      (c) => c.status === "approved" || c.status === "paid",
    );
    const names = new Map<string, string>();
    for (const c of approved) names.set(c.user_id, personName(c.profiles));
    for (const p of payments.data ?? []) names.set(p.employee_id, p.employee);
    const balances = employeeBalances(approved, payments.data ?? []);
    return [...balances.entries()]
      .map(([id, b]) => ({ id, name: names.get(id) ?? "Unknown", ...b }))
      .sort((a, b) => b.outstanding - a.outstanding || a.name.localeCompare(b.name));
  }, [claims.data, payments.data]);

  const sel = rows.find((r) => r.id === selectedId);
  const totalDue = rows.reduce((s, r) => s + Math.max(r.outstanding, 0), 0);

  const post = useMutation({
    mutationFn: async () => {
      const value = parseAmount(amount);
      if (!sel || value === null) throw new Error("Enter a valid amount");
      const { error } = await db.rpc("record_employee_payment", {
        p_employee: sel.id,
        p_amount: value,
        p_paid_on: paidOn,
        p_reference: reference || null,
        p_note: note || null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Payment posted to the ledger");
      setOpen(false);
      void qc.invalidateQueries({ queryKey: ["claims"] });
      void qc.invalidateQueries({ queryKey: ["payments"] });
      void qc.invalidateQueries({ queryKey: ["admin", "ledger"] });
      void qc.invalidateQueries({ queryKey: ["approvals"] });
    },
    onError: (e) => toast.error(errMsg(e)),
  });

  if (loading) return null;
  if (!isAdmin) return <p className="p-6 text-sm">Only admins can open this page.</p>;

  function openDialog() {
    if (!sel) return;
    setAmount(sel.outstanding.toFixed(2));
    setPaidOn(today());
    setReference("");
    setNote("");
    setOpen(true);
  }

  const history = [...(payments.data ?? [])].reverse();

  return (
    <>
      <PageHeader
        title="Payments"
        subtitle={`Pay employees what they are owed · ${formatINR(totalDue)} outstanding`}
      >
        <RibbonAction
          icon={Banknote}
          tone="primary"
          disabled={!sel || sel.outstanding <= 0}
          onClick={openDialog}
        >
          Post payment
        </RibbonAction>
        <RibbonAction icon={BookOpen} onClick={() => void navigate({ to: "/admin/ledger" })}>
          Open ledger
        </RibbonAction>
      </PageHeader>
      <div className="space-y-6 p-6">
        <section className="space-y-2">
          <SectionTitle>Employees</SectionTitle>
          <ListSurface>
            {claims.isLoading ? (
              <EmptyState>Loading…</EmptyState>
            ) : rows.length === 0 ? (
              <EmptyState>Nothing approved yet. Approved claims show up here.</EmptyState>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Employee</TableHead>
                    <TableHead className="text-right">Approved</TableHead>
                    <TableHead className="text-right">Paid</TableHead>
                    <TableHead className="text-right">Outstanding</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((r) => (
                    <TableRow
                      key={r.id}
                      className="cursor-pointer"
                      data-state={r.id === selectedId ? "selected" : undefined}
                      onClick={() => setSelectedId(r.id)}
                      onDoubleClick={() => {
                        setSelectedId(r.id);
                        if (r.outstanding > 0) {
                          setAmount(r.outstanding.toFixed(2));
                          setPaidOn(today());
                          setReference("");
                          setNote("");
                          setOpen(true);
                        }
                      }}
                    >
                      <TableCell>{r.name}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatINR(r.approved)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{formatINR(r.paid)}</TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">
                        {formatINR(r.outstanding)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </ListSurface>
        </section>

        <section className="space-y-2">
          <SectionTitle>Payments posted</SectionTitle>
          <ListSurface>
            {history.length === 0 ? (
              <EmptyState>No payments yet.</EmptyState>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>No.</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead>Employee</TableHead>
                    <TableHead>Reference</TableHead>
                    <TableHead>Note</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {history.map((p) => (
                    <TableRow key={p.id}>
                      <TableCell className="font-mono text-xs">
                        {payRef(p.payment_number)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">{formatDate(p.paid_on)}</TableCell>
                      <TableCell>{p.employee}</TableCell>
                      <TableCell>{p.reference ?? ""}</TableCell>
                      <TableCell className="max-w-64 truncate">{p.note ?? ""}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatINR(p.amount)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </ListSurface>
        </section>
      </div>

      <Dialog open={open && !!sel} onOpenChange={setOpen}>
        <DialogContent>
          <form
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              post.mutate();
            }}
            className="space-y-4"
          >
            <DialogHeader>
              <DialogTitle>Post payment to {sel?.name}</DialogTitle>
              <DialogDescription>
                {sel ? `${formatINR(sel.outstanding)} is outstanding. ` : ""}
                The payment is credited in the ledger, and the oldest approved claims are marked
                paid as it covers them.
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="pay-amount">Amount (₹)</Label>
                <Input
                  id="pay-amount"
                  inputMode="decimal"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="pay-date">Payment date</Label>
                <Input
                  id="pay-date"
                  type="date"
                  value={paidOn}
                  onChange={(e) => setPaidOn(e.target.value)}
                  required
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="pay-ref">Reference (UTR or cheque number)</Label>
              <Input
                id="pay-ref"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="pay-note">Note (optional)</Label>
              <Input id="pay-note" value={note} onChange={(e) => setNote(e.target.value)} />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={post.isPending}>
                {post.isPending ? "Posting…" : "Post payment"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
