import { Wallet } from "lucide-react";
import { useMemo } from "react";

import { useAuth } from "@/lib/auth";
import { payRef } from "@/lib/ledger";
import { useEmployeePayments } from "@/lib/queries";
import { formatDate, formatINR, sumAmounts } from "@/lib/reimbursement";
import { EmptyNote, ListCard, ScreenHeader, Skeleton, card } from "@/components/mobile/ui";

export function MobilePayments() {
  const { userId } = useAuth();
  const q = useEmployeePayments(true);
  const mine = useMemo(
    () => [...(q.data ?? [])].filter((p) => p.employee_id === userId).reverse(),
    [q.data, userId],
  );
  const total = sumAmounts(mine.map((p) => ({ amount: p.amount })));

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
        {q.isLoading ? (
          <Skeleton className="h-[68px]" />
        ) : mine.length === 0 ? (
          <div className={card}>
            <EmptyNote
              icon={<Wallet className="size-6" />}
              title="No payments yet"
              hint="Money you receive will show up here."
            />
          </div>
        ) : (
          <ListCard>
            {mine.map((p) => (
              <div key={p.id} className="flex items-center gap-3 px-4 py-3">
                <span className="grid size-11 place-items-center rounded-full bg-emerald-100 text-emerald-600">
                  <Wallet className="size-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-semibold text-foreground">
                    {p.note || "Reimbursement"}
                  </span>
                  <span className="block truncate text-[13px] text-muted-foreground">
                    {payRef(p.payment_number)} · {formatDate(p.paid_on)}
                    {p.reference ? ` · ${p.reference}` : ""}
                  </span>
                </span>
                <span className="text-[15px] font-semibold tabular-nums text-emerald-600">
                  +{formatINR(p.amount)}
                </span>
              </div>
            ))}
          </ListCard>
        )}
      </div>
    </>
  );
}
