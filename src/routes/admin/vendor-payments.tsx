import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { BookOpen, Download, Plus } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { EmptyState, ListSurface, PageHeader, RibbonAction } from "@/components/bc/page";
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
import { vpRef } from "@/lib/ledger";
import { useCategories, useVendorPayments } from "@/lib/queries";
import { db, errMsg, formatDate, formatINR, sumAmounts } from "@/lib/reimbursement";
import { checkVendorPayment } from "@/lib/vendor";

export const Route = createFileRoute("/admin/vendor-payments")({
  head: () => ({ meta: [{ title: "Vendor payments — Pluto" }] }),
  component: VendorPayments,
});

function today(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const selectClass =
  "h-9 w-full rounded-md border border-input bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** Payments the office makes straight to vendors. Reached from search only. */
function VendorPayments() {
  const { isAdmin, loading, can, featureOn } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const list = useVendorPayments(isAdmin);
  const cats = useCategories(false);

  const [open, setOpen] = useState(false);
  const [payee, setPayee] = useState("");
  const [amount, setAmount] = useState("");
  const [on, setOn] = useState(today());
  const [category, setCategory] = useState("");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [filter, setFilter] = useState("");

  const post = useMutation({
    mutationFn: async () => {
      const check = checkVendorPayment({ payee, amount, paidOn: on });
      if (!check.ok) throw new Error(check.error);
      const { data, error } = await db.rpc("record_vendor_payment", {
        p_payee: check.payee,
        p_amount: check.amount,
        p_on: on,
        p_category: category || null,
        p_reference: reference || null,
        p_note: note || null,
      });
      if (error) throw error;
      return Number(data);
    },
    onSuccess: (n) => {
      toast.success(`${vpRef(n)} posted to the ledger`);
      setOpen(false);
      void qc.invalidateQueries({ queryKey: ["vendor-payments"] });
    },
    onError: (e) => toast.error(errMsg(e)),
  });

  const rows = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return (list.data ?? []).filter(
      (v) =>
        !q ||
        v.payee.toLowerCase().includes(q) ||
        vpRef(v.payment_number).toLowerCase().includes(q) ||
        (v.category ?? "").toLowerCase().includes(q) ||
        (v.reference ?? "").toLowerCase().includes(q) ||
        (v.note ?? "").toLowerCase().includes(q),
    );
  }, [list.data, filter]);

  if (loading) return <ListPageSkeleton />;
  if (!isAdmin) return <p className="p-6 text-sm">Only admins can open this page.</p>;
  if (!can("vendor_payments")) return <NoAccess right="vendor_payments" featureOn={featureOn} />;

  function start() {
    setPayee("");
    setAmount("");
    setOn(today());
    setCategory("");
    setReference("");
    setNote("");
    setOpen(true);
  }

  const total = sumAmounts(rows.map((v) => ({ amount: v.amount })));

  return (
    <>
      <PageHeader
        title="Vendor payments"
        subtitle="Paid straight to vendors. Shown in Reports as Direct spend; no user's balance changes."
      >
        <RibbonAction icon={Plus} tone="primary" onClick={start}>
          New vendor payment
        </RibbonAction>
        <RibbonAction icon={BookOpen} onClick={() => void navigate({ to: "/admin/ledger" })}>
          Open ledger
        </RibbonAction>
        <RibbonAction
          icon={Download}
          disabled={rows.length === 0}
          onClick={() =>
            downloadCsv("vendor-payments", [
              [
                "No.",
                "Date paid",
                "Payee",
                "Category",
                "Reference",
                "Note",
                "Amount (INR)",
                "Posted by",
              ],
              ...rows.map((v) => [
                vpRef(v.payment_number),
                v.paid_on,
                v.payee,
                v.category ?? "Uncategorised",
                v.reference ?? "",
                v.note ?? "",
                v.amount.toFixed(2),
                v.actor,
              ]),
            ])
          }
        >
          Export to Excel (CSV)
        </RibbonAction>
      </PageHeader>
      <ListSurface>
        <div className="border-b p-2">
          <Input
            className="h-8 max-w-xs text-[13px]"
            placeholder="Filter by payee, number, category or reference"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        </div>
        {list.isLoading ? (
          <TableSkeleton cols={6} />
        ) : rows.length === 0 ? (
          <EmptyState>
            {(list.data ?? []).length === 0 ? "No vendor payments yet." : "No payments match."}
          </EmptyState>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>No.</TableHead>
                <TableHead>Date paid</TableHead>
                <TableHead>Payee</TableHead>
                <TableHead>Category</TableHead>
                <TableHead>Reference</TableHead>
                <TableHead>Note</TableHead>
                <TableHead>Posted by</TableHead>
                <TableHead className="text-right">Amount</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((v) => (
                <TableRow key={v.id}>
                  <TableCell className="font-mono text-xs">{vpRef(v.payment_number)}</TableCell>
                  <TableCell className="whitespace-nowrap">{formatDate(v.paid_on)}</TableCell>
                  <TableCell className="font-medium">{v.payee}</TableCell>
                  <TableCell>{v.category ?? "Uncategorised"}</TableCell>
                  <TableCell>{v.reference ?? ""}</TableCell>
                  <TableCell className="max-w-[260px] truncate">{v.note ?? ""}</TableCell>
                  <TableCell>{v.actor}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatINR(v.amount)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
            <tfoot className="border-t bg-muted/40 text-[13px] font-semibold">
              <tr>
                <td className="px-3 py-1.5" colSpan={7}>
                  Total · {rows.length} {rows.length === 1 ? "payment" : "payments"}
                </td>
                <td className="px-3 py-1.5 text-right tabular-nums">{formatINR(total)}</td>
              </tr>
            </tfoot>
          </Table>
        )}
      </ListSurface>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <form
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              post.mutate();
            }}
            className="space-y-4"
          >
            <DialogHeader>
              <DialogTitle>New vendor payment</DialogTitle>
              <DialogDescription>
                Money paid straight to a vendor. It is posted to the ledger and cannot be edited or
                deleted.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-2">
              <Label htmlFor="vp-payee">Paid to (vendor)</Label>
              <Input
                id="vp-payee"
                value={payee}
                maxLength={200}
                onChange={(e) => setPayee(e.target.value)}
                required
                autoFocus
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="vp-amount">Amount (₹)</Label>
                <Input
                  id="vp-amount"
                  inputMode="decimal"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="vp-date">Date paid</Label>
                <Input
                  id="vp-date"
                  type="date"
                  value={on}
                  onChange={(e) => setOn(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="vp-category">Category</Label>
                <select
                  id="vp-category"
                  className={selectClass}
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                >
                  <option value="">Uncategorised</option>
                  {(cats.data ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="vp-ref">Reference (optional)</Label>
                <Input
                  id="vp-ref"
                  placeholder="UTR, cheque or invoice no."
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="vp-note">Note (optional)</Label>
              <Input id="vp-note" value={note} onChange={(e) => setNote(e.target.value)} />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={post.isPending || !payee.trim() || !amount}>
                {post.isPending ? "Posting…" : "Post vendor payment"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
