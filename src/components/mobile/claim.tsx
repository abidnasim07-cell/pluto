import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  History,
  MessageSquareWarning,
  Paperclip,
  Plus,
  Scissors,
  Send,
  Trash2,
  Undo2,
} from "lucide-react";
import { toast } from "sonner";

import { useAuth } from "@/lib/auth";
import { haptic, statusTone, useClaimActions, useClaimItems } from "@/lib/mobile";
import { useCategories, useClaimRevisions } from "@/lib/queries";
import { openReceipt as openReceiptFile } from "@/lib/receipts";
import {
  STATUS_LABEL,
  claimAmount,
  netApproved,
  docRef,
  isPartlyApproved,
  itemApproved,
  db,
  formatDate,
  formatINR,
  needsReceipt,
  type Claim,
  type ClaimEvent,
  type ClaimItem,
  effectiveThreshold,
  type Category,
} from "@/lib/reimbursement";
import {
  EmptyNote,
  ListCard,
  ScreenHeader,
  Skeleton,
  StatusChip,
  card,
} from "@/components/mobile/ui";
import { cn } from "@/lib/utils";

async function openReceipt(claimId: string, path: string) {
  try {
    await openReceiptFile(claimId, path);
  } catch {
    toast.error("Could not open the receipt");
  }
}

function ItemRow({
  item,
  threshold,
  categories,
}: {
  item: ClaimItem;
  threshold: number;
  categories: Category[] | undefined;
}) {
  const missing =
    needsReceipt(
      Number(item.amount),
      effectiveThreshold(item.category_id, categories, threshold),
    ) && !item.receipt_path;
  const cut = item.approved_amount != null && Number(item.approved_amount) < Number(item.amount);
  return (
    <div className="flex items-center gap-3 px-4 py-3">
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-semibold text-foreground">
          {item.description}
        </span>
        <span className="block truncate text-[13px] text-muted-foreground">
          {item.expense_categories?.name ?? "Uncategorised"}
          {item.source ? ` · ${item.source}` : ""} · {formatDate(item.expense_date)}
        </span>
        {missing && <span className="text-[12px] font-medium text-red-600">Receipt needed</span>}
        {item.cut_reason && cut && (
          <span className="block text-[12px] font-medium text-amber-700 dark:text-amber-300">
            Cut: {item.cut_reason}
          </span>
        )}
      </span>
      {item.receipt_path && (
        <button
          type="button"
          aria-label="View receipt"
          onClick={() => void openReceipt(item.claim_id, item.receipt_path as string)}
          className="grid size-9 place-items-center rounded-full bg-muted text-muted-foreground active:bg-border"
        >
          <Paperclip className="size-4" />
        </button>
      )}
      <span className="flex flex-col items-end">
        <span
          className={cn(
            "text-[15px] font-semibold tabular-nums text-foreground",
            cut && "text-amber-700 dark:text-amber-300",
          )}
        >
          {formatINR(cut ? itemApproved(item) : item.amount)}
        </span>
        {cut && (
          <span className="text-[12px] tabular-nums text-muted-foreground line-through">
            {formatINR(item.amount)}
          </span>
        )}
      </span>
    </div>
  );
}

export function MobileClaim({ id }: { id: string }) {
  const { receiptThreshold } = useAuth();
  const claimQ = useQuery({
    queryKey: ["claim", id],
    queryFn: async () => {
      const { data, error } = await db.from("claims").select("*").eq("id", id).maybeSingle();
      if (error) throw error;
      return data as Claim | null;
    },
  });
  const itemsQ = useClaimItems(id);
  const revisionsQ = useClaimRevisions(id);
  const cats = useCategories();
  const eventsQ = useQuery({
    queryKey: ["claim-events", id],
    queryFn: async () => {
      const { data, error } = await db
        .from("claim_events")
        .select("*, profiles!claim_events_actor_id_fkey(full_name, email)")
        .eq("claim_id", id)
        .order("created_at", { ascending: true });
      if (error) throw error;
      return (data ?? []) as ClaimEvent[];
    },
  });
  const claim = claimQ.data;
  const items = itemsQ.data ?? [];
  const actions = useClaimActions(id, itemsQ.data);

  if (claimQ.isLoading) {
    return (
      <>
        <ScreenHeader title="Claim" back="/app/claims" />
        <div className="space-y-3 px-4">
          <Skeleton className="h-28" />
          <Skeleton className="h-40" />
        </div>
      </>
    );
  }
  if (!claim) {
    return (
      <>
        <ScreenHeader title="Claim" back="/app/claims" />
        <div className={cn(card, "mx-4")}>
          <EmptyNote icon={<Trash2 className="size-6" />} title="Claim not found" />
        </div>
      </>
    );
  }

  const isDraft = claim.status === "draft";
  const partial = isPartlyApproved(claim);
  const revisions = revisionsQ.data ?? [];
  const events = [...(eventsQ.data ?? [])].reverse();

  return (
    <>
      <ScreenHeader
        title={docRef(claim)}
        back="/app/claims"
        right={<StatusChip status={claim.status} />}
      />
      <div className="space-y-4 px-4 pb-24">
        <section className={cn(card, "p-5 text-center")}>
          <p className="truncate text-[14px] text-muted-foreground">{claim.title}</p>
          <p className="mt-1 text-[36px] font-bold leading-tight tracking-tight tabular-nums text-foreground">
            {formatINR(netApproved(claim) ?? claimAmount(claim))}
          </p>
          <p className="text-[13px] text-muted-foreground">
            {claim.approval_reversed_at
              ? `approval reversed · ${formatINR(claim.total_amount)} claimed`
              : partial
                ? `approved of ${formatINR(claim.total_amount)} claimed`
                : `${items.length} ${items.length === 1 ? "expense" : "expenses"}`}
          </p>
        </section>

        {claim.approval_reversed_at && (
          <div className="rounded-2xl bg-red-50 p-4 text-[14px] text-red-800 ring-1 ring-red-100 dark:bg-red-950/30 dark:text-red-200 dark:ring-red-900">
            The approval of this claim was reversed on {formatDate(claim.approval_reversed_at)}.
            Nothing is due for it.
          </div>
        )}

        {revisions.length > 0 && (
          <div className="flex gap-3 rounded-2xl bg-sky-50 p-4 ring-1 ring-sky-200 dark:bg-sky-950/30 dark:ring-sky-900">
            <History className="mt-0.5 size-5 shrink-0 text-sky-600" />
            <div className="min-w-0 space-y-2">
              <p className="text-[14px] font-semibold text-sky-900 dark:text-sky-100">
                Approved amount revised
              </p>
              {[...revisions].reverse().map((rv) => (
                <div key={rv.id} className="text-[13px] text-sky-900 dark:text-sky-100">
                  <p className="font-medium tabular-nums">
                    {formatDate(rv.created_at)}: {formatINR(rv.old_total)} →{" "}
                    {formatINR(rv.new_total)}
                    {rv.reversed_at ? " (reversed)" : ""}
                  </p>
                  {rv.lines.map((ln) => (
                    <p key={ln.item_id} className="text-sky-800 dark:text-sky-200">
                      {ln.description}: {formatINR(ln.old)} → {formatINR(ln.new)} · {ln.reason}
                    </p>
                  ))}
                  {rv.comment && <p className="text-sky-800 dark:text-sky-200">{rv.comment}</p>}
                </div>
              ))}
            </div>
          </div>
        )}

        {partial && (
          <div className="flex gap-3 rounded-2xl bg-amber-50 p-4 ring-1 ring-amber-200 dark:bg-amber-950/30 dark:ring-amber-900">
            <Scissors className="mt-0.5 size-5 shrink-0 text-amber-600" />
            <div>
              <p className="text-[14px] font-semibold text-amber-900 dark:text-amber-100">
                Part approved
              </p>
              <p className="text-[14px] text-amber-800 dark:text-amber-200">
                {formatINR(Number(claim.total_amount) - claimAmount(claim))} was not approved. The
                reason is shown on each line below.
              </p>
            </div>
          </div>
        )}

        {claim.status === "rejected" && claim.review_comment && (
          <div className="flex gap-3 rounded-2xl bg-red-50 p-4 ring-1 ring-red-100">
            <MessageSquareWarning className="mt-0.5 size-5 shrink-0 text-red-500" />
            <div>
              <p className="text-[14px] font-semibold text-red-800">Sent back</p>
              <p className="text-[14px] text-red-700">{claim.review_comment}</p>
            </div>
          </div>
        )}
        {claim.auto_approved && (
          <div className="rounded-2xl bg-emerald-50 p-4 text-[14px] text-emerald-800 ring-1 ring-emerald-100">
            Approved automatically: within your organisation's limit.
          </div>
        )}

        <section>
          <h2 className="mb-2 px-1 text-[15px] font-bold text-foreground">Expenses</h2>
          {itemsQ.isLoading ? (
            <Skeleton className="h-20" />
          ) : items.length === 0 ? (
            <div className={card}>
              <EmptyNote
                icon={<Plus className="size-6" />}
                title="No expenses yet"
                hint={isDraft ? "Tap + to add your first one." : undefined}
              />
            </div>
          ) : (
            <ListCard>
              {items.map((it) => (
                <ItemRow
                  key={it.id}
                  item={it}
                  threshold={receiptThreshold}
                  categories={cats.data}
                />
              ))}
            </ListCard>
          )}
        </section>

        {events.length > 0 && (
          <section>
            <h2 className="mb-2 px-1 text-[15px] font-bold text-foreground">Activity</h2>
            <div className={cn(card, "space-y-4 p-4")}>
              {events.map((ev) => (
                <div key={ev.id} className="flex gap-3">
                  <span
                    className={cn(
                      "mt-1.5 size-2.5 shrink-0 rounded-full",
                      statusTone[ev.to_status].dot,
                    )}
                  />
                  <div className="min-w-0">
                    <p className="text-[14px] font-medium text-foreground">
                      {STATUS_LABEL[ev.to_status]}
                    </p>
                    <p className="text-[12px] text-muted-foreground">{formatDate(ev.created_at)}</p>
                    {ev.comment && (
                      <p className="mt-0.5 text-[13px] text-muted-foreground">{ev.comment}</p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {isDraft && (
          <button
            type="button"
            disabled={actions.busy}
            onClick={() => actions.remove()}
            className="mx-auto flex items-center gap-1.5 py-2 text-[13px] font-medium text-red-600"
          >
            <Trash2 className="size-4" /> Delete claim
          </button>
        )}
      </div>

      {(isDraft || claim.status === "submitted" || claim.status === "rejected") && (
        <div className="fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+3.6rem)] z-20 border-t border-border bg-card/95 px-4 pb-3 pt-3 backdrop-blur-xl">
          <div className="mx-auto flex max-w-md gap-3">
            {isDraft && (
              <>
                <button
                  type="button"
                  disabled={actions.busy || items.length === 0}
                  onClick={() => {
                    haptic(12);
                    actions.submit();
                  }}
                  className="flex h-12 flex-1 items-center justify-center gap-2 rounded-full bg-primary text-[15px] font-semibold text-primary-foreground transition active:scale-[0.98] disabled:opacity-50"
                >
                  <Send className="size-4" /> Submit {formatINR(claim.total_amount)}
                </button>
              </>
            )}
            {claim.status === "submitted" && (
              <button
                type="button"
                disabled={actions.busy}
                onClick={() => actions.reopen("Claim withdrawn. You can edit it now.")}
                className="flex h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-muted text-[15px] font-semibold text-foreground/80 active:bg-border"
              >
                <Undo2 className="size-4" /> Withdraw
              </button>
            )}
            {claim.status === "rejected" && (
              <button
                type="button"
                disabled={actions.busy}
                onClick={() => actions.reopen("Back in drafts. Fix it and submit again.")}
                className="flex h-12 flex-1 items-center justify-center gap-2 rounded-full bg-primary text-[15px] font-semibold text-primary-foreground active:scale-[0.98]"
              >
                <Undo2 className="size-4" /> Edit and resubmit
              </button>
            )}
          </div>
        </div>
      )}
    </>
  );
}
