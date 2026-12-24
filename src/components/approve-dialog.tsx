import { RotateCcw, Scissors } from "lucide-react";
import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  buildCuts,
  formatDate,
  formatINR,
  type ClaimItem,
  type CutInput,
} from "@/lib/reimbursement";

export interface ApprovePayload {
  comment: string | null;
  cuts: Array<{ item_id: string; approved_amount: number; reason: string }>;
  approvedTotal: number;
  claimedTotal: number;
}

/**
 * Approve a claim, in full or line by line. Each line starts approved in full; the approver can
 * lower its amount (down to ₹0) and must say why. The approved total goes to the ledger.
 */
export function ApproveDialog({
  open,
  onOpenChange,
  title,
  items,
  busy,
  allowCuts = true,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  items: ClaimItem[];
  busy?: boolean;
  /** Partial approval is on and this approver holds the right; otherwise lines are approved in full. */
  allowCuts?: boolean;
  onConfirm: (p: ApprovePayload) => void;
}) {
  const [edits, setEdits] = useState<Record<string, CutInput>>({});
  const [comment, setComment] = useState("");
  const [touched, setTouched] = useState(false);

  const result = useMemo(() => buildCuts(items, edits), [items, edits]);
  const claimedTotal = items.reduce((s, i) => s + Math.round(Number(i.amount) * 100), 0) / 100;
  // live total, even while one line is still invalid
  const liveApproved =
    items.reduce((s, i) => {
      const raw = (edits[i.id]?.approved ?? "").replace(/[₹,\s]/g, "");
      const n = raw === "" ? Number(i.amount) : Number(raw);
      return s + (Number.isFinite(n) ? Math.round(Math.min(n, Number(i.amount)) * 100) : 0);
    }, 0) / 100;
  const cutCount = items.filter((i) => {
    const raw = (edits[i.id]?.approved ?? "").replace(/[₹,\s]/g, "");
    return raw !== "" && Number(raw) < Number(i.amount);
  }).length;
  const partial = liveApproved < claimedTotal;

  function reset() {
    setEdits({});
    setComment("");
    setTouched(false);
  }
  function set(id: string, patch: Partial<CutInput>) {
    setEdits((e) => ({
      ...e,
      [id]: { approved: e[id]?.approved ?? "", reason: e[id]?.reason ?? "", ...patch },
    }));
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) reset();
        onOpenChange(next);
      }}
    >
      <DialogContent className="max-h-[92dvh] max-w-4xl grid-rows-[auto_minmax(0,1fr)_auto] gap-0 overflow-hidden p-0">
        <DialogHeader className="border-b px-6 py-4">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {allowCuts
              ? "Every line is approved in full unless you lower it. A lowered line needs a reason, and the user will see it. The approved amount is what goes to the ledger."
              : "Every line is approved in full. Partial approval is turned off or not one of your rights."}
          </DialogDescription>
        </DialogHeader>

        <div className="overflow-auto">
          <table className="w-full text-[13px]">
            <thead className="sticky top-0 z-10 bg-muted/60 text-left text-[12px] text-muted-foreground backdrop-blur">
              <tr>
                <th className="px-4 py-2 font-medium">Line</th>
                <th className="px-3 py-2 text-right font-medium">Claimed</th>
                <th className="w-36 px-3 py-2 text-right font-medium">Approve</th>
                <th className="min-w-56 px-3 py-2 font-medium">Reason for cut</th>
                <th className="w-10" />
              </tr>
            </thead>
            <tbody>
              {items.map((it) => {
                const e = edits[it.id];
                const raw = (e?.approved ?? "").replace(/[₹,\s]/g, "");
                const value = raw === "" ? Number(it.amount) : Number(raw);
                const cut = raw !== "" && Number.isFinite(value) && value < Number(it.amount);
                const bad = touched && !result.ok && result.itemId === it.id ? result.error : null;
                return (
                  <tr
                    key={it.id}
                    className={cn(
                      "border-t align-top",
                      cut && "bg-amber-50/70 dark:bg-amber-950/20",
                    )}
                  >
                    <td className="px-4 py-2">
                      <div className="font-medium">{it.description}</div>
                      <div className="text-[12px] text-muted-foreground">
                        {formatDate(it.expense_date)} ·{" "}
                        {it.expense_categories?.name ?? "No category"}
                      </div>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatINR(it.amount)}</td>
                    <td className="px-3 py-2">
                      <Input
                        aria-label={`Approved amount for ${it.description}`}
                        inputMode="decimal"
                        className={cn("h-8 text-right tabular-nums", bad && "border-destructive")}
                        placeholder={Number(it.amount).toFixed(2)}
                        value={e?.approved ?? ""}
                        disabled={!allowCuts}
                        onChange={(ev) => set(it.id, { approved: ev.target.value })}
                      />
                    </td>
                    <td className="px-3 py-2">
                      <Input
                        aria-label={`Reason for cutting ${it.description}`}
                        className={cn("h-8", bad && cut && "border-destructive")}
                        placeholder={cut ? "Why is this lower? *" : "Only needed when lowered"}
                        disabled={!cut}
                        maxLength={300}
                        value={e?.reason ?? ""}
                        onChange={(ev) => set(it.id, { reason: ev.target.value })}
                      />
                      {bad && <p className="mt-1 text-[12px] text-destructive">{bad}</p>}
                    </td>
                    <td className="py-2 pr-3">
                      {e?.approved ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-8 px-2"
                          title="Approve this line in full"
                          aria-label="Approve this line in full"
                          onClick={() => set(it.id, { approved: "", reason: "" })}
                        >
                          <RotateCcw className="size-3.5" />
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-8 px-2"
                          title="Do not approve this line (₹0)"
                          aria-label="Do not approve this line"
                          onClick={() => set(it.id, { approved: "0" })}
                        >
                          <Scissors className="size-3.5" />
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="space-y-3 border-t bg-muted/30 px-6 py-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2 text-[13px]">
            <span className="text-muted-foreground">
              Claimed {formatINR(claimedTotal)}
              {liveApproved < claimedTotal && (
                <>
                  {" "}
                  · Not approved{" "}
                  <span className="font-medium text-amber-800 dark:text-amber-300">
                    {formatINR(claimedTotal - liveApproved)}
                  </span>
                </>
              )}
            </span>
            <span className="text-base font-semibold tabular-nums">
              Approve {formatINR(liveApproved)}
            </span>
          </div>
          {touched && !result.ok && !result.itemId && (
            <p className="text-[13px] text-destructive">{result.error}</p>
          )}
          <label className="block space-y-1.5 text-[13px]">
            <span className="font-medium">Comment (optional)</span>
            <Textarea value={comment} onChange={(e) => setComment(e.target.value)} rows={2} />
          </label>
          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              disabled={busy}
              onClick={() => {
                setTouched(true);
                if (!result.ok) return;
                onConfirm({
                  comment: comment.trim() || null,
                  cuts: result.cuts,
                  approvedTotal: result.approvedTotal,
                  claimedTotal: result.claimedTotal,
                });
              }}
            >
              {partial
                ? `Approve ${formatINR(liveApproved)} (${cutCount} ${cutCount === 1 ? "line" : "lines"} cut)`
                : "Approve in full"}
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}
