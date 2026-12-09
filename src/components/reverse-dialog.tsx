import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import type { LedgerSource } from "@/lib/ledger";
import { db, errMsg, formatDate, formatINR } from "@/lib/reimbursement";

export interface ReverseTarget {
  type: LedgerSource;
  /** Row id the reversal points at (claim event, revision, payment, adjustment, vendor payment). */
  id: string;
  documentNo: string;
  /** Posting date the reversal keeps. */
  date: string;
  /** Size of the entry (positive). */
  amount: number;
  /** One line each: what the reversal changes for people and figures (Due, claim, direct spend). */
  effects: string[];
}

/**
 * The warning before a reversal: says exactly what will be posted, what it does to Due, and that it
 * cannot be undone. Needs a reason and a tick before the button works.
 */
export function ReverseDialog({
  target,
  onClose,
  onDone,
}: {
  target: ReverseTarget | null;
  onClose: () => void;
  onDone?: () => void;
}) {
  const qc = useQueryClient();
  const [reason, setReason] = useState("");
  const [sure, setSure] = useState(false);
  const [touched, setTouched] = useState(false);

  const reset = () => {
    setReason("");
    setSure(false);
    setTouched(false);
  };

  const reverse = useMutation({
    mutationFn: async (t: ReverseTarget) => {
      const { error } = await db.rpc("reverse_ledger_entry", {
        p_type: t.type,
        p_id: t.id,
        p_reason: reason.trim(),
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(`${target?.documentNo ?? "Entry"} reversed`);
      for (const key of [
        "admin",
        "payments",
        "adjustments",
        "vendor-payments",
        "claim",
        "claims",
        "claim-revisions",
        "claim-items",
      ])
        void qc.invalidateQueries({ queryKey: [key] });
      reset();
      onDone?.();
      onClose();
    },
    onError: (e) => toast.error(errMsg(e)),
  });

  const missing = !reason.trim();
  return (
    <Dialog
      open={target !== null}
      onOpenChange={(o) => {
        if (!o) {
          reset();
          onClose();
        }
      }}
    >
      {target && (
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Reverse {target.documentNo}?</DialogTitle>
            <DialogDescription>Read this before you continue.</DialogDescription>
          </DialogHeader>

          <div className="space-y-2 rounded-md border border-red-300 bg-red-50 p-3 text-[13px] text-red-950 dark:border-red-900 dark:bg-red-950/30 dark:text-red-100">
            <p className="flex items-center gap-2 font-semibold">
              <AlertTriangle className="size-4 shrink-0" /> This cannot be undone
            </p>
            <ul className="list-disc space-y-1 pl-5">
              <li>
                Posts the exact opposite entry of {formatINR(target.amount)} under{" "}
                <span className="font-mono">{target.documentNo}</span>, on the same posting date (
                {formatDate(target.date)}).
              </li>
              {target.effects.map((e) => (
                <li key={e}>{e}</li>
              ))}
              <li>
                The original entry stays in the ledger, marked Reversed. A reversal cannot be
                reversed.
              </li>
            </ul>
          </div>

          <label className="block space-y-1.5 text-[13px]">
            <span className="font-medium">Reason *</span>
            <Textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={3}
              maxLength={500}
              placeholder="Why is this being reversed?"
            />
            {touched && missing && (
              <span className="block text-xs text-destructive">Give a reason.</span>
            )}
          </label>
          <label className="flex items-start gap-2 text-[13px]">
            <Checkbox
              checked={sure}
              onCheckedChange={(v) => setSure(v === true)}
              className="mt-0.5"
            />
            <span>I understand this posts a reversal in the ledger and cannot be undone.</span>
          </label>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                reset();
                onClose();
              }}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={!sure || reverse.isPending}
              onClick={() => {
                setTouched(true);
                if (missing) return;
                reverse.mutate(target);
              }}
            >
              {reverse.isPending ? "Reversing…" : `Reverse ${target.documentNo}`}
            </Button>
          </DialogFooter>
        </DialogContent>
      )}
    </Dialog>
  );
}
