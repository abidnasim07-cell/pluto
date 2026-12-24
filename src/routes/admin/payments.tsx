import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { BookOpen, Download, Plus } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";

import {
  EmptyState,
  ListSurface,
  ListPage,
  PageHeader,
  PageNote,
  RibbonAction,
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
import { downloadCsv } from "@/lib/export";
import { employeeBalances, payRef } from "@/lib/ledger";
import { useAdjustments, useAllClaims, useEmployeePayments, useOrgUsers } from "@/lib/queries";
import {
  countsAsApproved,
  db,
  errMsg,
  formatDate,
  formatINR,
  parseAmount,
  personName,
} from "@/lib/reimbursement";
import { orgDay } from "@/lib/dates";

/** Positive: still owed. Negative: paid in advance. */
const balanceText = (n: number) =>
  n < 0 ? `${formatINR(-n)} advance` : `${formatINR(n)} outstanding`;

export const Route = createFileRoute("/admin/payments")({
  // ?new=true opens the "new payment" flow straight away; ?to=<user id> opens it for that user.
  validateSearch: (s: Record<string, unknown>): { new?: true; to?: string } => ({
    ...(s["new"] ? { new: true as const } : {}),
    ...(typeof s["to"] === "string" ? { to: s["to"] } : {}),
  }),
  head: () => ({ meta: [{ title: "Payments — Pluto" }] }),
  component: Payments,
});

const today = () => orgDay();

function Payments() {
  const { isAdmin, loading, can, featureOn } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const claims = useAllClaims(isAdmin);
  const payments = useEmployeePayments(isAdmin);
  const adjustments = useAdjustments(isAdmin);
  const search = Route.useSearch();
  const [picking, setPicking] = useState(false);
  const [pickFilter, setPickFilter] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [paidOn, setPaidOn] = useState(today());
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");

  // Every user can be paid, even with nothing approved yet: a payment above what is owed is an advance.
  const people = useOrgUsers(isAdmin);

  const rows = useMemo(() => {
    // Net approved, the same as the ledger: cuts, revisions and reversals included.
    const approved = (claims.data ?? []).filter(countsAsApproved);
    const names = new Map<string, string>();
    for (const c of approved) names.set(c.user_id, personName(c.profiles));
    for (const p of payments.data ?? []) names.set(p.employee_id, p.employee);
    const balances = employeeBalances(approved, payments.data ?? [], adjustments.data ?? []);
    for (const u of people.data ?? []) {
      names.set(u.id, personName(u));
      if (!balances.has(u.id)) balances.set(u.id, { approved: 0, paid: 0, outstanding: 0 });
    }
    return [...balances.entries()]
      .map(([id, b]) => ({ id, name: names.get(id) ?? "Unknown", ...b }))
      .sort((a, b) => b.outstanding - a.outstanding || a.name.localeCompare(b.name));
  }, [claims.data, payments.data, adjustments.data, people.data]);

  useEffect(() => {
    if (search.new) {
      setPickFilter("");
      setPicking(true);
      void navigate({ to: "/admin/payments", search: {}, replace: true });
    }
  }, [search.new, navigate]);

  // Wait for every figure, so the amount filled in is what is owed now.
  const ready = !!claims.data && !!payments.data && !!adjustments.data && !!people.data;
  useEffect(() => {
    if (!search.to || !ready) return;
    const row = rows.find((r) => r.id === search.to);
    if (row) pick(row.id, row.outstanding);
    void navigate({ to: "/admin/payments", search: {}, replace: true });
  }, [search.to, ready, rows, navigate]);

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

  if (loading) return <ListPageSkeleton />;
  if (!isAdmin) return <PageNote>Only admins can open this page.</PageNote>;
  if (!can("payments")) return <NoAccess right="payments" featureOn={featureOn} />;

  function pick(id: string, outstanding: number) {
    setSelectedId(id);
    setPicking(false);
    setAmount(outstanding > 0 ? outstanding.toFixed(2) : "");
    setPaidOn(today());
    setReference("");
    setNote("");
    setOpen(true);
  }

  // already newest first from the query
  const history = payments.data ?? [];
  const payable = rows.filter((r) =>
    r.name.toLowerCase().includes(pickFilter.trim().toLowerCase()),
  );

  return (
    <ListPage>
      <PageHeader
        title="Payments"
        subtitle={`Payments made to users · ${formatINR(totalDue)} outstanding`}
      >
        <RibbonAction
          icon={Plus}
          tone="primary"
          onClick={() => {
            setPickFilter("");
            setPicking(true);
          }}
        >
          New
        </RibbonAction>
        <RibbonAction icon={BookOpen} onClick={() => void navigate({ to: "/admin/ledger" })}>
          Open ledger
        </RibbonAction>
        <RibbonAction
          icon={Download}
          disabled={history.length === 0}
          onClick={() =>
            downloadCsv("payments", [
              ["No.", "Date", "User", "Amount (INR)", "Reference", "Note", "Posted by"],
              ...history.map((p) => [
                payRef(p.payment_number),
                p.paid_on,
                p.employee,
                p.amount.toFixed(2),
                p.reference ?? "",
                p.note ?? "",
                p.actor,
              ]),
            ])
          }
        >
          Export to Excel (CSV)
        </RibbonAction>
      </PageHeader>
      <ListSurface>
        {payments.isLoading ? (
          <TableSkeleton cols={6} />
        ) : history.length === 0 ? (
          <EmptyState>No payments yet.</EmptyState>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>No.</TableHead>
                <TableHead>Date</TableHead>
                <TableHead>User</TableHead>
                <TableHead>Reference</TableHead>
                <TableHead>Note</TableHead>
                <TableHead>Posted by</TableHead>
                <TableHead className="text-right">Amount</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {history.map((p) => (
                <TableRow key={p.id}>
                  <TableCell className="font-mono text-xs">{payRef(p.payment_number)}</TableCell>
                  <TableCell className="whitespace-nowrap">{formatDate(p.paid_on)}</TableCell>
                  <TableCell>{p.employee}</TableCell>
                  <TableCell>{p.reference ?? ""}</TableCell>
                  <TableCell className="max-w-64 truncate">{p.note ?? ""}</TableCell>
                  <TableCell>{p.actor}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatINR(p.amount)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
            <tfoot className="border-t bg-muted text-sm font-semibold">
              <tr>
                <td className="px-4 py-3" colSpan={6}>
                  Total · {history.length} {history.length === 1 ? "payment" : "payments"}
                </td>
                <td className="px-4 py-3 text-right tabular-nums">
                  {formatINR(history.reduce((s, p) => s + p.amount, 0))}
                </td>
              </tr>
            </tfoot>
          </Table>
        )}
      </ListSurface>

      <Dialog open={picking} onOpenChange={setPicking}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New payment</DialogTitle>
            <DialogDescription>Choose who you paid.</DialogDescription>
          </DialogHeader>
          <Input
            aria-label="Search user"
            placeholder="Search user"
            value={pickFilter}
            onChange={(e) => setPickFilter(e.target.value)}
            autoFocus
          />
          <div className="max-h-80 overflow-auto rounded-xl border">
            {payable.length === 0 ? (
              <EmptyState>{rows.length > 0 ? "No user matches." : "No users yet."}</EmptyState>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>User</TableHead>
                    <TableHead className="text-right">Outstanding</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {payable.map((r) => (
                    <TableRow
                      key={r.id}
                      className="cursor-pointer"
                      onClick={() => pick(r.id, r.outstanding)}
                    >
                      <TableCell>
                        {/* The button makes the row work from the keyboard. */}
                        <button type="button" className="cursor-pointer text-left font-medium">
                          {r.name}
                        </button>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {balanceText(r.outstanding)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>
        </DialogContent>
      </Dialog>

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
              <DialogDescription>{sel ? balanceText(sel.outstanding) : ""}</DialogDescription>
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
    </ListPage>
  );
}
