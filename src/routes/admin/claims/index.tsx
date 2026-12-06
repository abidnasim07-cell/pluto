import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";

import { ClaimsTable } from "@/components/claims-table";
import { EmptyState, FilterTabs, ListSurface, PageHeader } from "@/components/bc/page";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/lib/auth";
import { useAllClaims } from "@/lib/queries";
import { STATUS_LABEL, claimRef, personName, type ClaimStatus } from "@/lib/reimbursement";

export const Route = createFileRoute("/admin/claims/")({
  head: () => ({ meta: [{ title: "All claims — Pluto" }] }),
  component: AllClaims,
});

type View = "all" | ClaimStatus;

function AllClaims() {
  const { userId } = useAuth();
  const all = useAllClaims(true);
  const [view, setView] = useState<View>("all");
  const [filter, setFilter] = useState("");

  const list = useMemo(
    () => (all.data ?? []).filter((c) => c.status !== "draft" || c.user_id === userId),
    [all.data, userId],
  );
  const counts = useMemo(() => {
    const m = new Map<ClaimStatus, number>();
    for (const c of list) m.set(c.status, (m.get(c.status) ?? 0) + 1);
    return m;
  }, [list]);

  const shown = list.filter((c) => {
    if (view !== "all" && c.status !== view) return false;
    const q = filter.trim().toLowerCase();
    return (
      !q ||
      c.title.toLowerCase().includes(q) ||
      claimRef(c.claim_number).toLowerCase().includes(q) ||
      personName(c.profiles).toLowerCase().includes(q)
    );
  });

  const statuses: ClaimStatus[] = ["submitted", "approved", "rejected", "paid"];

  return (
    <>
      <PageHeader title="All claims" subtitle="Every claim in your organisation" />
      <FilterTabs
        value={view}
        onChange={setView}
        tabs={[
          { id: "all", label: "All", count: list.length },
          ...statuses.map((s) => ({ id: s, label: STATUS_LABEL[s], count: counts.get(s) ?? 0 })),
        ]}
      />
      <ListSurface>
        <div className="border-b p-2">
          <Input
            className="h-8 max-w-xs text-[13px]"
            placeholder="Filter by employee, title or number"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        </div>
        {all.isLoading ? (
          <EmptyState>Loading…</EmptyState>
        ) : shown.length === 0 ? (
          <EmptyState>No claims match this view.</EmptyState>
        ) : (
          <ClaimsTable panel="admin" claims={shown} showEmployee currentUserId={userId} />
        )}
      </ListSurface>
    </>
  );
}
