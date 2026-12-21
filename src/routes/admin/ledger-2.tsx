import { useQueryClient } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { ArrowDown, ArrowUp, Download, FilterX, Printer, RefreshCw } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { RibbonAction, RibbonSeparator, EmptyState } from "@/components/bc/page";
import { NoAccess } from "@/components/no-access";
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
import { useAuth } from "@/lib/auth";
import { downloadText, printPage } from "@/lib/export";
import {
  DEFAULT_PLUTO_FILTERS,
  PLUTO_PAGE,
  plutoLedgerCsv,
  usePlutoLedger,
  usePlutoLedgerDocument,
  type PlutoLedgerFilters,
  type PlutoLedgerRow,
  type PlutoSortKey,
} from "@/lib/pluto-ledger";
import { useOrgUsers } from "@/lib/queries";
import { formatDate, formatDateTime, formatINR, personName } from "@/lib/reimbursement";
import { orgDay } from "@/lib/dates";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/admin/ledger-2")({
  head: () => ({ meta: [{ title: "Ledger 2 — Pluto" }] }),
  component: PlutoLedgerPage,
});

const COLUMNS: Array<{ key: PlutoSortKey; label: string; right?: boolean }> = [
  { key: "posting_date", label: "Posting date" },
  { key: "document_no", label: "Document no." },
  { key: "type_label", label: "Type" },
  { key: "description", label: "Description" },
  { key: "category", label: "Category" },
  { key: "sources", label: "Source" },
  { key: "employee", label: "User" },
  { key: "created_by", label: "Created by" },
  { key: "reference", label: "Reference" },
  { key: "debit", label: "Debit", right: true },
  { key: "credit", label: "Credit", right: true },
  { key: "submitted_at", label: "Submission date" },
  { key: "approved_at", label: "Approval date" },
  { key: "entry_no", label: "Entry", right: true },
  { key: "reversed", label: "Reversed" },
];

const TYPES: Array<{ value: PlutoLedgerFilters["type"]; label: string }> = [
  { value: "", label: "All types" },
  { value: "approved", label: "Approved" },
  { value: "revision", label: "Claim revision" },
  { value: "payment", label: "Payment" },
  { value: "adjustment", label: "Adjustment" },
  { value: "vendor", label: "Vendor payment" },
];

const selectCls =
  "h-7 rounded-sm border bg-background px-2 text-[13px] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring";

function PlutoLedgerPage() {
  const { isAdmin, loading, can, featureOn } = useAuth();
  const queryClient = useQueryClient();
  const [filters, setFilters] = useState<PlutoLedgerFilters>(DEFAULT_PLUTO_FILTERS);
  const [sort, setSort] = useState<{ key: PlutoSortKey; dir: "asc" | "desc" }>({
    key: "posting_date",
    dir: "desc",
  });
  const [limit, setLimit] = useState(PLUTO_PAGE);
  const [openDoc, setOpenDoc] = useState<PlutoLedgerRow | null>(null);
  const [exporting, setExporting] = useState(false);
  const allowed = isAdmin && can("ledger_reports");
  const ledger = usePlutoLedger(allowed, filters, sort, limit);
  const users = useOrgUsers(allowed);

  const rows = ledger.data?.rows ?? [];
  const total = ledger.data?.total ?? 0;
  const atDefault = JSON.stringify(filters) === JSON.stringify(DEFAULT_PLUTO_FILTERS);

  function change(next: Partial<PlutoLedgerFilters>) {
    setFilters((f) => ({ ...f, ...next }));
    setLimit(PLUTO_PAGE);
  }
  function sortBy(key: PlutoSortKey) {
    setSort((s) => ({ key, dir: s.key === key ? (s.dir === "asc" ? "desc" : "asc") : "asc" }));
    setLimit(PLUTO_PAGE);
  }
  async function exportCsv() {
    setExporting(true);
    try {
      downloadText(`pluto-ledger-2-${orgDay()}.csv`, await plutoLedgerCsv(filters, sort));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not export");
    } finally {
      setExporting(false);
    }
  }

  if (loading) return <ListPageSkeleton />;
  if (!isAdmin) return <p className="p-6 text-sm">Only admins can open this page.</p>;
  if (!can("ledger_reports")) return <NoAccess right="ledger_reports" featureOn={featureOn} />;

  const shownDebit = rows.reduce((s, r) => s + Number(r.debit), 0);
  const shownCredit = rows.reduce((s, r) => s + Number(r.credit), 0);

  return (
    <div data-fit-viewport className="flex min-h-0 flex-1 flex-col print:block">
      <div className="flex shrink-0 flex-wrap items-center gap-x-0.5 border-b bg-background px-3 py-1">
        <h1 className="mr-3 text-base font-semibold">Ledger 2</h1>
        <span className="mr-3 hidden text-xs text-muted-foreground md:inline">
          Pluto Ledger: every column comes from the database
        </span>
        <div className="flex flex-wrap items-center gap-0.5 print:hidden">
          <RibbonAction
            icon={FilterX}
            disabled={atDefault}
            onClick={() => {
              setFilters(DEFAULT_PLUTO_FILTERS);
              setLimit(PLUTO_PAGE);
            }}
          >
            Clear filters
          </RibbonAction>
          <RibbonAction icon={RefreshCw} onClick={() => void queryClient.invalidateQueries()}>
            Refresh
          </RibbonAction>
          <RibbonSeparator />
          <RibbonAction
            icon={Download}
            disabled={total === 0 || exporting}
            title="Exports every entry that matches the filters, in the order you see"
            onClick={() => void exportCsv()}
          >
            {exporting ? "Exporting…" : "Export to Excel (CSV)"}
          </RibbonAction>
          <RibbonAction icon={Printer} disabled={rows.length === 0} onClick={printPage}>
            Print / Save as PDF
          </RibbonAction>
        </div>
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-muted/40 px-3 py-1.5 print:hidden">
        <select
          aria-label="Type"
          className={selectCls}
          value={filters.type}
          onChange={(e) => change({ type: e.target.value as PlutoLedgerFilters["type"] })}
        >
          {TYPES.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>
        <select
          aria-label="Reversed"
          className={selectCls}
          value={filters.reversed}
          onChange={(e) => change({ reversed: e.target.value as PlutoLedgerFilters["reversed"] })}
        >
          <option value="no">Reversed: No (hide reversed)</option>
          <option value="yes">Reversed: Yes</option>
          <option value="">Reversed: all entries</option>
        </select>
        <select
          aria-label="User"
          className={selectCls}
          value={filters.employee}
          onChange={(e) => change({ employee: e.target.value })}
        >
          <option value="">All users</option>
          {[...(users.data ?? [])]
            .sort((a, b) => personName(a).localeCompare(personName(b)))
            .map((u) => (
              <option key={u.id} value={u.id}>
                {personName(u)}
              </option>
            ))}
        </select>
        <label className="flex items-center gap-1 text-[13px] text-muted-foreground">
          From
          <Input
            type="date"
            className="h-7 w-36 text-[13px]"
            value={filters.from}
            onChange={(e) => change({ from: e.target.value })}
          />
        </label>
        <label className="flex items-center gap-1 text-[13px] text-muted-foreground">
          To
          <Input
            type="date"
            className="h-7 w-36 text-[13px]"
            value={filters.to}
            onChange={(e) => change({ to: e.target.value })}
          />
        </label>
        <Input
          aria-label="Find entries"
          className="ml-auto h-7 w-56 text-[13px]"
          placeholder="Find entries…"
          value={filters.find}
          onChange={(e) => change({ find: e.target.value })}
        />
      </div>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background print:block">
        {ledger.isLoading ? (
          <TableSkeleton rows={14} cols={8} />
        ) : ledger.isError ? (
          <EmptyState>Could not load the ledger. Try Refresh.</EmptyState>
        ) : rows.length === 0 ? (
          <EmptyState>No entries match.</EmptyState>
        ) : (
          <Table
            containerClassName="min-h-0 flex-1 overscroll-contain print:overflow-visible"
            className="[&_td]:h-7 [&_td]:py-0 [&_td]:whitespace-nowrap"
          >
            <TableHeader className="sticky top-0 z-10 bg-muted shadow-[inset_0_-1px_0_var(--color-border)]">
              <TableRow className="hover:bg-transparent">
                {COLUMNS.map((c) => {
                  const active = sort.key === c.key;
                  return (
                    <TableHead
                      key={c.key}
                      aria-sort={
                        active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"
                      }
                      className={cn("h-8", c.right && "text-right")}
                    >
                      <button
                        type="button"
                        onClick={() => sortBy(c.key)}
                        className={cn(
                          "inline-flex items-center gap-1 hover:text-primary",
                          c.right && "flex-row-reverse",
                        )}
                      >
                        {c.label}
                        {active &&
                          (sort.dir === "asc" ? (
                            <ArrowUp className="size-3" />
                          ) : (
                            <ArrowDown className="size-3" />
                          ))}
                      </button>
                    </TableHead>
                  );
                })}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.entry_no} className="cursor-default">
                  <TableCell>{formatDate(r.posting_date)}</TableCell>
                  <TableCell>
                    <button
                      type="button"
                      className="font-mono text-xs text-primary underline-offset-2 hover:underline"
                      onClick={() => setOpenDoc(r)}
                    >
                      {r.document_no}
                    </button>
                  </TableCell>
                  <TableCell>{r.type_label}</TableCell>
                  <TableCell className="max-w-[28rem] truncate" title={r.description}>
                    {r.description}
                  </TableCell>
                  <TableCell>{r.category}</TableCell>
                  <TableCell>{r.sources}</TableCell>
                  <TableCell>{r.employee}</TableCell>
                  <TableCell>{r.created_by}</TableCell>
                  <TableCell>{r.reference ?? ""}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {Number(r.debit) ? formatINR(r.debit) : ""}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {Number(r.credit) ? formatINR(r.credit) : ""}
                  </TableCell>
                  <TableCell>{formatDateTime(r.submitted_at)}</TableCell>
                  <TableCell>{formatDateTime(r.approved_at)}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.entry_no}</TableCell>
                  <TableCell className={r.reversed ? "font-medium text-destructive" : undefined}>
                    {r.reversed ? "Yes" : "No"}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
            <tfoot className="sticky bottom-0 z-10 bg-muted text-[13px] font-semibold shadow-[inset_0_1px_0_var(--color-border)]">
              <tr>
                <td className="h-8 whitespace-nowrap px-3" colSpan={9}>
                  Showing {rows.length} of {total} {total === 1 ? "entry" : "entries"}
                  {rows.length < total && (
                    <button
                      type="button"
                      className="ml-3 font-normal text-primary underline-offset-2 hover:underline print:hidden"
                      onClick={() => setLimit((l) => l + PLUTO_PAGE)}
                    >
                      Show more
                    </button>
                  )}
                </td>
                <td className="h-8 whitespace-nowrap px-3 text-right tabular-nums">
                  {formatINR(shownDebit)}
                </td>
                <td className="h-8 whitespace-nowrap px-3 text-right tabular-nums">
                  {formatINR(shownCredit)}
                </td>
                <td colSpan={4} />
              </tr>
            </tfoot>
          </Table>
        )}
      </div>
      <DocumentCard row={openDoc} onClose={() => setOpenDoc(null)} />
    </div>
  );
}

/** A document: its lines (the entry and, if reversed, the reversal), read from the database. */
function DocumentCard({ row, onClose }: { row: PlutoLedgerRow | null; onClose: () => void }) {
  const lines = usePlutoLedgerDocument(row ? { type: row.source_type, id: row.source_id } : null);
  return (
    <Dialog open={!!row} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>
            {row?.document_no} · {row?.type_label}
          </DialogTitle>
        </DialogHeader>
        {lines.isLoading ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-1.5">Entry</th>
                  <th className="px-3 py-1.5">Line</th>
                  <th className="px-3 py-1.5">User</th>
                  <th className="px-3 py-1.5">Description</th>
                  <th className="px-3 py-1.5 text-right">Debit</th>
                  <th className="px-3 py-1.5 text-right">Credit</th>
                  <th className="px-3 py-1.5">Created by</th>
                </tr>
              </thead>
              <tbody>
                {(lines.data ?? []).map((l) => (
                  <tr key={l.entry_no} className="border-t">
                    <td className="px-3 py-1.5 tabular-nums">{l.entry_no}</td>
                    <td className="px-3 py-1.5">{l.is_reversal ? "Reversal" : "Original"}</td>
                    <td className="px-3 py-1.5">{l.employee}</td>
                    <td className="px-3 py-1.5">{l.description}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">
                      {Number(l.debit) ? formatINR(l.debit) : ""}
                    </td>
                    <td className="px-3 py-1.5 text-right tabular-nums">
                      {Number(l.credit) ? formatINR(l.credit) : ""}
                    </td>
                    <td className="px-3 py-1.5">{l.created_by}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <DialogFooter>
          {row?.claim_id && (
            <Button asChild variant="outline">
              <Link to="/admin/claims/$id" params={{ id: row.claim_id }}>
                Open claim
              </Link>
            </Button>
          )}
          <Button onClick={onClose}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
