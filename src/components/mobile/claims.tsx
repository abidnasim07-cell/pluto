import { ListChecks } from "lucide-react";
import { useMemo, useState } from "react";

import { useAuth } from "@/lib/auth";
import { useMyClaims } from "@/lib/queries";
import { STATUS_LABEL, type ClaimStatus } from "@/lib/reimbursement";
import {
  ClaimRow,
  EmptyNote,
  ListCard,
  ScreenHeader,
  Skeleton,
  card,
} from "@/components/mobile/ui";
import { cn } from "@/lib/utils";

type View = "all" | ClaimStatus;
const VIEWS: View[] = ["all", "draft", "submitted", "approved", "rejected", "paid"];

export function MobileClaims() {
  const { userId } = useAuth();
  const q = useMyClaims(userId);
  const [view, setView] = useState<View>("all");
  const all = useMemo(() => q.data ?? [], [q.data]);
  const shown = view === "all" ? all : all.filter((c) => c.status === view);
  const count = (v: View) => (v === "all" ? all.length : all.filter((c) => c.status === v).length);

  return (
    <>
      <ScreenHeader title="Claims" />
      <div className="no-scrollbar flex gap-2 overflow-x-auto px-4 pb-3">
        {VIEWS.map((v) => (
          <button
            key={v}
            type="button"
            onClick={() => setView(v)}
            className={cn(
              "shrink-0 rounded-full px-3.5 py-1.5 text-[13px] font-semibold transition-colors",
              view === v
                ? "bg-[#FDB813] text-neutral-950 font-semibold"
                : "bg-card text-muted-foreground ring-1 ring-border",
            )}
          >
            {v === "all" ? "All" : STATUS_LABEL[v]}
            <span
              className={cn(
                "ml-1.5 text-[12px]",
                view === v ? "text-neutral-950/60" : "text-muted-foreground",
              )}
            >
              {count(v)}
            </span>
          </button>
        ))}
      </div>
      <div className="px-4">
        {q.isLoading ? (
          <div className="space-y-2">
            <Skeleton className="h-[68px]" />
            <Skeleton className="h-[68px]" />
          </div>
        ) : shown.length === 0 ? (
          <div className={card}>
            <EmptyNote
              icon={<ListChecks className="size-6" />}
              title={
                view === "all" ? "No claims yet" : `Nothing ${STATUS_LABEL[view].toLowerCase()}`
              }
              hint="Tap + to add an expense."
            />
          </div>
        ) : (
          <ListCard>
            {shown.map((c) => (
              <ClaimRow key={c.id} claim={c} />
            ))}
          </ListCard>
        )}
      </div>
    </>
  );
}
