import { Link } from "@tanstack/react-router";
import { Download, Maximize2, Minimize2 } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { Cue, EmptyState, FilterTabs, PageHeader, RibbonAction } from "@/components/bc/page";
import { StatusBadge } from "@/components/status-badge";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { downloadCsv } from "@/lib/export";
import { LEDGER_TYPE_LABEL, createdBy, type LedgerEntry } from "@/lib/ledger";
import { STATUS_LABEL, formatDate, formatINR, type ClaimStatus } from "@/lib/reimbursement";
import { cutOf, spendOf, type Report, type ReportItem, type UserRow } from "@/lib/report";
import { cn } from "@/lib/utils";

export type DetailKind = "claimed" | "approved" | "cut" | "paid" | "due" | "direct" | "total";

const num = "text-right tabular-nums";
const total = (xs: number[]) => Math.round(xs.reduce((a, b) => a + Math.round(b * 100), 0)) / 100;

/** Document number styled like the Ledger page: mono, a link when it belongs to a claim. */
function DocNo({ claimId, children }: { claimId: string | null; children: ReactNode }) {
  if (!claimId) return <span className="font-mono text-xs">{children}</span>;
  return (
    <Link
      to="/admin/claims/$id"
      params={{ id: claimId }}
      className="font-mono text-xs text-primary underline-offset-2 hover:underline"
    >
      {children}
    </Link>
  );
}

/** Total line under a table, the same as the Ledger page footer. */
function Footer({
  count,
  noun,
  before,
  amount,
  after = 0,
}: {
  count: number;
  noun: [string, string];
  before: number;
  amount: number;
  after?: number;
}) {
  return (
    <tfoot className="border-t bg-muted/40 text-[13px] font-semibold">
      <tr>
        <td className="px-3 py-1.5" colSpan={before}>
          Total · {count} {count === 1 ? noun[0] : noun[1]}
        </td>
        <td className={cn("px-3 py-1.5", num, amount < 0 && "text-destructive")}>
          {formatINR(amount)}
        </td>
        {after > 0 && <td className="px-3 py-1.5" colSpan={after} />}
      </tr>
    </tfoot>
  );
}

/**
 * Expense lines. With `approved`, the amount is what was approved (less than claimed on cut lines,
 * which also show the claimed amount and the reason).
 */
function ItemsTable({ items, approved }: { items: ReportItem[]; approved?: boolean }) {
  if (items.length === 0) return <EmptyState>No lines in this view.</EmptyState>;
  const value = (i: ReportItem) => (approved ? spendOf(i) : i.amount);
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Expense date</TableHead>
          <TableHead>Document no.</TableHead>
          <TableHead>Description</TableHead>
          <TableHead>Category</TableHead>
          <TableHead>User</TableHead>
          <TableHead>Status</TableHead>
          <TableHead className="text-right">Amount</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {items.map((i, n) => (
          <TableRow key={`${i.claimId}-${n}`}>
            <TableCell className="whitespace-nowrap">{formatDate(i.date)}</TableCell>
            <TableCell>
              <DocNo claimId={i.claimId}>{i.documentNo ?? "Claim"}</DocNo>
            </TableCell>
            <TableCell className="max-w-64 truncate" title={i.description}>
              {i.description}
              {approved && cutOf(i) > 0 && (
                <span className="block truncate text-[12px] text-amber-800 dark:text-amber-300">
                  Part approved, claimed {formatINR(i.amount)}
                  {i.cutReason ? ` · ${i.cutReason}` : ""}
                </span>
              )}
            </TableCell>
            <TableCell className="max-w-48 truncate">{i.category}</TableCell>
            <TableCell>{i.employee}</TableCell>
            <TableCell>
              <StatusBadge status={i.status} />
            </TableCell>
            <TableCell className={num}>{formatINR(value(i))}</TableCell>
          </TableRow>
        ))}
      </TableBody>
      <Footer
        count={items.length}
        noun={["line", "lines"]}
        before={6}
        amount={total(items.map(value))}
      />
    </Table>
  );
}

/** Lines approved for less than claimed: claimed, approved, the cut and the approver's reason. */
function CutTable({ items }: { items: ReportItem[] }) {
  if (items.length === 0) return <EmptyState>No lines were cut in this view.</EmptyState>;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Expense date</TableHead>
          <TableHead>Document no.</TableHead>
          <TableHead>Description</TableHead>
          <TableHead>Reason for cut</TableHead>
          <TableHead>User</TableHead>
          <TableHead className="text-right">Claimed</TableHead>
          <TableHead className="text-right">Approved</TableHead>
          <TableHead className="text-right">Not approved</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {items.map((i, n) => (
          <TableRow key={`${i.claimId}-${n}`}>
            <TableCell className="whitespace-nowrap">{formatDate(i.date)}</TableCell>
            <TableCell>
              <DocNo claimId={i.claimId}>{i.documentNo ?? "Claim"}</DocNo>
            </TableCell>
            <TableCell className="max-w-56 truncate" title={i.description}>
              {i.description}
              <span className="block text-[12px] text-muted-foreground">{i.category}</span>
            </TableCell>
            <TableCell className="max-w-72 whitespace-normal">{i.cutReason || "—"}</TableCell>
            <TableCell>{i.employee}</TableCell>
            <TableCell className={num}>{formatINR(i.amount)}</TableCell>
            <TableCell className={num}>{formatINR(spendOf(i))}</TableCell>
            <TableCell className={cn(num, "font-medium text-amber-800 dark:text-amber-300")}>
              {formatINR(cutOf(i))}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
      <tfoot className="border-t bg-muted/40 text-[13px] font-semibold">
        <tr>
          <td className="px-3 py-1.5" colSpan={5}>
            Total · {items.length} {items.length === 1 ? "line" : "lines"}
          </td>
          <td className={cn("px-3 py-1.5", num)}>{formatINR(total(items.map((i) => i.amount)))}</td>
          <td className={cn("px-3 py-1.5", num)}>{formatINR(total(items.map(spendOf)))}</td>
          <td className={cn("px-3 py-1.5", num)}>{formatINR(total(items.map(cutOf)))}</td>
        </tr>
      </tfoot>
    </Table>
  );
}

/** Ledger lines with the Ledger page's columns. For Paid the amount is what each line adds to paid. */
function EntriesTable({
  entries,
  paid,
  direct,
}: {
  entries: LedgerEntry[];
  paid?: boolean;
  /** Vendor payments: shown as positive spend, with category and no user. */
  direct?: boolean;
}) {
  if (entries.length === 0) return <EmptyState>No ledger entries in this view.</EmptyState>;
  const value = (e: LedgerEntry) =>
    direct ? e.credit - e.debit : paid ? e.credit - e.debit : e.debit - e.credit;
  const showCategory = !paid || direct;
  const showUser = !direct;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Posting date</TableHead>
          <TableHead>Document no.</TableHead>
          <TableHead>Type</TableHead>
          <TableHead>Description</TableHead>
          {showCategory && <TableHead>Category</TableHead>}
          {showUser && <TableHead>User</TableHead>}
          <TableHead>Created by</TableHead>
          <TableHead>Reference</TableHead>
          <TableHead className="text-right">Amount</TableHead>
          <TableHead className="w-16">Entry</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {entries.map((e) => (
          <TableRow key={e.entryNo}>
            <TableCell className="whitespace-nowrap">{formatDate(e.date)}</TableCell>
            <TableCell>
              <DocNo claimId={e.claimId}>{e.documentNo}</DocNo>
            </TableCell>
            <TableCell>{LEDGER_TYPE_LABEL[e.type]}</TableCell>
            <TableCell className="max-w-64 truncate" title={e.description}>
              {e.description}
            </TableCell>
            {showCategory && <TableCell className="max-w-48 truncate">{e.category}</TableCell>}
            {showUser && <TableCell>{e.employee}</TableCell>}
            <TableCell>{createdBy(e)}</TableCell>
            <TableCell>{e.reference ?? ""}</TableCell>
            <TableCell className={cn(num, value(e) < 0 && "text-destructive")}>
              {formatINR(value(e))}
            </TableCell>
            <TableCell className="tabular-nums text-muted-foreground">{e.entryNo}</TableCell>
          </TableRow>
        ))}
      </TableBody>
      <Footer
        count={entries.length}
        noun={["entry", "entries"]}
        before={6 + (showCategory ? 1 : 0) + (showUser ? 1 : 0)}
        amount={total(entries.map(value))}
        after={1}
      />
    </Table>
  );
}

/** Per user: approved, paid and due (positive) or advance (negative), from the ledger. */
function DueTable({ users, onPickUser }: { users: UserRow[]; onPickUser: (id: string) => void }) {
  if (users.length === 0) return <EmptyState>Nothing due and no advances in this view.</EmptyState>;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>User</TableHead>
          <TableHead>Position</TableHead>
          <TableHead className="text-right">Approved</TableHead>
          <TableHead className="text-right">Paid</TableHead>
          <TableHead className="text-right">Due</TableHead>
          <TableHead className="text-right">Advance</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {users.map((u) => (
          <TableRow key={u.id}>
            <TableCell>
              <button
                type="button"
                onClick={() => onPickUser(u.id)}
                title="Filter the report by this user"
                className="text-primary underline-offset-2 hover:underline"
              >
                {u.label}
              </button>
            </TableCell>
            <TableCell>
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 text-[11px] font-semibold",
                  u.due > 0 ? "bg-orange-100 text-orange-800" : "bg-emerald-100 text-emerald-800",
                )}
              >
                {u.due > 0 ? "Due" : "Advance"}
              </span>
            </TableCell>
            <TableCell className={num}>{formatINR(u.approved)}</TableCell>
            <TableCell className={num}>{formatINR(u.paid)}</TableCell>
            <TableCell className={num}>{u.due > 0 ? formatINR(u.due) : ""}</TableCell>
            <TableCell className={num}>{u.due < 0 ? formatINR(-u.due) : ""}</TableCell>
          </TableRow>
        ))}
      </TableBody>
      <tfoot className="border-t bg-muted/40 text-[13px] font-semibold">
        <tr>
          <td className="px-3 py-1.5" colSpan={2}>
            Total · {users.length} {users.length === 1 ? "user" : "users"}
          </td>
          <td className={cn("px-3 py-1.5", num)}>
            {formatINR(total(users.map((u) => u.approved)))}
          </td>
          <td className={cn("px-3 py-1.5", num)}>{formatINR(total(users.map((u) => u.paid)))}</td>
          <td className={cn("px-3 py-1.5", num)}>
            {formatINR(total(users.filter((u) => u.due > 0).map((u) => u.due)))}
          </td>
          <td className={cn("px-3 py-1.5", num)}>
            {formatINR(-total(users.filter((u) => u.due < 0).map((u) => u.due)))}
          </td>
        </tr>
      </tfoot>
    </Table>
  );
}

const itemsCsv = (xs: ReportItem[]) => [
  [
    "Expense date",
    "Document no.",
    "Description",
    "Category",
    "User",
    "Status",
    "Claimed (INR)",
    "Approved (INR)",
    "Reason for cut",
  ],
  ...xs.map((i) => [
    i.date,
    i.documentNo ?? "",
    i.description ?? "",
    i.category,
    i.employee,
    STATUS_LABEL[i.status],
    i.amount.toFixed(2),
    i.status === "approved" ? spendOf(i).toFixed(2) : "",
    i.cutReason ?? "",
  ]),
];
const entriesCsv = (xs: LedgerEntry[], paid: boolean) => [
  [
    "Posting date",
    "Document no.",
    "Type",
    "Description",
    "Category",
    "User",
    "Reference",
    "Amount (INR)",
    "Entry no.",
  ],
  ...xs.map((e) => [
    e.date.slice(0, 10),
    e.documentNo,
    LEDGER_TYPE_LABEL[e.type],
    e.description,
    e.category,
    e.employee,
    e.reference ?? "",
    (paid ? e.credit - e.debit : e.debit - e.credit).toFixed(2),
    String(e.entryNo),
  ]),
];
const dueCsv = (xs: UserRow[]) => [
  ["User", "Approved (INR)", "Paid (INR)", "Due (INR)", "Advance (INR)"],
  ...xs.map((u) => [
    u.label,
    u.approved.toFixed(2),
    u.paid.toFixed(2),
    u.due > 0 ? u.due.toFixed(2) : "",
    u.due < 0 ? (-u.due).toFixed(2) : "",
  ]),
];

type ClaimedView = "all" | ClaimStatus;
type PaidView = "all" | "payment" | "adjustment";
type DueView = "all" | "due" | "advance";

/** A large window listing exactly what adds up to the Reports tile that was clicked. */
export function ReportDetail({
  kind,
  report,
  filterText,
  onClose,
  onPickUser,
}: {
  kind: DetailKind | null;
  report: Report;
  /** The filters in force, e.g. "All time · Travel". */
  filterText: string;
  onClose: () => void;
  onPickUser: (id: string) => void;
}) {
  const d = report.detail;
  const [claimedView, setClaimedView] = useState<ClaimedView>("all");
  const [paidView, setPaidView] = useState<PaidView>("all");
  const [dueView, setDueView] = useState<DueView>("all");
  // Full screen stays on for the next tile until it is switched off again.
  const [full, setFull] = useState(false);
  // Each time a tile is opened it starts on "All".
  useEffect(() => {
    setClaimedView("all");
    setPaidView("all");
    setDueView("all");
  }, [kind]);

  const claimed = d.claimed.filter((i) => claimedView === "all" || i.status === claimedView);
  const paid = d.paid.filter((e) => paidView === "all" || e.type === paidView);
  const due = (d.due ?? []).filter(
    (u) => dueView === "all" || (dueView === "due" ? u.due > 0 : u.due < 0),
  );
  const dueTotal = total((d.due ?? []).filter((u) => u.due > 0).map((u) => u.due));
  const advanceTotal = -total((d.due ?? []).filter((u) => u.due < 0).map((u) => u.due));
  const net = total([dueTotal, -advanceTotal]);

  let title = "";
  let source = "";
  let csv: (() => void) | null = null;
  let tabs: ReactNode = null;
  let summary: ReactNode = null;
  let body: ReactNode = null;

  if (kind === "claimed") {
    title = "Claimed";
    source = "Expense lines of submitted claims";
    const statuses = (["submitted", "approved", "rejected"] as ClaimStatus[]).filter((s) =>
      d.claimed.some((i) => i.status === s),
    );
    tabs = (
      <FilterTabs<ClaimedView>
        value={claimedView}
        onChange={setClaimedView}
        tabs={[
          { id: "all", label: "All", count: d.claimed.length },
          ...statuses.map((s) => ({
            id: s,
            label: STATUS_LABEL[s],
            count: d.claimed.filter((i) => i.status === s).length,
          })),
        ]}
      />
    );
    csv = () => downloadCsv("claimed", itemsCsv(claimed));
    body = <ItemsTable items={claimed} />;
  } else if (kind === "approved") {
    title = "Approved";
    source = d.approvedEntries
      ? "Approval and claim revision entries from the ledger"
      : "Approved expense lines (the ledger is not split by category or month)";
    csv = () =>
      downloadCsv(
        "approved",
        d.approvedEntries ? entriesCsv(d.approvedEntries, false) : itemsCsv(d.approvedItems),
      );
    body = d.approvedEntries ? (
      <EntriesTable entries={d.approvedEntries} />
    ) : (
      <ItemsTable items={d.approvedItems} approved />
    );
  } else if (kind === "cut") {
    title = "Not approved";
    source = "Lines the approver cut: approved for less than claimed";
    csv = () => downloadCsv("not-approved", itemsCsv(d.cut));
    body = <CutTable items={d.cut} />;
  } else if (kind === "paid") {
    title = "Paid";
    source = "Payment and adjustment entries from the ledger";
    tabs = (
      <FilterTabs<PaidView>
        value={paidView}
        onChange={setPaidView}
        tabs={[
          { id: "all", label: "All", count: d.paid.length },
          {
            id: "payment",
            label: "Payments",
            count: d.paid.filter((e) => e.type === "payment").length,
          },
          {
            id: "adjustment",
            label: "Adjustments",
            count: d.paid.filter((e) => e.type === "adjustment").length,
          },
        ]}
      />
    );
    csv = () => downloadCsv("paid", entriesCsv(paid, true));
    body = <EntriesTable entries={paid} paid />;
  } else if (kind === "direct") {
    title = "Direct spend";
    source = "Vendor payments from the ledger (not tied to any user)";
    csv = () =>
      downloadCsv(
        "direct-spend",
        // credit minus debit: each vendor payment exports as a positive amount spent
        entriesCsv(report.directSpend.entries, true),
      );
    body = <EntriesTable entries={report.directSpend.entries} direct />;
  } else if (kind === "total") {
    title = "Total spend";
    source = "Approved claims plus direct spend (vendor payments)";
    summary = (
      <div className="grid grid-cols-1 gap-3 px-4 pt-4 sm:grid-cols-3 sm:px-6">
        <Cue className="min-w-0" label="Approved" value={formatINR(report.approved)} tone="good" />
        <Cue
          className="min-w-0"
          label="Direct spend"
          value={formatINR(report.totalSpend - report.approved)}
        />
        <Cue className="min-w-0" label="Total spend" value={formatINR(report.totalSpend)} />
      </div>
    );
    const direct = report.totalSpend === report.approved ? [] : report.directSpend.entries;
    csv = () => {
      const a = d.approvedEntries
        ? entriesCsv(d.approvedEntries, false)
        : itemsCsv(d.approvedItems);
      const v = entriesCsv(direct, true);
      downloadCsv("total-spend", [
        ["Part", ...a[0]!],
        ...a.slice(1).map((r) => ["Approved", ...r]),
        ...(direct.length
          ? [["Part", ...v[0]!], ...v.slice(1).map((r) => ["Direct spend", ...r])]
          : []),
      ]);
    };
    body = (
      <div>
        <h3 className="border-b bg-muted/40 px-3 py-1.5 text-[13px] font-semibold">Approved</h3>
        {d.approvedEntries ? (
          <EntriesTable entries={d.approvedEntries} />
        ) : (
          <ItemsTable items={d.approvedItems} approved />
        )}
        {direct.length > 0 && (
          <>
            <h3 className="border-y bg-muted/40 px-3 py-1.5 text-[13px] font-semibold">
              Direct spend
            </h3>
            <EntriesTable entries={direct} direct />
          </>
        )}
      </div>
    );
  } else if (kind === "due") {
    title = "Due and advance by user";
    source = "Approved minus paid for each user, from the ledger";
    if (d.due) {
      summary = (
        <div className="flex flex-wrap gap-3 px-4 pt-4 sm:px-6">
          <Cue
            label="Due to users"
            value={formatINR(dueTotal)}
            caption="approved, not yet paid"
            tone={dueTotal > 0 ? "attention" : "default"}
            onClick={() => setDueView("due")}
          />
          <Cue
            label="Advance with users"
            value={formatINR(advanceTotal)}
            caption="paid ahead of approvals"
            tone="good"
            onClick={() => setDueView("advance")}
          />
          <Cue
            label={net < 0 ? "Net advance" : "Net due"}
            value={formatINR(Math.abs(net))}
            caption="same as the Reports tile"
            onClick={() => setDueView("all")}
          />
        </div>
      );
      tabs = (
        <FilterTabs<DueView>
          value={dueView}
          onChange={setDueView}
          tabs={[
            { id: "all", label: "All", count: d.due.length },
            { id: "due", label: "Due", count: d.due.filter((u) => u.due > 0).length },
            { id: "advance", label: "Advance", count: d.due.filter((u) => u.due < 0).length },
          ]}
        />
      );
      csv = () => downloadCsv("due-advance", dueCsv(due));
      body = <DueTable users={due} onPickUser={onPickUser} />;
    } else {
      body = (
        <EmptyState>
          Due and advance are not split by category or month. Clear those filters to see them by
          user.
        </EmptyState>
      );
    }
  }

  return (
    <Dialog open={kind !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className={cn(
          "flex flex-col gap-0 overflow-hidden bg-bc-page p-0 transition-[width,max-height] duration-200",
          full
            ? "left-0 top-0 h-dvh max-h-dvh w-full max-w-none translate-x-0 translate-y-0 sm:rounded-none"
            : "max-h-[88vh] w-[96vw] max-w-6xl sm:rounded-md",
        )}
      >
        <button
          type="button"
          onClick={() => setFull((v) => !v)}
          title={full ? "Exit full screen" : "Full screen"}
          aria-label={full ? "Exit full screen" : "Full screen"}
          className="absolute right-11 top-4 z-10 rounded-sm opacity-70 transition-opacity hover:opacity-100 focus:outline-hidden focus:ring-2 focus:ring-ring"
        >
          {full ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
        </button>
        {/* Screen readers get the title and source; the page header below shows them. */}
        <DialogTitle className="sr-only">{title}</DialogTitle>
        <DialogDescription className="sr-only">
          {source}. Filters: {filterText}.
        </DialogDescription>
        <div className="bg-background">
          <PageHeader title={title} subtitle={`${source} · ${filterText}`}>
            <RibbonAction icon={Download} disabled={!csv} onClick={() => csv?.()}>
              Export to Excel (CSV)
            </RibbonAction>
          </PageHeader>
        </div>
        {summary}
        {tabs}
        <div className="m-4 min-h-0 overflow-auto border bg-background sm:mx-6">{body}</div>
      </DialogContent>
    </Dialog>
  );
}
