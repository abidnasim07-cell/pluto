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
import { memo, useCallback, useDeferredValue, useEffect, useMemo, useState } from "react";

import { LedgerFilterRow } from "@/components/ledger-filters";
import {
  EmptyState,
  FilterTabs,
  FindBox,
  ListPage,
  ListSurface,
  PageHeader,
  PageNote,
  RibbonAction,
  ribbonButton,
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
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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
import { useGradualRows } from "@/lib/use-gradual-rows";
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
  withView,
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
  { id: "date", label: "Expense date" },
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
  const [filtersOpen, setFiltersOpen] = useState(true);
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
  const cols = useMemo(() => COLUMNS.filter((c) => !hidden.includes(c.id)), [hidden]);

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
  // The filter boxes answer every key at once; the table catches up when the ledger is long.
  const applied = useDeferredValue(filters);
  const shown = useMemo(
    () => sortLedger(filterLedger(ledger, applied), sort.key, sort.dir),
    [ledger, applied, sort],
  );
  const rows = useGradualRows(shown);
  const openEntry = useCallback(
    (e: LedgerEntry) => {
      if (e.claimId) void navigate({ to: "/admin/claims/$id", params: { id: e.claimId } });
      else if (e.source) setOpenDoc(e.source);
    },
    [navigate],
  );

  if (loading) return <ListPageSkeleton />;
  if (!isAdmin) return <PageNote>Only admins can open this page.</PageNote>;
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
  function clearFilters() {
    setFilters((f) => ({ ...DEFAULT_FILTERS, view: f.view }));
    setEmployee("");
  }
  function sortBy(key: SortKey) {
    setSort((s) => ({ key, dir: s.key === key ? (s.dir === "asc" ? "desc" : "asc") : "asc" }));
  }

  const amountAt = cols.findIndex((c) => c.id === "amount");

  return (
    <ListPage>
      <PageHeader title="Ledger entries">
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
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className={ribbonButton}>
              <Columns3 aria-hidden className="size-4" /> Columns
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
      </PageHeader>
      <FilterTabs
        value={filters.view}
        onChange={(view) => setFilters((f) => withView(f, view))}
        tabs={views}
        right={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              aria-expanded={filtersOpen}
              className={ribbonButton}
              onClick={() => setFiltersOpen((o) => !o)}
            >
              <Filter aria-hidden className="size-4" />
              Filters{filterCount > 0 ? ` (${filterCount})` : ""}
            </button>
            <RibbonAction icon={FilterX} disabled={atDefault} onClick={clearFilters}>
              Clear filters
            </RibbonAction>
            <FindBox
              className="sm:w-52"
              label="Find entries"
              value={filters.find}
              onChange={(find) => setFilters((f) => ({ ...f, find }))}
            />
          </div>
        }
      />
      {filtersOpen && (
        <LedgerFilterRow
          filters={filters}
          onChange={setFilters}
          people={people}
          employee={employee}
          onEmployee={setEmployee}
        />
      )}
      <ListSurface>
        {isLoading ? (
          <TableSkeleton rows={14} cols={8} />
        ) : shown.length === 0 ? (
          <EmptyState>{ledger.length === 0 ? "No entries yet." : "No entries match."}</EmptyState>
        ) : (
          <Table
            containerClassName="print:overflow-visible"
            className="text-[13px] [&_td]:h-9 [&_td]:py-0 [&_td]:whitespace-nowrap"
          >
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                {cols.map((c) => {
                  const active = sort.key === c.id;
                  return (
                    <TableHead
                      key={c.id}
                      aria-sort={
                        active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"
                      }
                      className={cn("whitespace-nowrap", c.right && "text-right")}
                    >
                      <button
                        type="button"
                        onClick={() => sortBy(c.id)}
                        className={cn(
                          "inline-flex cursor-pointer items-center gap-1 hover:text-primary",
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
              {rows.map((e) => (
                <LedgerRow
                  key={e.entryNo}
                  e={e}
                  cols={cols}
                  selected={selected === e.entryNo}
                  onSelect={setSelected}
                  onOpen={openEntry}
                  onOpenDoc={setOpenDoc}
                />
              ))}
            </TableBody>
            <tfoot className="border-t bg-muted font-semibold">
              <tr>
                {amountAt < 0 ? (
                  <td className="h-10 px-4" colSpan={Math.max(cols.length, 1)}>
                    Total · {shown.length} {shown.length === 1 ? "entry" : "entries"} ·{" "}
                    {formatINR(net)}
                  </td>
                ) : (
                  <>
                    {amountAt > 0 && (
                      <td className="h-10 whitespace-nowrap px-4" colSpan={amountAt}>
                        Total · {shown.length} {shown.length === 1 ? "entry" : "entries"}
                      </td>
                    )}
                    <td className="h-10 whitespace-nowrap px-4 text-right tabular-nums">
                      {formatINR(net)}
                    </td>
                    {cols.length - amountAt - 1 > 0 && <td colSpan={cols.length - amountAt - 1} />}
                  </>
                )}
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
    </ListPage>
  );
}

/** One line of the ledger. Memoised: selecting a line redraws two rows, not the whole ledger. */
const LedgerRow = memo(function LedgerRow({
  e,
  cols,
  selected,
  onSelect,
  onOpen,
  onOpenDoc,
}: {
  e: LedgerEntry;
  cols: typeof COLUMNS;
  selected: boolean;
  onSelect: (entryNo: number) => void;
  onOpen: (e: LedgerEntry) => void;
  onOpenDoc: (s: { type: LedgerSource; id: string }) => void;
}) {
  return (
    <TableRow
      tabIndex={0}
      aria-selected={selected}
      data-state={selected ? "selected" : undefined}
      onClick={() => onSelect(e.entryNo)}
      onDoubleClick={() => onOpen(e)}
      onKeyDown={(ev) => {
        if (ev.target !== ev.currentTarget) return;
        if (ev.key === " ") {
          ev.preventDefault();
          onSelect(e.entryNo);
        } else if (ev.key === "Enter") onOpen(e);
      }}
      className="cursor-default"
    >
      {cols.map((c) => (
        <LedgerCell key={c.id} col={c.id} e={e} onOpenDoc={onOpenDoc} />
      ))}
    </TableRow>
  );
});

const linkCls = "cursor-pointer font-mono text-primary underline-offset-2 hover:underline";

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
            <span className="font-mono">{e.documentNo}</span>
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
            <span className="mr-1.5 rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-medium text-red-900">
              Reversal
            </span>
          )}
          {e.reversed && (
            <span className="mr-1.5 rounded-full bg-secondary px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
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
                <span className="rounded-full bg-secondary px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                  Reversed
                </span>
              )}
            </DialogTitle>
          </DialogHeader>
          {first ? (
            <div className="space-y-4 text-[13px]">
              <dl className="grid grid-cols-[8rem_1fr] gap-x-4 gap-y-1.5 sm:grid-cols-[8rem_1fr_8rem_1fr]">
                <dt className="text-muted-foreground">Expense date</dt>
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
                <dt className="text-muted-foreground sm:col-start-1">Description</dt>
                <dd className="sm:col-span-3">{first.description}</dd>
              </dl>
              <div className="overflow-x-auto rounded-xl border">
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
