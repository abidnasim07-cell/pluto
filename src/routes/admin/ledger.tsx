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
import { useAdjustments, useEmployeePayments } from "@/lib/queries";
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
interface ApprovalRow {
  id: string;
  claim_id: string;
  created_at: string;
  profiles: { full_name: string | null; email: string | null } | null;
  claims: (Claim & { claim_items?: Array<{ expense_date: string }> | null }) | null;
}

function LedgerPage() {
  const { isAdmin, loading } = useAuth();
  const [view, setView] = useState<View>("all");
  const [employee, setEmployee] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [filter, setFilter] = useState("");

  const payments = useEmployeePayments(isAdmin);
  const adjustments = useAdjustments(isAdmin);
  const approvals = useQuery({
    queryKey: ["admin", "ledger"],
    enabled: isAdmin,
    queryFn: async () => {
      const { data, error } = await db
        .from("claim_events")
        .select(
          "id, claim_id, created_at, profiles!claim_events_actor_id_fkey(full_name, email), claims(claim_number, posted_number, title, total_amount, user_id, auto_approved, submitted_at, claim_items(expense_date), profiles!claims_user_id_fkey(full_name, email))",
        )
        .eq("to_status", "approved")
        .order("created_at", { ascending: true });
      if (error) throw error;
      return ((data ?? []) as unknown as ApprovalRow[])
        .filter((r) => r.claims)
        .map<LedgerApproval>((r) => ({
          id: r.id,
          created_at: r.created_at,
          actor: personName(r.profiles),
          claim_id: r.claim_id,
          claim_number: r.claims!.claim_number,
          posted_number: r.claims!.posted_number ?? null,
          title: r.claims!.title,
          employee_id: r.claims!.user_id,
          employee: personName(r.claims!.profiles),
          amount: Number(r.claims!.total_amount),
          auto_approved: !!r.claims!.auto_approved,
          submitted_at: r.claims!.submitted_at,
          expense_date:
            (r.claims!.claim_items ?? [])
              .map((i) => i.expense_date)
              .sort()
              .at(-1) ?? null,
        }));
    },
  });
  const q = {
    isLoading: approvals.isLoading || payments.isLoading || adjustments.isLoading,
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
      ),
    [approvals.data, payments.data, adjustments.data, employee],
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
        e.employee.toLowerCase().includes(text) ||
        e.documentNo.toLowerCase().includes(text) ||
        (e.reference ?? "").toLowerCase().includes(text)
      );
    });
  }, [ledger, view, from, to, filter]);

  if (loading) return null;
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
          { id: "payment", label: "Payments (−)", count: count("payment") },
          { id: "adjustment", label: "Adjustments", count: count("adjustment") },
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
        {shown.length === 0 ? (
          <EmptyState>
            {q.isLoading
              ? "Loading…"
              : ledger.length === 0
                ? "No entries yet."
                : "No entries match."}
          </EmptyState>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Posting date</TableHead>
                <TableHead>Document no.</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Description</TableHead>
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
                  <TableCell>{LEDGER_TYPE_LABEL[e.type]}</TableCell>
                  <TableCell className="max-w-64 truncate">{e.description}</TableCell>
                  <TableCell>{e.employee}</TableCell>
                  <TableCell>{e.approvedBy}</TableCell>
                  <TableCell>{e.reference ?? ""}</TableCell>
                  <TableCell
                    className={cn("text-right tabular-nums", e.credit > 0 && "text-destructive")}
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
                <td className="px-3 py-1.5" colSpan={7}>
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
