import { createFileRoute } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { useMemo, useState } from "react";

import { ClaimsTable } from "@/components/claims-table";
import {
  EmptyState,
  FilterTabs,
  ListSurface,
  PageHeader,
  RibbonAction,
} from "@/components/bc/page";
import { Input } from "@/components/ui/input";
import { MobileClaims } from "@/components/mobile/claims";
import { useAuth } from "@/lib/auth";
import { useIsMobile } from "@/lib/mobile";
import { useCreateClaim, useMyClaims } from "@/lib/queries";
import { STATUS_LABEL, claimRef, type ClaimStatus } from "@/lib/reimbursement";

export const Route = createFileRoute("/app/claims/")({
  head: () => ({ meta: [{ title: "Claims — Pluto" }] }),
  component: ClaimsRoute,
});

type View = "all" | ClaimStatus;

function ClaimsRoute() {
  return useIsMobile() ? <MobileClaims /> : <DesktopClaims />;
}

function DesktopClaims() {
  const { userId } = useAuth();
  const claims = useMyClaims(userId);
  const create = useCreateClaim();
  const [view, setView] = useState<View>("all");
  const [filter, setFilter] = useState("");

  const list = useMemo(() => claims.data ?? [], [claims.data]);
  const counts = useMemo(() => {
    const m = new Map<ClaimStatus, number>();
    for (const c of list) m.set(c.status, (m.get(c.status) ?? 0) + 1);
    return m;
  }, [list]);

  const shown = list.filter((c) => {
    if (view !== "all" && c.status !== view) return false;
    const q = filter.trim().toLowerCase();
    return (
      !q || c.title.toLowerCase().includes(q) || claimRef(c.claim_number).toLowerCase().includes(q)
    );
  });

  const statuses: ClaimStatus[] = ["draft", "submitted", "approved", "rejected", "paid"];

  return (
    <>
      <PageHeader title="Claims" subtitle="Your expense reimbursement claims">
        <RibbonAction
          icon={Plus}
          tone="primary"
          disabled={create.isPending}
          onClick={() => create.mutate()}
        >
          New
        </RibbonAction>
      </PageHeader>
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
            placeholder="Filter list"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        </div>
        {claims.isLoading ? (
          <EmptyState>Loading…</EmptyState>
        ) : claims.error ? (
          <EmptyState>Could not load your claims.</EmptyState>
        ) : shown.length === 0 ? (
          <EmptyState>
            {list.length === 0
              ? "You have no claims yet. Choose New to start one."
              : "No claims match this view."}
          </EmptyState>
        ) : (
          <ClaimsTable claims={shown} />
        )}
      </ListSurface>
    </>
  );
}
