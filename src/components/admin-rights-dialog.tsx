import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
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
import { db, errMsg } from "@/lib/reimbursement";
import { RIGHTS, type Feature, type Right } from "@/lib/rights";

/**
 * One admin's setup: which rights they hold. Only the super admin opens it. A right whose feature
 * is turned off for the organisation shows as off for everyone, with a note.
 */
export function AdminRightsDialog({
  admin,
  denied,
  disabledFeatures,
  onClose,
}: {
  admin: { id: string; name: string; isSuper: boolean } | null;
  denied: Right[];
  disabledFeatures: string[];
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [off, setOff] = useState<Set<Right>>(new Set(denied));
  const key = admin?.id ?? "";
  // Start from the saved rights each time another admin is opened.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setOff(new Set(denied)), [key, denied.join(",")]);

  const save = useMutation({
    mutationFn: async () => {
      const { error } = await db.rpc("set_admin_rights", {
        p_user: admin!.id,
        p_denied: [...off],
      });
      if (error) throw error;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["admin", "admins"] });
      toast.success(`Rights saved for ${admin?.name ?? "admin"}`);
      onClose();
    },
    onError: (e) => toast.error(errMsg(e)),
  });

  const changed =
    off.size !== denied.length ||
    denied.some((d) => !off.has(d)) ||
    [...off].some((d) => !denied.includes(d));
  const held = RIGHTS.length - off.size;

  return (
    <Dialog open={admin !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{admin?.name ?? "Admin"} · setup</DialogTitle>
          <DialogDescription>
            {admin?.isSuper
              ? "The super admin always has every right."
              : `Tick what this admin may do. ${held} of ${RIGHTS.length} rights on.`}
          </DialogDescription>
        </DialogHeader>
        <ul className="divide-y rounded-md border">
          {RIGHTS.map((r) => {
            const featureOff = !!r.feature && disabledFeatures.includes(r.feature as Feature);
            const checked = admin?.isSuper ? true : !off.has(r.key);
            return (
              <li key={r.key} className="flex items-start gap-3 px-3 py-2">
                <Checkbox
                  id={`right-${r.key}`}
                  className="mt-0.5"
                  checked={checked}
                  disabled={admin?.isSuper || save.isPending}
                  onCheckedChange={(v) =>
                    setOff((prev) => {
                      const next = new Set(prev);
                      if (v === true) next.delete(r.key);
                      else next.add(r.key);
                      return next;
                    })
                  }
                />
                <label htmlFor={`right-${r.key}`} className="min-w-0 cursor-pointer">
                  <span className="block text-[13px] font-medium">{r.label}</span>
                  <span className="block text-[12px] text-muted-foreground">
                    {r.hint}
                    {featureOff && " · turned off for the organisation (Organisation → Developer)"}
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
        <DialogFooter>
          {!admin?.isSuper && (
            <Button
              type="button"
              variant="ghost"
              className="mr-auto"
              onClick={() => setOff(new Set())}
              disabled={off.size === 0}
            >
              Give all rights
            </Button>
          )}
          <Button type="button" variant="outline" onClick={onClose}>
            {admin?.isSuper ? "Close" : "Cancel"}
          </Button>
          {!admin?.isSuper && (
            <Button
              type="button"
              disabled={!changed || save.isPending}
              onClick={() => save.mutate()}
            >
              {save.isPending ? "Saving…" : "Save rights"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
