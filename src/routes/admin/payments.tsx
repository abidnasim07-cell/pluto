import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Banknote, FileText } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { ClaimsTable } from "@/components/claims-table";
import {
  EmptyState,
  ListSurface,
  PageHeader,
  RibbonAction,
  TextDialog,
} from "@/components/bc/page";
import { useAuth } from "@/lib/auth";
import { useAllClaims } from "@/lib/queries";
import { claimRef, db, errMsg, formatINR, sumAmounts, type Claim } from "@/lib/reimbursement";

export const Route = createFileRoute("/admin/payments")({
  head: () => ({ meta: [{ title: "Payments — Pluto" }] }),
  component: Payments,
});

function Payments() {
  const { isAdmin, loading } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const all = useAllClaims(isAdmin);
  const [selected, setSelected] = useState<Claim | null>(null);
  const [paying, setPaying] = useState(false);

  const pay = useMutation({
    mutationFn: async (a: { id: string; reference: string }) => {
      const { error } = await db.rpc("mark_claim_paid", {
        p_claim_id: a.id,
        p_reference: a.reference || null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Marked as paid");
      setPaying(false);
      setSelected(null);
      void qc.invalidateQueries({ queryKey: ["claims"] });
      void qc.invalidateQueries({ queryKey: ["approvals"] });
    },
    onError: (e) => toast.error(errMsg(e)),
  });

  if (loading) return null;
  if (!isAdmin) return <p className="p-6 text-sm">Only admins can open this page.</p>;

  const due = (all.data ?? []).filter((c) => c.status === "approved");
  const total = sumAmounts(due.map((c) => ({ amount: c.total_amount })));
  const current = selected && due.find((c) => c.id === selected.id);

  return (
    <>
      <PageHeader
        title="Payments"
        subtitle={`${due.length} approved ${due.length === 1 ? "claim" : "claims"} waiting for payment · ${formatINR(total)}`}
      >
        <RibbonAction
          icon={Banknote}
          tone="primary"
          disabled={!current}
          onClick={() => setPaying(true)}
        >
          Mark as paid
        </RibbonAction>
        <RibbonAction
          icon={FileText}
          disabled={!current}
          onClick={() =>
            current && void navigate({ to: "/admin/claims/$id", params: { id: current.id } })
          }
        >
          Open claim
        </RibbonAction>
      </PageHeader>
      <ListSurface>
        {all.isLoading ? (
          <EmptyState>Loading…</EmptyState>
        ) : due.length === 0 ? (
          <EmptyState>No approved claims are waiting for payment.</EmptyState>
        ) : (
          <ClaimsTable
            panel="admin"
            claims={due}
            showEmployee
            dateKey="reviewed_at"
            dateLabel="Approved"
            selectedId={current ? current.id : null}
            onSelect={setSelected}
          />
        )}
      </ListSurface>
      <TextDialog
        open={paying && !!current}
        onOpenChange={setPaying}
        title={current ? `Mark ${claimRef(current.claim_number)} as paid` : "Mark as paid"}
        description={
          current ? `${formatINR(current.total_amount)} to be paid to the employee.` : undefined
        }
        label="Payment reference (UTR or cheque number)"
        confirmLabel="Mark as paid"
        busy={pay.isPending}
        onConfirm={(reference) => current && pay.mutate({ id: current.id, reference })}
      />
    </>
  );
}
