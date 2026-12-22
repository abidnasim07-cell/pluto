import { useQueryClient } from "@tanstack/react-query";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import {
  ArrowDown,
  ArrowUp,
  Columns3,
  Download,
  ExternalLink,
  Filter,
  FilterX,
  Printer,
  RefreshCw,
  Undo2,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { LedgerPane } from "@/components/ledger-pane";
import { EmptyState, RibbonAction, RibbonSeparator } from "@/components/bc/page";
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
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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
  type LedgerEntry,
  type LedgerSource,
} from "@/lib/ledger";
import {
  DEFAULT_FILTERS,
  activeFilterCount,
  isReversedEntry,
  filterLedger,
  sortLedger,
  type LedgerFilters,
  type SortDir,
  type SortKey,
} from "@/lib/ledger-filter";
import {
  useAdjustments,
  useEmployeePayments,
  useLedgerApprovals,
  useLedgerReversals,
  useLedgerLines,
  useLedgerRevisions,
  useVendorPayments,
} from "@/lib/queries";
import { formatDate, formatDateTime, formatINR, sumAmounts } from "@/lib/reimbursement";
import { orgDay } from "@/lib/dates";

export const Route = createFileRoute("/admin/ledger")({
  head: () => ({ meta: [{ title: "Ledger — Pluto" }] }),
  component: LedgerPage,
});

type ColId =
  | "date"
  | "documentNo"
  | "type"
  | "description"
  | "category"
  | "sources"
  | "employee"
  | "createdBy"
  | "reference"
  | "amount"
  | "submittedAt"
  | "approvedAt"
  | "entryNo"
  | "reversed";

const COLUMNS: Array<{ id: ColId; label: string; right?: boolean }> = [
  { id: "date", label: "Posting date" },
  { id: "documentNo", label: "Document no." },
  { id: "type", label: "Type" },
  { id: "description", label: "Description" },
  { id: "category", label: "Category" },
  { id: "sources", label: "Source" },
  { id: "employee", label: "User" },
  { id: "createdBy", label: "Created by" },
  { id: "reference", label: "Reference" },
  { id: "amount", label: "Amount", right: true },
  { id: "submittedAt", label: "Submission date" },
  { id: "approvedAt", label: "Approval date" },
  { id: "entryNo", label: "Entry", right: true },
  { id: "reversed", label: "Reversed" },
];

const COLS_KEY = "pluto.ledger.hiddenColumns";
const readHidden = (): ColId[] => {
  try {
    const raw = JSON.parse(localStorage.getItem(COLS_KEY) ?? "[]");
    return Array.isArray(raw) ? raw.filter((c): c is ColId => COLUMNS.some((x) => x.id === c)) : [];
  } catch {
    return [];
  }
};

function LedgerPage() {
  const { isAdmin, loading, can, featureOn } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [filters, setFilters] = useState<LedgerFilters>(DEFAULT_FILTERS);
  const [employee, setEmployee] = useState("");
  const [paneOpen, setPaneOpen] = useState(true);
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir }>({ key: "date", dir: "desc" });
  const [selected, setSelected] = useState<number | null>(null);
  const [hidden, setHidden] = useState<ColId[]>([]);
  // Read after mount: the server render has no localStorage.
  useEffect(() => setHidden(readHidden()), []);
  const setColumn = (id: ColId, on: boolean) =>
    setHidden((h) => {
      const next = on ? h.filter((x) => x !== id) : [...h, id];
      try {
        localStorage.setItem(COLS_KEY, JSON.stringify(next));
      } catch {
        /* a private window: the choice just lasts for this visit */
      }
      return next;
    });
  const cols = COLUMNS.filter((c) => !hidden.includes(c.id));

  // The ledger shows reversed entries too, next to their reversal lines.
  const payments = useEmployeePayments(isAdmin, true);
  const adjustments = useAdjustments(isAdmin, true);
  const vendors = useVendorPayments(isAdmin, true);
  const reversals = useLedgerReversals(isAdmin);
  const lines = useLedgerLines(isAdmin);
  const [openDoc, setOpenDoc] = useState<{ type: LedgerSource; id: string } | null>(null);
  const approvals = useLedgerApprovals(isAdmin);
  const revisions = useLedgerRevisions(isAdmin);
  const isLoading =
    approvals.isLoading ||
    payments.isLoading ||
    adjustments.isLoading ||
    vendors.isLoading ||
    revisions.isLoading ||
    reversals.isLoading ||
    lines.isLoading;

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

  // Choosing a user shows that user's lines; Entry No. and Reversed are stored, so they stay the same.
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
        lines.data,
      ),
    [
      approvals.data,
      payments.data,
      adjustments.data,
      vendors.data,
      revisions.data,
      reversals.data,
      lines.data,
      employee,
    ],
  );
  const shown = useMemo(
    () => sortLedger(filterLedger(ledger, filters), sort.key, sort.dir),
    [ledger, filters, sort],
  );

  if (loading) return <ListPageSkeleton />;
  if (!isAdmin) return <p className="p-6 text-sm">Only admins can open this page.</p>;
  if (!can("ledger_reports")) return <NoAccess right="ledger_reports" featureOn={featureOn} />;

  const net = sumAmounts(shown.map((e) => ({ amount: e.debit - e.credit })));
  const count = (t: LedgerFilters["view"]) =>
    t === "all"
      ? ledger.length
      : t === "reversal"
        ? ledger.filter((e) => e.reversal).length
        : ledger.filter((e) => e.type === t).length;
  const views = (
    [
      { id: "all", label: "All" },
      { id: "approved", label: "Approved (+)" },
      { id: "revision", label: "Claim revisions (±)" },
      { id: "payment", label: "Payments (−)" },
      { id: "adjustment", label: "Adjustments" },
      { id: "vendor", label: "Vendor payments (+)" },
      { id: "reversal", label: "Reversals" },
    ] as const
  ).map((v) => ({ ...v, count: count(v.id) }));

  const filterCount = activeFilterCount(filters) + (employee ? 1 : 0);
  // Only the Reversed = No it opens with: nothing to clear.
  const atDefault = filters.reversed === "no" && activeFilterCount(filters) === 1 && !employee;
  const current = shown.find((e) => e.entryNo === selected) ?? null;
  const canOpen = current !== null && (current.claimId !== null || current.source !== undefined);
  const canReverseRow =
    current !== null && current.source !== undefined && !current.reversal && !current.reversed;

  function exportCsv() {
    // What is on the screen: the filtered lines, in the sorted order, with the visible columns.
    downloadText(
      `pluto-ledger-${orgDay()}.csv`,
      ledgerToCsv(
        shown,
        cols.map((c) => c.id),
      ),
    );
  }
  function openEntry(e: LedgerEntry) {
    if (e.claimId) void navigate({ to: "/admin/claims/$id", params: { id: e.claimId } });
    else if (e.source) setOpenDoc(e.source);
  }
  function clearFilters() {
    setFilters((f) => ({ ...DEFAULT_FILTERS, view: f.view }));
    setEmployee("");
  }
  function sortBy(key: SortKey) {
    setSort((s) => ({ key, dir: s.key === key ? (s.dir === "asc" ? "desc" : "asc") : "asc" }));
  }

  const amountAt = cols.findIndex((c) => c.id === "amount");

  return (
    // data-fit-viewport: the shell sizes itself to the window, so only the
    // entries table scrolls (both ways); the ribbon and the left pane stay put.
    <div data-fit-viewport className="flex min-h-0 flex-1 flex-col print:block">
      <div className="flex shrink-0 flex-wrap items-center gap-x-0.5 border-b bg-background px-3 py-1">
        <h1 className="mr-3 text-base font-semibold">Ledger entries</h1>
        <div className="flex flex-wrap items-center gap-0.5 print:hidden">
          <RibbonAction icon={Filter} onClick={() => setPaneOpen((o) => !o)}>
            Filters{filterCount > 0 ? ` (${filterCount})` : ""}
          </RibbonAction>
          <RibbonAction icon={FilterX} disabled={atDefault} onClick={clearFilters}>
            Clear filters
          </RibbonAction>
          <RibbonSeparator />
          <RibbonAction
            icon={ExternalLink}
            disabled={!canOpen}
            title={canOpen ? undefined : "Select an entry first"}
            onClick={() => current && openEntry(current)}
          >
            Open document
          </RibbonAction>
          <RibbonAction
            icon={Undo2}
            tone="danger"
            disabled={!canReverseRow || !can("reverse")}
            title={
              current && !current.source
                ? "Reverse an approval from its claim card"
                : "Select a payment, adjustment or vendor payment"
            }
            onClick={() => current?.source && setOpenDoc(current.source)}
          >
            Reverse…
          </RibbonAction>
          <RibbonSeparator />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="inline-flex items-center gap-1.5 rounded-sm px-2.5 py-1.5 text-[13px] transition-colors hover:bg-accent"
              >
                <Columns3 className="size-4" /> Columns
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuLabel>Show columns</DropdownMenuLabel>
              {COLUMNS.map((c) => (
                <DropdownMenuCheckboxItem
                  key={c.id}
                  checked={!hidden.includes(c.id)}
                  onCheckedChange={(on) => setColumn(c.id, on === true)}
                  onSelect={(ev) => ev.preventDefault()}
                >
                  {c.label}
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <RibbonAction icon={RefreshCw} onClick={() => void queryClient.invalidateQueries()}>
            Refresh
          </RibbonAction>
          <RibbonSeparator />
          <RibbonAction
            icon={Download}
            disabled={shown.length === 0 || cols.length === 0}
            title="Exports the entries and columns you see now"
            onClick={exportCsv}
          >
            Export to Excel (CSV)
          </RibbonAction>
          <RibbonAction icon={Printer} disabled={shown.length === 0} onClick={printPage}>
            Print / Save as PDF
          </RibbonAction>
        </div>
        <Input
          aria-label="Find entries"
          className="ml-auto h-7 w-52 text-[13px] print:hidden"
          placeholder="Find entries…"
          value={filters.find}
          onChange={(e) => setFilters({ ...filters, find: e.target.value })}
        />
      </div>

      <div className="flex min-h-0 flex-1 flex-col bg-background lg:flex-row print:block">
        {paneOpen && (
          <LedgerPane
            views={[...views]}
            filters={filters}
            onChange={setFilters}
            people={people}
            employee={employee}
            onEmployee={setEmployee}
          />
        )}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col print:block">
          {isLoading ? (
            <TableSkeleton rows={14} cols={8} />
          ) : shown.length === 0 ? (
            <EmptyState>{ledger.length === 0 ? "No entries yet." : "No entries match."}</EmptyState>
          ) : (
            <Table
              containerClassName="min-h-0 flex-1 overscroll-contain print:overflow-visible"
              className="[&_td]:h-7 [&_td]:py-0 [&_td]:whitespace-nowrap"
            >
              <TableHeader className="sticky top-0 z-10 bg-muted shadow-[inset_0_-1px_0_var(--color-border)]">
                <TableRow className="hover:bg-transparent">
                  {cols.map((c) => {
                    const active = sort.key === c.id;
                    return (
                      <TableHead
                        key={c.id}
                        aria-sort={
                          active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"
                        }
                        className={cn("h-8", c.right && "text-right", c.id === "entryNo" && "w-16")}
                      >
                        <button
                          type="button"
                          onClick={() => sortBy(c.id)}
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
                {shown.map((e) => (
                  <TableRow
                    key={e.entryNo}
                    data-state={selected === e.entryNo ? "selected" : undefined}
                    onClick={() => setSelected(e.entryNo)}
                    onDoubleClick={() => openEntry(e)}
                    className="cursor-default"
                  >
                    {cols.map((c) => (
                      <LedgerCell key={c.id} col={c.id} e={e} onOpenDoc={setOpenDoc} />
                    ))}
                  </TableRow>
                ))}
              </TableBody>
              <tfoot className="sticky bottom-0 z-10 bg-muted text-[13px] font-semibold shadow-[inset_0_1px_0_var(--color-border)]">
                <tr>
                  {amountAt < 0 ? (
                    <td className="h-8 px-3" colSpan={Math.max(cols.length, 1)}>
                      Total · {shown.length} {shown.length === 1 ? "entry" : "entries"} ·{" "}
                      {formatINR(net)}
                    </td>
                  ) : (
                    <>
                      {amountAt > 0 && (
                        <td className="h-8 whitespace-nowrap px-3" colSpan={amountAt}>
                          Total · {shown.length} {shown.length === 1 ? "entry" : "entries"}
                        </td>
                      )}
                      <td className="h-8 whitespace-nowrap px-3 text-right tabular-nums">
                        {formatINR(net)}
                      </td>
                      {cols.length - amountAt - 1 > 0 && (
                        <td colSpan={cols.length - amountAt - 1} />
                      )}
                    </>
                  )}
                </tr>
              </tfoot>
            </Table>
          )}
        </div>
      </div>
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

const linkCls = "font-mono text-xs text-primary underline-offset-2 hover:underline";

function LedgerCell({
  col,
  e,
  onOpenDoc,
}: {
  col: ColId;
  e: LedgerEntry;
  onOpenDoc: (s: { type: LedgerSource; id: string }) => void;
}) {
  switch (col) {
    case "date":
      return <TableCell>{formatDate(e.date)}</TableCell>;
    case "documentNo":
      return (
        <TableCell>
          {e.claimId ? (
            <Link to="/admin/claims/$id" params={{ id: e.claimId }} className={linkCls}>
              {e.documentNo}
            </Link>
          ) : e.source ? (
            <button type="button" onClick={() => onOpenDoc(e.source!)} className={linkCls}>
              {e.documentNo}
            </button>
          ) : (
            <span className="font-mono text-xs">{e.documentNo}</span>
          )}
        </TableCell>
      );
    case "type":
      return <TableCell>{LEDGER_TYPE_LABEL[e.type]}</TableCell>;
    case "reversed":
      return (
        <TableCell className={isReversedEntry(e) ? "font-medium text-destructive" : undefined}>
          {isReversedEntry(e) ? "Yes" : "No"}
        </TableCell>
      );
    case "description":
      return (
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
      );
    case "category":
      return (
        <TableCell className="max-w-48 truncate" title={e.category}>
          {e.category}
        </TableCell>
      );
    case "sources":
      return (
        <TableCell className="max-w-40 truncate" title={e.sources || undefined}>
          {e.sources || "—"}
        </TableCell>
      );
    case "employee":
      return (
        <TableCell className="max-w-48 truncate" title={e.employee}>
          {e.employee}
        </TableCell>
      );
    case "createdBy":
      return <TableCell className="max-w-48 truncate">{createdBy(e)}</TableCell>;
    case "reference":
      return (
        <TableCell className="max-w-48 truncate" title={e.reference ?? undefined}>
          {e.reference ?? ""}
        </TableCell>
      );
    case "amount":
      return (
        <TableCell className={cn("text-right tabular-nums", e.credit > 0 && "text-destructive")}>
          {formatINR(e.debit - e.credit)}
        </TableCell>
      );
    case "submittedAt":
      return <TableCell>{formatDateTime(e.submittedAt)}</TableCell>;
    case "approvedAt":
      return <TableCell>{formatDateTime(e.approvedAt)}</TableCell>;
    case "entryNo":
      return (
        <TableCell className="text-right tabular-nums text-muted-foreground">{e.entryNo}</TableCell>
      );
  }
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
