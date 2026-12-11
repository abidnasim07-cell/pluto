import { useQuery } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { Download, Printer, Undo2 } from "lucide-react";
import { useMemo, useState } from "react";

import {
  EmptyState,
  FilterTabs,
  ListSurface,
  PageHeader,
  RibbonAction,
} from "@/components/bc/page";
import { ReverseDialog, type ReverseTarget } from "@/components/reverse-dialog";
import { ListPageSkeleton, TableSkeleton } from "@/components/skeletons";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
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
import { downloadText, printPage } from "@/lib/export";
import { cn } from "@/lib/utils";
import {
  LEDGER_TYPE_LABEL,
  buildLedger,
  createdBy,
  ledgerToCsv,
  type LedgerApproval,
  type LedgerEntry,
  type LedgerSource,
  type LedgerType,
} from "@/lib/ledger";
import {
  useAdjustments,
  useEmployeePayments,
  useLedgerApprovals,
  useLedgerReversals,
  useLedgerRevisions,
  useVendorPayments,
} from "@/lib/queries";
import {
  formatDate,
  formatDateTime,
  formatINR,
  personName,
  sumAmounts,
  type Claim,
} from "@/lib/reimbursement";
import { orgDay } from "@/lib/dates";

export const Route = createFileRoute("/admin/ledger")({
  head: () => ({ meta: [{ title: "Ledger — Pluto" }] }),
  component: LedgerPage,
});

type View = "all" | LedgerType | "reversal";

function LedgerPage() {
  const { isAdmin, loading, can, featureOn } = useAuth();
  const [view, setView] = useState<View>("all");
  const [employee, setEmployee] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [filter, setFilter] = useState("");

  // The ledger shows reversed entries too, next to their reversal lines.
  const payments = useEmployeePayments(isAdmin, true);
  const adjustments = useAdjustments(isAdmin, true);
  const vendors = useVendorPayments(isAdmin, true);
  const reversals = useLedgerReversals(isAdmin);
  const [openDoc, setOpenDoc] = useState<{ type: LedgerSource; id: string } | null>(null);
  const approvals = useLedgerApprovals(isAdmin);
  const revisions = useLedgerRevisions(isAdmin);
  const q = {
    isLoading:
      approvals.isLoading ||
      payments.isLoading ||
      adjustments.isLoading ||
      vendors.isLoading ||
      revisions.isLoading ||
      reversals.isLoading,
  };

  const people = useMemo(() => {
    const m = new Map<string, string>();
    for (const a of approvals.data ?? []) m.set(a.employee_id, a.employee);
    for (const p of payments.data ?? []) m.set(p.employee_id, p.employee);
    for (const j of adjustments.data ?? []) {
      m.set(j.from_id, j.from);
      m.set(j.to_id, j.to);
    }
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [approvals.data, payments.data, adjustments.data]);

  // Choosing a user gives that user's own ledger; entry numbers follow that selection.
  const ledger = useMemo(
    () =>
      buildLedger(
        (approvals.data ?? []).filter((a) => !employee || a.employee_id === employee),
        (payments.data ?? []).filter((p) => !employee || p.employee_id === employee),
        (adjustments.data ?? []).filter(
          (j) => !employee || j.from_id === employee || j.to_id === employee,
        ),
        employee || undefined,
        vendors.data ?? [],
        revisions.data ?? [],
        reversals.data ?? [],
      ),
    [
      approvals.data,
      payments.data,
      adjustments.data,
      vendors.data,
      revisions.data,
      reversals.data,
      employee,
    ],
  );
  const shown = useMemo(() => {
    const text = filter.trim().toLowerCase();
    // Latest posting date on top. Entry numbers stay in posting order.
    const newestFirst = [...ledger].sort(
      (a, b) => b.date.slice(0, 10).localeCompare(a.date.slice(0, 10)) || b.entryNo - a.entryNo,
    );
    return newestFirst.filter((e) => {
      const day = e.date.slice(0, 10);
      if (view === "reversal" ? !e.reversal : view !== "all" && e.type !== view) return false;
      if (from && day < from) return false;
      if (to && day > to) return false;
      return (
        !text ||
        e.description.toLowerCase().includes(text) ||
        e.category.toLowerCase().includes(text) ||
        e.sources.toLowerCase().includes(text) ||
        e.employee.toLowerCase().includes(text) ||
        e.documentNo.toLowerCase().includes(text) ||
        (e.reference ?? "").toLowerCase().includes(text)
      );
    });
  }, [ledger, view, from, to, filter]);

  if (loading) return <ListPageSkeleton />;
  if (!isAdmin) return <p className="p-6 text-sm">Only admins can open this page.</p>;
  if (!can("ledger_reports")) return <NoAccess right="ledger_reports" featureOn={featureOn} />;

  const net = sumAmounts(shown.map((e) => ({ amount: e.debit - e.credit })));
  const count = (t: View) =>
    t === "all"
      ? ledger.length
      : t === "reversal"
        ? ledger.filter((e) => e.reversal).length
        : ledger.filter((e) => e.type === t).length;

  function exportCsv() {
    downloadText(`pluto-ledger-${orgDay()}.csv`, ledgerToCsv(shown));
  }

  return (
    // data-fit-viewport: the shell sizes itself to the window, so only the
    // entries table scrolls (both ways); header, tabs and filters stay put.
    <div data-fit-viewport className="flex min-h-0 flex-1 flex-col print:block">
      <PageHeader title="Ledger entries">
        <RibbonAction icon={Download} disabled={shown.length === 0} onClick={exportCsv}>
          Export to Excel (CSV)
        </RibbonAction>
        <RibbonAction icon={Printer} disabled={shown.length === 0} onClick={printPage}>
          Print / Save as PDF
        </RibbonAction>
      </PageHeader>
      <FilterTabs<View>
        value={view}
        onChange={setView}
        tabs={[
          { id: "all", label: "All", count: count("all") },
          { id: "approved", label: "Approved (+)", count: count("approved") },
          { id: "revision", label: "Claim revisions (±)", count: count("revision") },
          { id: "payment", label: "Payments (−)", count: count("payment") },
          { id: "adjustment", label: "Adjustments", count: count("adjustment") },
          { id: "vendor", label: "Vendor payments (−)", count: count("vendor") },
          { id: "reversal", label: "Reversals", count: count("reversal") },
        ]}
      />
      <ListSurface className="flex min-h-0 flex-1 flex-col print:block">
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b p-2 text-[13px]">
          <Input
            className="h-8 w-56 text-[13px]"
            placeholder="Filter by claim, payment or reference"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
          <select
            aria-label="User"
            value={employee}
            onChange={(e) => setEmployee(e.target.value)}
            className="h-8 rounded-md border border-input bg-transparent px-2 text-[13px]"
          >
            <option value="">All users</option>
            {people.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
          <label className="flex items-center gap-1.5 text-muted-foreground">
            From
            <Input
              type="date"
              className="h-8 w-36 text-[13px]"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
          </label>
          <label className="flex items-center gap-1.5 text-muted-foreground">
            To
            <Input
              type="date"
              className="h-8 w-36 text-[13px]"
              value={to}
              onChange={(e) => setTo(e.target.value)}
            />
          </label>
        </div>
        {q.isLoading ? (
          <TableSkeleton rows={10} cols={8} />
        ) : shown.length === 0 ? (
          <EmptyState>{ledger.length === 0 ? "No entries yet." : "No entries match."}</EmptyState>
        ) : (
          <Table
            containerClassName="min-h-0 flex-1 overscroll-contain print:overflow-visible"
            className="[&_td]:h-9 [&_td]:whitespace-nowrap"
          >
            <TableHeader className="sticky top-0 z-10 bg-muted shadow-[inset_0_-1px_0_var(--color-border)]">
              <TableRow className="hover:bg-transparent">
                <TableHead>Posting date</TableHead>
                <TableHead>Document no.</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Description</TableHead>
                <TableHead>Category</TableHead>
                <TableHead>Source</TableHead>
                <TableHead>User</TableHead>
                <TableHead>Created by</TableHead>
                <TableHead>Reference</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                <TableHead>Submission date</TableHead>
                <TableHead>Approval date</TableHead>
                <TableHead className="w-16 text-right">Entry</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((e) => (
                <TableRow key={e.entryNo}>
                  <TableCell className="whitespace-nowrap">{formatDate(e.date)}</TableCell>
                  <TableCell>
                    {e.claimId ? (
                      <Link
                        to="/admin/claims/$id"
                        params={{ id: e.claimId }}
                        className="font-mono text-xs text-primary underline-offset-2 hover:underline"
                      >
                        {e.documentNo}
                      </Link>
                    ) : e.source ? (
                      <button
                        type="button"
                        onClick={() => setOpenDoc(e.source!)}
                        className="font-mono text-xs text-primary underline-offset-2 hover:underline"
                      >
                        {e.documentNo}
                      </button>
                    ) : (
                      <span className="font-mono text-xs">{e.documentNo}</span>
                    )}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">{LEDGER_TYPE_LABEL[e.type]}</TableCell>
                  <TableCell className="max-w-72 truncate" title={e.description}>
                    {e.reversal && (
                      <span className="mr-1.5 rounded-sm bg-red-100 px-1 py-px text-[11px] font-medium text-red-900">
                        Reversal
                      </span>
                    )}
                    {e.reversed && (
                      <span className="mr-1.5 rounded-sm bg-muted px-1 py-px text-[11px] font-medium text-muted-foreground">
                        Reversed
                      </span>
                    )}
                    {e.description}
                  </TableCell>
                  <TableCell className="max-w-48 truncate" title={e.category}>
                    {e.category}
                  </TableCell>
                  <TableCell className="max-w-40 truncate" title={e.sources || undefined}>
                    {e.sources || "—"}
                  </TableCell>
                  <TableCell className="max-w-48 truncate" title={e.employee}>
                    {e.employee}
                  </TableCell>
                  <TableCell className="max-w-48 truncate">{createdBy(e)}</TableCell>
                  <TableCell className="max-w-48 truncate" title={e.reference ?? undefined}>
                    {e.reference ?? ""}
                  </TableCell>
                  <TableCell
                    className={cn(
                      "whitespace-nowrap text-right tabular-nums",
                      e.credit > 0 && "text-destructive",
                    )}
                  >
                    {formatINR(e.debit - e.credit)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {formatDateTime(e.submittedAt)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {formatDateTime(e.approvedAt)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums text-muted-foreground">
                    {e.entryNo}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
            <tfoot className="sticky bottom-0 z-10 bg-muted text-[13px] font-semibold shadow-[inset_0_1px_0_var(--color-border)]">
              <tr>
                <td className="h-9 whitespace-nowrap px-3" colSpan={9}>
                  Total · {shown.length} {shown.length === 1 ? "entry" : "entries"}
                </td>
                <td className="h-9 whitespace-nowrap px-3 text-right tabular-nums">
                  {formatINR(net)}
                </td>
                <td className="px-3 py-1.5" colSpan={3} />
              </tr>
            </tfoot>
          </Table>
        )}
      </ListSurface>
      <DocumentCard
        source={openDoc}
        lines={openDoc ? ledger.filter((l) => sameSource(l, openDoc)) : []}
        adjustment={
          openDoc?.type === "adjustment"
            ? adjustments.data?.find((j) => j.id === openDoc.id)
            : undefined
        }
        canReverse={can("reverse")}
        onClose={() => setOpenDoc(null)}
      />
    </div>
  );
}

const sameSource = (e: LedgerEntry, s: { type: LedgerSource; id: string }) =>
  e.source?.type === s.type && e.source.id === s.id;

const DOC_TITLE: Partial<Record<LedgerSource, string>> = {
  payment: "Payment",
  adjustment: "Adjustment",
  vendor: "Vendor payment",
};

/**
 * The card a payment, adjustment or vendor payment number opens: its lines in the ledger, and the
 * Reverse action (with the warning) while it is still standing.
 */
function DocumentCard({
  source,
  lines,
  adjustment,
  canReverse,
  onClose,
}: {
  source: { type: LedgerSource; id: string } | null;
  lines: LedgerEntry[];
  adjustment: { from: string; to: string; amount: number } | undefined;
  canReverse: boolean;
  onClose: () => void;
}) {
  const [target, setTarget] = useState<ReverseTarget | null>(null);
  const originals = lines.filter((l) => !l.reversal);
  const reversals = lines.filter((l) => l.reversal);
  const first = originals[0];
  const reversed = originals.some((l) => l.reversed);
  const amount = first ? Math.abs(first.debit - first.credit) : 0;

  const effects = (): string[] => {
    if (!first || !source) return [];
    const x = formatINR(amount);
    switch (source.type) {
      case "payment":
        return [`${first.employee}'s Due goes up by ${x}: the payment no longer counts as paid.`];
      case "adjustment":
        return [
          `${adjustment?.from ?? "The payer"}'s Due goes up by ${x} and ${adjustment?.to ?? "the receiver"}'s goes down by ${x}.`,
          "Both lines of the adjustment are reversed.",
        ];
      case "vendor":
        return [`Direct spend goes down by ${x}. No user's Due changes.`];
      default:
        return [];
    }
  };

  return (
    <>
      <Dialog open={source !== null && target === null} onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <span className="font-mono">{first?.documentNo}</span>
              <span className="text-sm font-normal text-muted-foreground">
                {source ? DOC_TITLE[source.type] : ""}
              </span>
              {reversed && (
                <span className="rounded-sm bg-muted px-1.5 py-px text-[11px] font-medium text-muted-foreground">
                  Reversed
                </span>
              )}
            </DialogTitle>
          </DialogHeader>
          {first ? (
            <div className="space-y-4 text-[13px]">
              <dl className="grid grid-cols-[8rem_1fr] gap-x-4 gap-y-1.5 sm:grid-cols-[8rem_1fr_8rem_1fr]">
                <dt className="text-muted-foreground">Posting date</dt>
                <dd>{formatDate(first.date)}</dd>
                <dt className="text-muted-foreground">Amount</dt>
                <dd className="tabular-nums">{formatINR(amount)}</dd>
                {source?.type === "adjustment" && adjustment ? (
                  <>
                    <dt className="text-muted-foreground">From user</dt>
                    <dd>{adjustment.from}</dd>
                    <dt className="text-muted-foreground">To user</dt>
                    <dd>{adjustment.to}</dd>
                  </>
                ) : source?.type === "payment" ? (
                  <>
                    <dt className="text-muted-foreground">User</dt>
                    <dd>{first.employee}</dd>
                  </>
                ) : null}
                {source?.type === "vendor" && (
                  <>
                    <dt className="text-muted-foreground">Category</dt>
                    <dd>{first.category}</dd>
                  </>
                )}
                <dt className="text-muted-foreground">Reference</dt>
                <dd>{first.reference || "—"}</dd>
                <dt className="text-muted-foreground">Created by</dt>
                <dd>{createdBy(first)}</dd>
                <dt className="text-muted-foreground">Status</dt>
                <dd>{reversed ? "Reversed" : "Posted"}</dd>
                <dt className="text-muted-foreground">Description</dt>
                <dd className="sm:col-span-3">{first.description}</dd>
              </dl>
              <div className="overflow-x-auto rounded-md border">
                <table className="w-full text-[13px]">
                  <thead className="bg-muted/40 text-left text-muted-foreground">
                    <tr>
                      <th className="px-3 py-1.5 font-medium">Entry</th>
                      <th className="px-3 py-1.5 font-medium">Line</th>
                      <th className="px-3 py-1.5 font-medium">User</th>
                      <th className="px-3 py-1.5 font-medium">Created by</th>
                      <th className="px-3 py-1.5 text-right font-medium">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...originals, ...reversals].map((l) => (
                      <tr key={l.entryNo} className="border-t">
                        <td className="px-3 py-1.5 tabular-nums text-muted-foreground">
                          {l.entryNo}
                        </td>
                        <td className="px-3 py-1.5">{l.reversal ? "Reversal" : "Original"}</td>
                        <td className="px-3 py-1.5">{l.employee || "—"}</td>
                        <td className="px-3 py-1.5">{createdBy(l)}</td>
                        <td
                          className={cn(
                            "px-3 py-1.5 text-right tabular-nums",
                            l.credit > 0 && "text-destructive",
                          )}
                        >
                          {formatINR(l.debit - l.credit)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {reversals[0] && (
                <p className="text-muted-foreground">
                  Reversed on {formatDateTime(reversals[0].approvedAt)} by {createdBy(reversals[0])}
                  .
                </p>
              )}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">This entry is not in the current view.</p>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={onClose}>
              Close
            </Button>
            {first && source && !reversed && canReverse && (
              <Button
                variant="destructive"
                className="gap-1.5"
                onClick={() =>
                  setTarget({
                    type: source.type,
                    id: source.id,
                    documentNo: first.documentNo,
                    date: first.date,
                    amount,
                    effects: effects(),
                  })
                }
              >
                <Undo2 className="size-4" /> Reverse
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ReverseDialog target={target} onClose={() => setTarget(null)} onDone={onClose} />
    </>
  );
}
