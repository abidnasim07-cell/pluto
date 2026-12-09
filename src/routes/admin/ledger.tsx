import { useQuery } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { Download, Printer } from "lucide-react";
import { useMemo, useState } from "react";

import {
  EmptyState,
  FilterTabs,
  ListSurface,
  PageHeader,
  RibbonAction,
} from "@/components/bc/page";
import { ListPageSkeleton, TableSkeleton } from "@/components/skeletons";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useAuth } from "@/lib/auth";
import { downloadText, printPage } from "@/lib/export";
import { cn } from "@/lib/utils";
import {
  LEDGER_TYPE_LABEL,
  buildLedger,
  ledgerToCsv,
  type LedgerApproval,
  type LedgerType,
} from "@/lib/ledger";
import {
  useAdjustments,
  useEmployeePayments,
  useLedgerApprovals,
  useLedgerRevisions,
  useVendorPayments,
} from "@/lib/queries";
import {
  db,
  formatDate,
  formatDateTime,
  formatINR,
  personName,
  sumAmounts,
  type Claim,
} from "@/lib/reimbursement";

export const Route = createFileRoute("/admin/ledger")({
  head: () => ({ meta: [{ title: "Ledger — Pluto" }] }),
  component: LedgerPage,
});

type View = "all" | LedgerType;

function LedgerPage() {
  const { isAdmin, loading } = useAuth();
  const [view, setView] = useState<View>("all");
  const [employee, setEmployee] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [filter, setFilter] = useState("");

  const payments = useEmployeePayments(isAdmin);
  const adjustments = useAdjustments(isAdmin);
  const vendors = useVendorPayments(isAdmin);
  const approvals = useLedgerApprovals(isAdmin);
  const revisions = useLedgerRevisions(isAdmin);
  const q = {
    isLoading:
      approvals.isLoading ||
      payments.isLoading ||
      adjustments.isLoading ||
      vendors.isLoading ||
      revisions.isLoading,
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
      ),
    [approvals.data, payments.data, adjustments.data, vendors.data, revisions.data, employee],
  );
  const shown = useMemo(() => {
    const text = filter.trim().toLowerCase();
    // Latest posting date on top. Entry numbers stay in posting order.
    const newestFirst = [...ledger].sort(
      (a, b) => b.date.slice(0, 10).localeCompare(a.date.slice(0, 10)) || b.entryNo - a.entryNo,
    );
    return newestFirst.filter((e) => {
      const day = e.date.slice(0, 10);
      if (view !== "all" && e.type !== view) return false;
      if (from && day < from) return false;
      if (to && day > to) return false;
      return (
        !text ||
        e.description.toLowerCase().includes(text) ||
        e.category.toLowerCase().includes(text) ||
        e.employee.toLowerCase().includes(text) ||
        e.documentNo.toLowerCase().includes(text) ||
        (e.reference ?? "").toLowerCase().includes(text)
      );
    });
  }, [ledger, view, from, to, filter]);

  if (loading) return <ListPageSkeleton />;
  if (!isAdmin) return <p className="p-6 text-sm">Only admins can open this page.</p>;

  const net = sumAmounts(shown.map((e) => ({ amount: e.debit - e.credit })));
  const count = (t: View) =>
    t === "all" ? ledger.length : ledger.filter((e) => e.type === t).length;

  function exportCsv() {
    downloadText(`pluto-ledger-${new Date().toISOString().slice(0, 10)}.csv`, ledgerToCsv(shown));
  }

  return (
    <>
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
        ]}
      />
      <ListSurface>
        <div className="flex flex-wrap items-center gap-2 border-b p-2 text-[13px]">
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
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Posting date</TableHead>
                <TableHead>Document no.</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Description</TableHead>
                <TableHead>Category</TableHead>
                <TableHead>User</TableHead>
                <TableHead>Approved by</TableHead>
                <TableHead>Reference</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                <TableHead>Submission date</TableHead>
                <TableHead>Approval date</TableHead>
                <TableHead className="w-16">Entry</TableHead>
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
                    ) : (
                      <span className="font-mono text-xs">{e.documentNo}</span>
                    )}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">{LEDGER_TYPE_LABEL[e.type]}</TableCell>
                  <TableCell className="max-w-64 truncate">{e.description}</TableCell>
                  <TableCell className="max-w-48 truncate">{e.category}</TableCell>
                  <TableCell>{e.employee}</TableCell>
                  <TableCell>{e.approvedBy}</TableCell>
                  <TableCell>{e.reference ?? ""}</TableCell>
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
                  <TableCell className="tabular-nums text-muted-foreground">{e.entryNo}</TableCell>
                </TableRow>
              ))}
            </TableBody>
            <tfoot className="border-t bg-muted/40 text-[13px] font-semibold">
              <tr>
                <td className="px-3 py-1.5" colSpan={8}>
                  Total · {shown.length} {shown.length === 1 ? "entry" : "entries"}
                </td>
                <td className="px-3 py-1.5 text-right tabular-nums">{formatINR(net)}</td>
                <td className="px-3 py-1.5" colSpan={3} />
              </tr>
            </tfoot>
          </Table>
        )}
      </ListSurface>
    </>
  );
}
