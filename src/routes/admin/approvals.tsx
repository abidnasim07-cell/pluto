import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";

import { ClaimsTable } from "@/components/claims-table";
import { EmptyState, FilterTabs, ListSurface, PageHeader } from "@/components/bc/page";
import { useAuth } from "@/lib/auth";
import { usePendingApprovals, useReviewedClaims } from "@/lib/queries";

export const Route = createFileRoute("/admin/approvals")({
  head: () => ({ meta: [{ title: "Approvals — Pluto" }] }),
  component: Approvals,
});

type View = "pending" | "reviewed";

function Approvals() {
  const { isApprover, userId, loading } = useAuth();
  const [view, setView] = useState<View>("pending");
  const pending = usePendingApprovals(isApprover);
  const reviewed = useReviewedClaims(isApprover);

  if (loading) return null;
  if (!isApprover) {
    return <p className="p-6 text-sm">You do not have access to approvals.</p>;
  }

  const waiting = pending.data ?? [];
  const done = reviewed.data ?? [];

  return (
    <>
      <PageHeader
        title="Approvals"
        subtitle="Open a claim to approve or reject it. You cannot review your own claims."
      />
      <FilterTabs
        value={view}
        onChange={setView}
        tabs={[
          { id: "pending", label: "Waiting for review", count: waiting.length },
          { id: "reviewed", label: "Recently reviewed", count: done.length },
        ]}
      />
      <ListSurface>
        {view === "pending" ? (
          waiting.length === 0 ? (
            <EmptyState>Nothing is waiting. You are all caught up.</EmptyState>
          ) : (
            <ClaimsTable
              panel="admin"
              claims={waiting}
              showEmployee
              dateKey="submitted_at"
              dateLabel="Submitted"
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
    </>
  );
}
