import { Link } from "@tanstack/react-router";
import { Download } from "lucide-react";
import type { ReactNode } from "react";

import { EmptyState } from "@/components/bc/page";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { downloadCsv } from "@/lib/export";
import { LEDGER_TYPE_LABEL, type LedgerEntry } from "@/lib/ledger";
import { STATUS_LABEL, formatDate, formatINR } from "@/lib/reimbursement";
import type { Report, ReportItem, UserRow } from "@/lib/report";
import { cn } from "@/lib/utils";

export type DetailKind = "claimed" | "approved" | "paid" | "due";

const num = "text-right tabular-nums";
const total = (xs: number[]) => Math.round(xs.reduce((a, b) => a + b * 100, 0)) / 100;

function ClaimLink({ id, children }: { id: string | null; children: ReactNode }) {
  if (!id) return <>{children}</>;
  return (
    <Link
      to="/admin/claims/$id"
      params={{ id }}
      className="font-medium text-primary underline-offset-2 hover:underline"
    >
      {children}
    </Link>
  );
}

/** Expense lines: used for Claimed, and for Approved while a category or month is picked. */
function ItemsTable({ items }: { items: ReportItem[] }) {
  if (items.length === 0) return <EmptyState>Nothing in this view.</EmptyState>;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Expense date</TableHead>
          <TableHead>Document no.</TableHead>
          <TableHead>User</TableHead>
          <TableHead>Category</TableHead>
          <TableHead>Description</TableHead>
          <TableHead>Status</TableHead>
          <TableHead className="text-right">Amount</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {items.map((i, n) => (
          <TableRow key={`${i.claimId}-${n}`}>
            <TableCell className="whitespace-nowrap">{formatDate(i.date)}</TableCell>
            <TableCell className="whitespace-nowrap">
              <ClaimLink id={i.claimId}>{i.documentNo ?? "Claim"}</ClaimLink>
            </TableCell>
            <TableCell>{i.employee}</TableCell>
            <TableCell>{i.category}</TableCell>
            <TableCell className="max-w-56 truncate" title={i.description}>
              {i.description}
            </TableCell>
            <TableCell>
              <StatusBadge status={i.status} />
            </TableCell>
            <TableCell className={num}>{formatINR(i.amount)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
      <TableFooter>
        <TableRow>
          <TableCell colSpan={6}>Total ({items.length} lines)</TableCell>
          <TableCell className={num}>{formatINR(total(items.map((i) => i.amount)))}</TableCell>
        </TableRow>
      </TableFooter>
    </Table>
  );
}

/** Ledger lines. `signed` shows what each line adds to Paid (credit minus debit). */
function EntriesTable({ entries, paid }: { entries: LedgerEntry[]; paid?: boolean }) {
  if (entries.length === 0) return <EmptyState>No ledger entries in this view.</EmptyState>;
  const value = (e: LedgerEntry) => (paid ? e.credit - e.debit : e.debit);
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Posting date</TableHead>
          <TableHead>Document no.</TableHead>
          {paid && <TableHead>Type</TableHead>}
          <TableHead>User</TableHead>
          <TableHead>Description</TableHead>
          {paid ? <TableHead>Reference</TableHead> : <TableHead>Category</TableHead>}
          <TableHead className="text-right">Amount</TableHead>
          <TableHead className="text-right">Entry no.</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {entries.map((e) => (
          <TableRow key={e.entryNo}>
            <TableCell className="whitespace-nowrap">{formatDate(e.date)}</TableCell>
            <TableCell className="whitespace-nowrap">
              <ClaimLink id={e.claimId}>{e.documentNo}</ClaimLink>
            </TableCell>
            {paid && <TableCell>{LEDGER_TYPE_LABEL[e.type]}</TableCell>}
            <TableCell>{e.employee}</TableCell>
            <TableCell className="max-w-56 truncate" title={e.description}>
              {e.description}
            </TableCell>
            <TableCell>{paid ? (e.reference ?? "") : e.category}</TableCell>
            <TableCell className={cn(num, value(e) < 0 && "text-destructive")}>
              {formatINR(value(e))}
            </TableCell>
            <TableCell className={cn(num, "text-muted-foreground")}>{e.entryNo}</TableCell>
          </TableRow>
        ))}
      </TableBody>
      <TableFooter>
        <TableRow>
          <TableCell colSpan={paid ? 6 : 5}>Total ({entries.length} entries)</TableCell>
          <TableCell className={num}>{formatINR(total(entries.map(value)))}</TableCell>
          <TableCell />
        </TableRow>
      </TableFooter>
    </Table>
  );
}

/** User-wise due and advance, from the ledger. Clicking a user filters the whole report. */
function DueTable({ users, onPickUser }: { users: UserRow[]; onPickUser: (id: string) => void }) {
  if (users.length === 0)
    return <EmptyState>Everyone is square: nothing due, no advances.</EmptyState>;
  const due = users.filter((u) => u.due > 0);
  const advance = users.filter((u) => u.due < 0).sort((a, b) => a.due - b.due);
  const section = (title: string, rows: UserRow[], tone: "due" | "advance") =>
    rows.length > 0 && (
      <>
        <TableRow className="bg-muted/40 hover:bg-muted/40">
          <TableCell colSpan={4} className="font-semibold">
            {title} ({rows.length})
          </TableCell>
        </TableRow>
        {rows.map((u) => (
          <TableRow key={u.id}>
            <TableCell>
              <button
                type="button"
                onClick={() => onPickUser(u.id)}
                className="font-medium text-primary underline-offset-2 hover:underline"
                title="Filter the report by this user"
              >
                {u.label}
              </button>
            </TableCell>
            <TableCell className={num}>{formatINR(u.approved)}</TableCell>
            <TableCell className={num}>{formatINR(u.paid)}</TableCell>
            <TableCell
              className={cn(
                num,
                "font-semibold",
                tone === "due" ? "text-orange-700" : "text-emerald-700",
              )}
            >
              {formatINR(Math.abs(u.due))}
            </TableCell>
          </TableRow>
        ))}
        <TableRow className="hover:bg-transparent">
          <TableCell colSpan={3} className="text-muted-foreground">
            Total {tone === "due" ? "due" : "advance"}
          </TableCell>
          <TableCell className={cn(num, "font-semibold")}>
            {formatINR(Math.abs(total(rows.map((u) => u.due))))}
          </TableCell>
        </TableRow>
      </>
    );
  const net = total(users.map((u) => u.due));
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>User</TableHead>
          <TableHead className="text-right">Approved</TableHead>
          <TableHead className="text-right">Paid</TableHead>
          <TableHead className="text-right">Due / Advance</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {section("Due to users (approved, not yet paid)", due, "due")}
        {section("Advance with users (paid ahead of approvals)", advance, "advance")}
      </TableBody>
      <TableFooter>
        <TableRow>
          <TableCell colSpan={3}>Net {net < 0 ? "advance" : "due"}</TableCell>
          <TableCell className={num}>{formatINR(Math.abs(net))}</TableCell>
        </TableRow>
      </TableFooter>
    </Table>
  );
}

function exportDetail(kind: DetailKind, report: Report) {
  const d = report.detail;
  const items = (xs: ReportItem[]) => [
    ["Expense date", "Document no.", "User", "Category", "Description", "Status", "Amount (INR)"],
    ...xs.map((i) => [
      i.date,
      i.documentNo ?? "",
      i.employee,
      i.category,
      i.description ?? "",
      STATUS_LABEL[i.status],
      i.amount.toFixed(2),
    ]),
  ];
  const entries = (xs: LedgerEntry[], paid: boolean) => [
    [
      "Posting date",
      "Document no.",
      "Type",
      "User",
      "Description",
      "Reference",
      "Amount (INR)",
      "Entry no.",
    ],
    ...xs.map((e) => [
      e.date.slice(0, 10),
      e.documentNo,
      LEDGER_TYPE_LABEL[e.type],
      e.employee,
      e.description,
      e.reference ?? "",
      (paid ? e.credit - e.debit : e.debit).toFixed(2),
      String(e.entryNo),
    ]),
  ];
  if (kind === "claimed") downloadCsv("claimed", items(d.claimed));
  else if (kind === "approved")
    downloadCsv(
      "approved",
      d.approvedEntries ? entries(d.approvedEntries, false) : items(d.approvedItems),
    );
  else if (kind === "paid") downloadCsv("paid", entries(d.paid, true));
  else
    downloadCsv("due-advance", [
      ["User", "Approved (INR)", "Paid (INR)", "Due (+) / Advance (-) (INR)"],
      ...(d.due ?? []).map((u) => [
        u.label,
        u.approved.toFixed(2),
        u.paid.toFixed(2),
        u.due.toFixed(2),
      ]),
    ]);
}

const TITLE: Record<DetailKind, string> = {
  claimed: "Claimed",
  approved: "Approved",
  paid: "Paid",
  due: "Due and advance by user",
};

/** Side panel listing exactly what adds up to the Reports tile that was clicked. */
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
  const source =
    kind === "claimed"
      ? "Expense lines of submitted claims."
      : kind === "approved"
        ? d.approvedEntries
          ? "Approval entries from the ledger."
          : "Approved expense lines (the ledger is not split by category or month)."
        : kind === "paid"
          ? "Payment and adjustment entries from the ledger."
          : "Approved minus paid per user, from the ledger.";
  return (
    <Sheet open={kind !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side="right"
        className="flex w-full flex-col gap-3 overflow-hidden sm:max-w-4xl"
      >
        {kind && (
          <>
            <SheetHeader className="pr-8">
              <SheetTitle>{TITLE[kind]}</SheetTitle>
              <SheetDescription>
                {source} Filters: {filterText}.
              </SheetDescription>
            </SheetHeader>
            <div>
              <Button size="sm" variant="outline" onClick={() => exportDetail(kind, report)}>
                <Download className="mr-1.5 size-4" />
                Export (CSV)
              </Button>
            </div>
            <div className="min-h-0 flex-1 overflow-auto border text-[13px]">
              {kind === "claimed" && <ItemsTable items={d.claimed} />}
              {kind === "approved" &&
                (d.approvedEntries ? (
                  <EntriesTable entries={d.approvedEntries} />
                ) : (
                  <ItemsTable items={d.approvedItems} />
                ))}
              {kind === "paid" && <EntriesTable entries={d.paid} paid />}
              {kind === "due" &&
                (d.due ? (
                  <DueTable users={d.due} onPickUser={onPickUser} />
                ) : (
                  <EmptyState>
                    Due and advance are not split by category or month. Clear those filters to see
                    them by user.
                  </EmptyState>
                ))}
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
