import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Download } from "lucide-react";
import { useMemo } from "react";

import { Cue, EmptyState, PageHeader, RibbonAction, SectionTitle } from "@/components/bc/page";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useAuth } from "@/lib/auth";
import { useAllClaims } from "@/lib/queries";
import {
  STATUS_LABEL,
  claimRef,
  db,
  formatINR,
  personName,
  type ClaimStatus,
} from "@/lib/reimbursement";

export const Route = createFileRoute("/admin/reports")({
  head: () => ({ meta: [{ title: "Reports — Pluto" }] }),
  component: Reports,
});

const STATUSES: ClaimStatus[] = ["draft", "submitted", "approved", "rejected", "paid"];

function Reports() {
  const { isAdmin, loading } = useAuth();
  const all = useAllClaims(isAdmin);
  const byCategory = useQuery({
    queryKey: ["report", "by-category"],
    enabled: isAdmin,
    queryFn: async () => {
      const { data, error } = await db
        .from("claim_items")
        .select("amount, expense_categories(name), claims!inner(status)")
        .in("claims.status", ["approved", "paid"]);
      if (error) throw error;
      return (data ?? []) as unknown as Array<{
        amount: number;
        expense_categories: { name: string } | null;
      }>;
    },
  });

  const statusTotals = useMemo(() => {
    const out = new Map<ClaimStatus, { count: number; paise: number }>();
    for (const c of all.data ?? []) {
      const cur = out.get(c.status) ?? { count: 0, paise: 0 };
      out.set(c.status, {
        count: cur.count + 1,
        paise: cur.paise + Math.round(Number(c.total_amount) * 100),
      });
    }
    return out;
  }, [all.data]);

  const categoryTotals = useMemo(() => {
    const m = new Map<string, number>();
    for (const it of byCategory.data ?? []) {
      const k = it.expense_categories?.name ?? "Uncategorised";
      m.set(k, (m.get(k) ?? 0) + Math.round(Number(it.amount) * 100));
    }
    return [...m.entries()]
      .map(([name, paise]) => ({ name, amount: paise / 100 }))
      .sort((a, b) => b.amount - a.amount);
  }, [byCategory.data]);

  if (loading) return null;
  if (!isAdmin) return <p className="p-6 text-sm">Only admins can open this page.</p>;

  function exportCsv() {
    const rows = [
      [
        "No.",
        "Employee",
        "Description",
        "Status",
        "Submitted",
        "Amount (INR)",
        "Paid on",
        "Payment reference",
      ],
    ];
    for (const c of all.data ?? []) {
      rows.push([
        claimRef(c.claim_number),
        personName(c.profiles),
        c.title,
        STATUS_LABEL[c.status],
        c.submitted_at?.slice(0, 10) ?? "",
        String(c.total_amount),
        c.paid_at?.slice(0, 10) ?? "",
        c.payment_reference ?? "",
      ]);
    }
    // Prefix cells that start with a formula character so spreadsheets do not execute them.
    const esc = (v: string) => {
      const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const csv = rows.map((r) => r.map(esc).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `pluto-claims-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <>
      <PageHeader title="Reports" subtitle="Claim totals across the company">
        <RibbonAction icon={Download} disabled={(all.data ?? []).length === 0} onClick={exportCsv}>
          Export claims to CSV
        </RibbonAction>
      </PageHeader>
      <div className="space-y-8 p-6">
        <section className="space-y-3">
          <SectionTitle>Claims by status</SectionTitle>
          <div className="flex flex-wrap gap-3">
            {STATUSES.map((s) => {
              const t = statusTotals.get(s);
              return (
                <Cue
                  key={s}
                  label={STATUS_LABEL[s]}
                  value={formatINR((t?.paise ?? 0) / 100)}
                  caption={`${t?.count ?? 0} ${(t?.count ?? 0) === 1 ? "claim" : "claims"}`}
                  tone={s === "paid" ? "good" : s === "submitted" ? "attention" : "default"}
                />
              );
            })}
          </div>
        </section>
        <section className="space-y-2">
          <SectionTitle>Approved and paid spend by category</SectionTitle>
          <div className="max-w-xl border bg-background">
            {categoryTotals.length === 0 ? (
              <EmptyState>No approved spend yet.</EmptyState>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Category</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {categoryTotals.map((r) => (
                    <TableRow key={r.name}>
                      <TableCell>{r.name}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatINR(r.amount)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>
        </section>
      </div>
    </>
  );
}
