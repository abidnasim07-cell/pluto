import { RotateCcw } from "lucide-react";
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
import {
  buildRevision,
  formatDate,
  formatINR,
  itemApproved,
  type ClaimItem,
  type CutInput,
} from "@/lib/reimbursement";
import { cn } from "@/lib/utils";

export interface RevisePayload {
  comment: string | null;
  changes: Array<{ item_id: string; approved_amount: number; reason: string }>;
  oldTotal: number;
  newTotal: number;
}

const clean = (s: string | undefined) => (s ?? "").replace(/[₹,\s]/g, "");

/**
 * Revise an approved claim (admins). Each line starts at what is approved now; change any line up
 * to what was claimed or down to ₹0, with a reason. The difference posts to the ledger under the
 * claim's same PRC number.
 */
export function ReviseDialog({
  open,
  onOpenChange,
  title,
  items,
  busy,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  items: ClaimItem[];
  busy?: boolean;
  onConfirm: (p: RevisePayload) => void;
}) {
  const [edits, setEdits] = useState<Record<string, CutInput>>({});
  const [comment, setComment] = useState("");
  const [touched, setTouched] = useState(false);

  const result = useMemo(() => buildRevision(items, edits), [items, edits]);
  const p = (n: number) => Math.round(n * 100);
  const nowTotal = items.reduce((s, i) => s + p(itemApproved(i)), 0) / 100;
  const newValue = (i: ClaimItem) => {
    const raw = clean(edits[i.id]?.approved);
    const n = raw === "" ? itemApproved(i) : Number(raw);
    return Number.isFinite(n) ? Math.min(Math.max(n, 0), Number(i.amount)) : itemApproved(i);
  };
  const liveNew = items.reduce((s, i) => s + p(newValue(i)), 0) / 100;
  const diff = Math.round((liveNew - nowTotal) * 100) / 100;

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
            Change the approved amount of any line, up to what was claimed or down to ₹0. Every
            change needs a reason, and the user will see it. The original approval stays in the
            ledger; the difference posts as a claim revision under the same document number.
          </DialogDescription>
        </DialogHeader>

        <div className="overflow-auto">
          <table className="w-full text-[13px]">
            <thead className="sticky top-0 z-10 bg-muted/60 text-left text-[12px] text-muted-foreground backdrop-blur">
              <tr>
                <th className="px-4 py-2 font-medium">Line</th>
                <th className="px-3 py-2 text-right font-medium">Claimed</th>
                <th className="px-3 py-2 text-right font-medium">Approved now</th>
                <th className="w-36 px-3 py-2 text-right font-medium">New approved</th>
                <th className="min-w-56 px-3 py-2 font-medium">Reason for change</th>
                <th className="w-10" />
              </tr>
            </thead>
            <tbody>
              {items.map((it) => {
                const e = edits[it.id];
                const raw = clean(e?.approved);
                const changed =
                  raw !== "" &&
                  Number.isFinite(Number(raw)) &&
                  p(Number(raw)) !== p(itemApproved(it));
                const bad = touched && !result.ok && result.itemId === it.id ? result.error : null;
                return (
                  <tr
                    key={it.id}
                    className={cn(
                      "border-t align-top",
                      changed && "bg-sky-50/70 dark:bg-sky-950/20",
                    )}
                  >
                    <td className="px-4 py-2">
                      <div className="font-medium">{it.description}</div>
                      <div className="text-[12px] text-muted-foreground">
                        {formatDate(it.expense_date)} ·{" "}
                        {it.expense_categories?.name ?? "No category"}
                      </div>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">
                      {formatINR(it.amount)}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {formatINR(itemApproved(it))}
                    </td>
                    <td className="px-3 py-2">
                      <Input
                        aria-label={`New approved amount for ${it.description}`}
                        inputMode="decimal"
                        className={cn("h-8 text-right tabular-nums", bad && "border-destructive")}
                        placeholder={itemApproved(it).toFixed(2)}
                        value={e?.approved ?? ""}
                        onChange={(ev) => set(it.id, { approved: ev.target.value })}
                      />
                    </td>
                    <td className="px-3 py-2">
                      <Input
                        aria-label={`Reason for changing ${it.description}`}
                        className={cn("h-8", bad && changed && "border-destructive")}
                        placeholder={
                          changed ? "Why is this changing? *" : "Only needed when changed"
                        }
                        disabled={!changed}
                        maxLength={300}
                        value={e?.reason ?? ""}
                        onChange={(ev) => set(it.id, { reason: ev.target.value })}
                      />
                      {bad && <p className="mt-1 text-[12px] text-destructive">{bad}</p>}
                    </td>
                    <td className="py-2 pr-3">
                      {e?.approved && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-8 px-2"
                          title="Keep this line as it is"
                          aria-label="Keep this line as it is"
                          onClick={() => set(it.id, { approved: "", reason: "" })}
                        >
                          <RotateCcw className="size-3.5" />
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
              Approved now {formatINR(nowTotal)}
              {diff !== 0 && (
                <>
                  {" "}
                  · Ledger{" "}
                  <span
                    className={cn(
                      "font-medium",
                      diff > 0
                        ? "text-emerald-700 dark:text-emerald-300"
                        : "text-amber-800 dark:text-amber-300",
                    )}
                  >
                    {diff > 0 ? "+" : "−"}
                    {formatINR(Math.abs(diff))}
                  </span>
                </>
              )}
            </span>
            <span className="text-base font-semibold tabular-nums">
              New approved {formatINR(liveNew)}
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
                  changes: result.changes,
                  oldTotal: result.oldTotal,
                  newTotal: result.newTotal,
                });
              }}
            >
              {diff === 0 ? "Revise" : `Revise to ${formatINR(liveNew)}`}
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}
