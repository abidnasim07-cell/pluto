import { useQuery } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { Download } from "lucide-react";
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
import { buildLedger, ledgerToCsv, type LedgerSourceEvent } from "@/lib/ledger";
import {
  claimRef,
  db,
  formatDate,
  formatINR,
  personName,
  sumAmounts,
  type Claim,
  type ClaimEvent,
} from "@/lib/reimbursement";

export const Route = createFileRoute("/admin/ledger")({
  head: () => ({ meta: [{ title: "Ledger — Pluto" }] }),
  component: LedgerPage,
});

type View = "all" | "approved" | "paid";
type Row = ClaimEvent & { claims: Claim | null };

function LedgerPage() {
  const { isAdmin, loading } = useAuth();
  const [view, setView] = useState<View>("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [filter, setFilter] = useState("");

  const q = useQuery({
    queryKey: ["admin", "ledger"],
    enabled: isAdmin,
    queryFn: async () => {
      const { data, error } = await db
        .from("claim_events")
        .select(
          "id, claim_id, to_status, created_at, profiles!claim_events_actor_id_fkey(full_name, email), claims(claim_number, title, total_amount, payment_reference, profiles!claims_user_id_fkey(full_name, email))",
        )
        .in("to_status", ["approved", "paid"])
        .order("created_at", { ascending: true });
      if (error) throw error;
      return ((data ?? []) as unknown as Row[])
        .filter((r) => r.claims)
        .map<LedgerSourceEvent>((r) => ({
          id: r.id,
          created_at: r.created_at,
          to_status: r.to_status,
          actor: personName(r.profiles),
          claim_id: r.claim_id,
          claim_number: r.claims!.claim_number,
          title: r.claims!.title,
          employee: personName(r.claims!.profiles),
          amount: Number(r.claims!.total_amount),
          payment_reference: r.claims!.payment_reference,
        }));
    },
  });

  // The balance column is the running balance of the whole ledger, so filters only hide rows.
  const ledger = useMemo(() => buildLedger(q.data ?? []), [q.data]);
  const shown = useMemo(() => {
    const text = filter.trim().toLowerCase();
    return ledger.filter((e) => {
      const day = e.date.slice(0, 10);
      if (view !== "all" && e.type !== view) return false;
      if (from && day < from) return false;
      if (to && day > to) return false;
      return (
        !text ||
        e.description.toLowerCase().includes(text) ||
        e.employee.toLowerCase().includes(text) ||
        claimRef(e.claimNumber).toLowerCase().includes(text) ||
        (e.reference ?? "").toLowerCase().includes(text)
      );
    });
  }, [ledger, view, from, to, filter]);

  if (loading) return null;
  if (!isAdmin) return <p className="p-6 text-sm">Only admins can open this page.</p>;

  const debit = sumAmounts(shown.map((e) => ({ amount: e.debit })));
  const credit = sumAmounts(shown.map((e) => ({ amount: e.credit })));
  const closing = ledger.at(-1)?.balance ?? 0;
  const count = (t: View) =>
    t === "all" ? ledger.length : ledger.filter((e) => e.type === t).length;

  function exportCsv() {
    const blob = new Blob([ledgerToCsv(shown)], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `pluto-ledger-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  return (
    <>
      <PageHeader
        title="Ledger entries"
        subtitle={`Approved claims are debited, payments are credited. Payable now: ${formatINR(closing)}`}
      >
        <RibbonAction icon={Download} disabled={shown.length === 0} onClick={exportCsv}>
          Export to CSV
        </RibbonAction>
      </PageHeader>
      <FilterTabs<View>
        value={view}
        onChange={setView}
        tabs={[
          { id: "all", label: "All", count: count("all") },
          { id: "approved", label: "Approved (debit)", count: count("approved") },
          { id: "paid", label: "Payments (credit)", count: count("paid") },
        ]}
      />
      <ListSurface>
        <div className="flex flex-wrap items-center gap-2 border-b p-2 text-[13px]">
          <Input
            className="h-8 w-56 text-[13px]"
            placeholder="Filter by employee, claim or reference"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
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
                ? "No entries yet. Entries appear when a claim is approved or paid."
                : "No entries match."}
          </EmptyState>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-16">Entry</TableHead>
                <TableHead>Posting date</TableHead>
                <TableHead>Document no.</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Description</TableHead>
                <TableHead>Employee</TableHead>
                <TableHead>Reference</TableHead>
                <TableHead className="text-right">Debit</TableHead>
                <TableHead className="text-right">Credit</TableHead>
                <TableHead className="text-right">Balance</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((e) => (
                <TableRow key={e.entryNo}>
                  <TableCell className="tabular-nums text-muted-foreground">{e.entryNo}</TableCell>
                  <TableCell className="whitespace-nowrap">{formatDate(e.date)}</TableCell>
                  <TableCell>
                    <Link
                      to="/admin/claims/$id"
                      params={{ id: e.claimId }}
                      className="font-mono text-xs text-primary underline-offset-2 hover:underline"
                    >
                      {claimRef(e.claimNumber)}
                    </Link>
                  </TableCell>
                  <TableCell>{e.type === "approved" ? "Approved" : "Payment"}</TableCell>
                  <TableCell className="max-w-64 truncate">{e.description}</TableCell>
                  <TableCell>{e.employee}</TableCell>
                  <TableCell>{e.reference ?? ""}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {e.debit ? formatINR(e.debit) : ""}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {e.credit ? formatINR(e.credit) : ""}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{formatINR(e.balance)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
            <tfoot className="border-t bg-muted/40 text-[13px] font-semibold">
              <tr>
                <td className="px-3 py-1.5" colSpan={7}>
                  Total · {shown.length} {shown.length === 1 ? "entry" : "entries"}
                </td>
                <td className="px-3 py-1.5 text-right tabular-nums">{formatINR(debit)}</td>
                <td className="px-3 py-1.5 text-right tabular-nums">{formatINR(credit)}</td>
                <td className="px-3 py-1.5 text-right tabular-nums">{formatINR(closing)}</td>
              </tr>
            </tfoot>
          </Table>
        )}
      </ListSurface>
    </>
  );
}
