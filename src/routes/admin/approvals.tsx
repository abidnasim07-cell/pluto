import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { CheckCheck, XCircle } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { ClaimsTable } from "@/components/claims-table";
import {
  EmptyState,
  FilterTabs,
  ListPage,
  ListSurface,
  PageHeader,
  PageNote,
  RibbonAction,
  TextDialog,
} from "@/components/bc/page";
import { ListPageSkeleton, TableSkeleton } from "@/components/skeletons";
import { useAuth } from "@/lib/auth";
import { useAutoApprovedClaims, usePendingApprovals, useReviewedClaims } from "@/lib/queries";
import { db, errMsg, formatINR, sumAmounts } from "@/lib/reimbursement";

export const Route = createFileRoute("/admin/approvals")({
  head: () => ({ meta: [{ title: "Approvals — Pluto" }] }),
  component: Approvals,
});

type View = "pending" | "reviewed" | "auto";

function Approvals() {
  const { isApprover, userId, loading, can } = useAuth();
  const [view, setView] = useState<View>("pending");
  const pending = usePendingApprovals(isApprover);
  const reviewed = useReviewedClaims(isApprover);
  const auto = useAutoApprovedClaims(isApprover);
  const qc = useQueryClient();
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  const [rejecting, setRejecting] = useState(false);

  const bulk = useMutation({
    mutationFn: async (a: { decision: "approved" | "rejected"; comment: string | null }) => {
      const ids = [...checked];
      const { data, error } = await db.rpc("review_claims", {
        p_claim_ids: ids,
        p_decision: a.decision,
        p_comment: a.comment,
      });
      if (error) throw error;
      return { done: Number(data ?? 0), asked: ids.length, decision: a.decision };
    },
    onSuccess: ({ done, asked, decision }) => {
      const verb = decision === "approved" ? "approved" : "rejected";
      toast.success(`${done} ${done === 1 ? "claim" : "claims"} ${verb}`);
      if (done < asked) toast.warning(`${asked - done} skipped: already reviewed or your own`);
      setChecked(new Set());
      setRejecting(false);
      void qc.invalidateQueries({ queryKey: ["approvals"] });
      void qc.invalidateQueries({ queryKey: ["claims"] });
    },
    onError: (e) => toast.error(errMsg(e)),
  });

  if (loading) return <ListPageSkeleton />;
  const viewLoading =
    view === "pending" ? pending.isLoading : view === "auto" ? auto.isLoading : reviewed.isLoading;
  if (!isApprover) {
    return <PageNote>You do not have access to approvals.</PageNote>;
  }

  const waiting = pending.data ?? [];
  const done = reviewed.data ?? [];
  const automatic = auto.data ?? [];
  const reviewable = (c: { user_id: string }) => c.user_id !== userId;
  const selected = waiting.filter((c) => checked.has(c.id));
  const selectedTotal = sumAmounts(selected.map((c) => ({ amount: c.total_amount })));
  const toggle = (id: string) =>
    setChecked((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const toggleAll = (ids: string[], on: boolean) =>
    setChecked((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });

  return (
    <ListPage>
      <PageHeader title="Approvals">
        <RibbonAction
          icon={CheckCheck}
          tone="primary"
          disabled={selected.length === 0 || bulk.isPending || !can("approve")}
          onClick={() => bulk.mutate({ decision: "approved", comment: null })}
          title="Approves every line in full. To approve less on a line, open the claim."
        >
          {selected.length > 0
            ? `Approve ${selected.length} in full · ${formatINR(selectedTotal)}`
            : "Approve selected in full"}
        </RibbonAction>
        <RibbonAction
          icon={XCircle}
          disabled={selected.length === 0 || bulk.isPending || !can("approve")}
          onClick={() => setRejecting(true)}
        >
          Reject selected
        </RibbonAction>
      </PageHeader>
      <FilterTabs
        value={view}
        onChange={setView}
        tabs={[
          { id: "pending", label: "Waiting for review", count: waiting.length },
          { id: "reviewed", label: "Recently reviewed", count: done.length },
          { id: "auto", label: "Auto approved", count: automatic.length },
        ]}
      />
      <ListSurface>
        {viewLoading ? (
          <TableSkeleton cols={6} />
        ) : view === "pending" ? (
          waiting.length === 0 ? (
            <EmptyState>Nothing waiting.</EmptyState>
          ) : (
            <ClaimsTable
              panel="admin"
              claims={waiting}
              showEmployee
              dateKey="submitted_at"
              dateLabel="Submitted"
              currentUserId={userId}
              checkedIds={checked}
              onToggle={toggle}
              onToggleAll={toggleAll}
              canCheck={reviewable}
            />
          )
        ) : view === "auto" ? (
          automatic.length === 0 ? (
            <EmptyState>No auto approved claims.</EmptyState>
          ) : (
            <ClaimsTable
              panel="admin"
              claims={automatic}
              showEmployee
              dateKey="reviewed_at"
              dateLabel="Auto approved"
              currentUserId={userId}
            />
          )
        ) : done.length === 0 ? (
          <EmptyState>No reviewed claims yet.</EmptyState>
        ) : (
          <ClaimsTable
            panel="admin"
            claims={done}
            showEmployee
            dateKey="reviewed_at"
            dateLabel="Reviewed"
            currentUserId={userId}
          />
        )}
      </ListSurface>
      <TextDialog
        open={rejecting}
        onOpenChange={setRejecting}
        title={`Reject ${selected.length} ${selected.length === 1 ? "claim" : "claims"}`}
        label="Reason (shared with the user)"
        required
        confirmLabel="Reject"
        busy={bulk.isPending}
        onConfirm={(comment) => bulk.mutate({ decision: "rejected", comment })}
      />
    </ListPage>
  );
}
