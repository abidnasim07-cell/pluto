import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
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
  const [handover, setHandover] = useState(false);
  const [confirmName, setConfirmName] = useState("");
  const key = admin?.id ?? "";
  // Start from the saved rights each time another admin is opened.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setOff(new Set(denied)), [key, denied.join(",")]);
  useEffect(() => {
    setHandover(false);
    setConfirmName("");
  }, [key]);

  // Hand the super admin's authority to this admin. The database checks the typed name, swaps the
  // two roles in one step and logs it; the old super admin stays an admin with every right.
  const transfer = useMutation({
    mutationFn: async () => {
      const { error } = await db.rpc("transfer_super_admin", {
        p_user: admin!.id,
        p_confirm_name: confirmName,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(`${admin?.name ?? "This admin"} is now the super admin. You are an admin.`);
      // Reload so the whole app picks up the new role.
      window.setTimeout(() => window.location.assign("/admin"), 900);
    },
    onError: (e) => toast.error(errMsg(e)),
  });
  const nameMatches =
    confirmName.trim().toLowerCase() === (admin?.name ?? "").trim().toLowerCase() &&
    confirmName.trim() !== "";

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
        {!admin?.isSuper && (
          <div className="space-y-2 rounded-md border border-red-200 bg-red-50/60 p-3">
            <p className="text-[13px] font-medium text-red-800">Make super admin</p>
            <p className="text-[12px] text-red-800/80">
              Hands your super admin authority to {admin?.name ?? "this admin"}. You become an
              ordinary admin with all rights, and only they can give it back.
            </p>
            {!handover ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="border-red-300 text-red-700 hover:bg-red-100"
                onClick={() => setHandover(true)}
              >
                Transfer super admin…
              </Button>
            ) : (
              <form
                className="space-y-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (nameMatches) transfer.mutate();
                }}
              >
                <label htmlFor="confirm-super" className="block text-[12px] text-red-800">
                  Type <span className="font-semibold">{admin?.name}</span> to confirm
                </label>
                <Input
                  id="confirm-super"
                  autoComplete="off"
                  value={confirmName}
                  onChange={(e) => setConfirmName(e.target.value)}
                  disabled={transfer.isPending || transfer.isSuccess}
                />
                <div className="flex gap-2">
                  <Button
                    type="submit"
                    size="sm"
                    variant="destructive"
                    disabled={!nameMatches || transfer.isPending || transfer.isSuccess}
                  >
                    {transfer.isPending ? "Transferring…" : "Transfer super admin"}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setHandover(false);
                      setConfirmName("");
                    }}
                  >
                    Cancel
                  </Button>
                </div>
              </form>
            )}
          </div>
        )}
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
