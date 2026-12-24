import { createFileRoute } from "@tanstack/react-router";
import { Download } from "lucide-react";
import { useDeferredValue, useMemo, useState } from "react";

import { ClaimsTable } from "@/components/claims-table";
import {
  EmptyState,
  FilterTabs,
  FindBox,
  ListPage,
  ListSurface,
  PageHeader,
  RibbonAction,
} from "@/components/bc/page";
import { TableSkeleton } from "@/components/skeletons";
import { useAuth } from "@/lib/auth";
import { downloadCsv } from "@/lib/export";
import { useAllClaims } from "@/lib/queries";
import {
  STATUS_LABEL,
  netApproved,
  claimRef,
  docSearchText,
  personName,
  postedRef,
  type ClaimStatus,
} from "@/lib/reimbursement";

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

  // The box answers every key at once; the table catches up when there are many claims.
  const q = useDeferredValue(filter).trim().toLowerCase();
  const shown = useMemo(
    () =>
      list.filter((c) => {
        if (view !== "all" && c.status !== view) return false;
        return (
          !q ||
          c.title.toLowerCase().includes(q) ||
          docSearchText(c).includes(q) ||
          personName(c.profiles).toLowerCase().includes(q)
        );
      }),
    [list, view, q],
  );

  const statuses: ClaimStatus[] = ["submitted", "approved", "rejected"];

  return (
    <ListPage>
      <PageHeader title="All claims">
        <RibbonAction
          icon={Download}
          disabled={shown.length === 0}
          onClick={() =>
            downloadCsv("claims", [
              [
                "RC no.",
                "PRC no.",
                "User",
                "Description",
                "Status",
                "Submitted",
                "Claimed (INR)",
                "Approved (INR)",
              ],
              ...shown.map((c) => [
                claimRef(c.claim_number),
                c.posted_number ? postedRef(c.posted_number) : "",
                personName(c.profiles),
                c.title,
                STATUS_LABEL[c.status],
                c.submitted_at?.slice(0, 10) ?? "",
                Number(c.total_amount).toFixed(2),
                netApproved(c)?.toFixed(2) ?? "",
              ]),
            ])
          }
        >
          Export to Excel (CSV)
        </RibbonAction>
      </PageHeader>
      <FilterTabs
        value={view}
        onChange={setView}
        tabs={[
          { id: "all", label: "All", count: list.length },
          ...statuses.map((s) => ({ id: s, label: STATUS_LABEL[s], count: counts.get(s) ?? 0 })),
        ]}
        right={
          <FindBox label="Filter by user, title or number" value={filter} onChange={setFilter} />
        }
      />
      <ListSurface>
        {all.isLoading ? (
          <TableSkeleton cols={6} />
        ) : shown.length === 0 ? (
          <EmptyState>No claims match this view.</EmptyState>
        ) : (
          <ClaimsTable panel="admin" claims={shown} showEmployee currentUserId={userId} />
        )}
      </ListSurface>
    </ListPage>
  );
}
