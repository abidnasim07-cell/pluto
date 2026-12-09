import { ArrowLeftRight, Wallet } from "lucide-react";
import { useMemo } from "react";

import { useAuth } from "@/lib/auth";
import { adjRef, payRef } from "@/lib/ledger";
import { useAdjustments, useEmployeePayments } from "@/lib/queries";
import { formatDate, formatINR, sumAmounts } from "@/lib/reimbursement";
import { EmptyNote, ListCard, ScreenHeader, Skeleton, card } from "@/components/mobile/ui";

export function MobilePayments() {
  const { userId } = useAuth();
  const q = useEmployeePayments(true);
  const adj = useAdjustments(true);
  const mine = useMemo(
    () => (q.data ?? []).filter((p) => p.employee_id === userId),
    [q.data, userId],
  );
  // Payments and adjustments together, newest first.
  const entries = useMemo(() => {
    type Entry = {
      id: string;
      at: string;
      kind: "payment" | "adjustment";
      title: string;
      sub: string;
      amount: number;
      sign: 1 | -1;
    };
    const out: Entry[] = mine.map((p) => ({
      id: p.id,
      at: p.created_at,
      kind: "payment",
      title: p.note || "Reimbursement",
      sub: `${payRef(p.payment_number)} · ${formatDate(p.paid_on)}${p.reference ? ` · ${p.reference}` : ""}`,
      amount: p.amount,
      sign: 1,
    }));
    for (const j of adj.data ?? []) {
      if (j.from_id !== userId && j.to_id !== userId) continue;
      const received = j.to_id === userId;
      out.push({
        id: j.id,
        at: j.created_at,
        kind: "adjustment",
        title: received ? `Adjustment from ${j.from}` : `Adjustment to ${j.to}`,
        sub: `${adjRef(j.adjustment_number)} · ${formatDate(j.adjusted_on)}${j.note ? ` · ${j.note}` : ""}`,
        amount: j.amount,
        sign: received ? 1 : -1,
      });
    }
    return out.sort((a, b) => b.at.localeCompare(a.at));
  }, [mine, adj.data, userId]);
  // Payments plus adjustments: money passed to me counts, money I passed on is taken off.
  const total = sumAmounts([
    ...mine.map((p) => ({ amount: p.amount })),
    ...(adj.data ?? []).map((j) => ({
      amount: (j.to_id === userId ? j.amount : 0) - (j.from_id === userId ? j.amount : 0),
    })),
  ]);

  return (
    <>
      <ScreenHeader title="Payments" />
      <div className="space-y-4 px-4">
        <div className={`${card} p-4`}>
          <p className="text-[13px] text-muted-foreground">Received in total</p>
          <p className="mt-1 text-[30px] font-bold tabular-nums text-foreground">
            {formatINR(total)}
          </p>
        </div>
        {q.isLoading || adj.isLoading ? (
          <Skeleton className="h-[68px]" />
        ) : entries.length === 0 ? (
          <div className={card}>
            <EmptyNote
              icon={<Wallet className="size-6" />}
              title="No payments yet"
              hint="Money you receive will show up here."
            />
          </div>
        ) : (
          <ListCard>
            {entries.map((p) => (
              <div key={p.id} className="flex items-center gap-3 px-4 py-3">
                <span
                  className={`grid size-11 place-items-center rounded-full ${p.kind === "adjustment" ? "bg-sky-100 text-sky-600" : "bg-emerald-100 text-emerald-600"}`}
                >
                  {p.kind === "adjustment" ? (
                    <ArrowLeftRight className="size-5" />
                  ) : (
                    <Wallet className="size-5" />
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-semibold text-foreground">
                    {p.title}
                  </span>
                  <span className="block truncate text-[13px] text-muted-foreground">{p.sub}</span>
                </span>
                <span
                  className={`text-[15px] font-semibold tabular-nums ${p.sign > 0 ? "text-emerald-600" : "text-amber-600"}`}
                >
                  {p.sign > 0 ? "+" : "−"}
                  {formatINR(p.amount)}
                </span>
              </div>
            ))}
          </ListCard>
        )}
      </div>
    </>
  );
}
