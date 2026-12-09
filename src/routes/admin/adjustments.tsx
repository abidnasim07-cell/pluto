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
import { adjRef } from "@/lib/ledger";
import { useAdjustments, useOrgUsers } from "@/lib/queries";
import { db, errMsg, formatDate, formatINR, parseAmount, personName } from "@/lib/reimbursement";

export const Route = createFileRoute("/admin/adjustments")({
  head: () => ({ meta: [{ title: "Adjustments — Pluto" }] }),
  component: Adjustments,
});

function today(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const selectClass =
  "h-9 w-full rounded-md border border-input bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";

function Adjustments() {
  const { isAdmin, loading, can, featureOn } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const list = useAdjustments(isAdmin);
  const users = useOrgUsers(isAdmin);

  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [amount, setAmount] = useState("");
  const [on, setOn] = useState(today());
  const [note, setNote] = useState("");

  const options = useMemo(
    () =>
      (users.data ?? [])
        .map((u) => ({ id: u.id, name: personName(u) }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [users.data],
  );

  const post = useMutation({
    mutationFn: async () => {
      const value = parseAmount(amount);
      if (value === null) throw new Error("Enter a valid amount");
      const { error } = await db.rpc("record_user_adjustment", {
        p_from: from,
        p_to: to,
        p_amount: value,
        p_on: on,
        p_note: note || null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Adjustment posted to the ledger");
      setOpen(false);
      void qc.invalidateQueries({ queryKey: ["adjustments"] });
    },
    onError: (e) => toast.error(errMsg(e)),
  });

  if (loading) return <ListPageSkeleton />;
  if (!isAdmin) return <p className="p-6 text-sm">Only admins can open this page.</p>;
  if (!can("adjustments")) return <NoAccess right="adjustments" featureOn={featureOn} />;

  const rows = list.data ?? [];

  function start() {
    setFrom("");
    setTo("");
    setAmount("");
    setNote("");
    setOn(today());
    setOpen(true);
  }

  return (
    <>
      <PageHeader title="Adjustments">
        <RibbonAction icon={Plus} tone="primary" onClick={start}>
          New
        </RibbonAction>
        <RibbonAction icon={BookOpen} onClick={() => void navigate({ to: "/admin/ledger" })}>
          Open ledger
        </RibbonAction>
        <RibbonAction
          icon={Download}
          disabled={rows.length === 0}
          onClick={() =>
            downloadCsv("adjustments", [
              ["No.", "Date", "Paid by", "Paid to", "Amount (INR)", "Note", "Posted by"],
              ...rows.map((j) => [
                adjRef(j.adjustment_number),
                j.adjusted_on,
                j.from,
                j.to,
                j.amount.toFixed(2),
                j.note ?? "",
                j.actor,
              ]),
            ])
          }
        >
          Export to Excel (CSV)
        </RibbonAction>
      </PageHeader>
      <ListSurface>
        {list.isLoading ? (
          <TableSkeleton cols={6} />
        ) : rows.length === 0 ? (
          <EmptyState>No adjustments yet.</EmptyState>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>No.</TableHead>
                <TableHead>Date</TableHead>
                <TableHead>Paid by</TableHead>
                <TableHead>Paid to</TableHead>
                <TableHead>Note</TableHead>
                <TableHead>Posted by</TableHead>
                <TableHead className="text-right">Amount</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((j) => (
                <TableRow key={j.id}>
                  <TableCell className="font-medium">{adjRef(j.adjustment_number)}</TableCell>
                  <TableCell>{formatDate(j.adjusted_on)}</TableCell>
                  <TableCell>{j.from}</TableCell>
                  <TableCell>{j.to}</TableCell>
                  <TableCell className="max-w-[260px] truncate">{j.note ?? "—"}</TableCell>
                  <TableCell>{j.actor}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatINR(j.amount)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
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
              <DialogTitle>New adjustment</DialogTitle>
              <DialogDescription>Debits the payer, credits the receiver.</DialogDescription>
            </DialogHeader>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="adj-from">Paid by</Label>
                <select
                  id="adj-from"
                  className={selectClass}
                  value={from}
                  onChange={(e) => setFrom(e.target.value)}
                  required
                >
                  <option value="">Select user</option>
                  {options.map((o) => (
                    <option key={o.id} value={o.id} disabled={o.id === to}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="adj-to">Paid to</Label>
                <select
                  id="adj-to"
                  className={selectClass}
                  value={to}
                  onChange={(e) => setTo(e.target.value)}
                  required
                >
                  <option value="">Select user</option>
                  {options.map((o) => (
                    <option key={o.id} value={o.id} disabled={o.id === from}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="adj-amount">Amount (₹)</Label>
                <Input
                  id="adj-amount"
                  inputMode="decimal"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="adj-date">Date</Label>
                <Input
                  id="adj-date"
                  type="date"
                  value={on}
                  onChange={(e) => setOn(e.target.value)}
                  required
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="adj-note">Note (optional)</Label>
              <Input id="adj-note" value={note} onChange={(e) => setNote(e.target.value)} />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={post.isPending || !from || !to}>
                {post.isPending ? "Posting…" : "Post adjustment"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
