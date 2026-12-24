import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, useBlocker, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, CheckSquare, KeyRound, Save, Square, Undo2, UserMinus } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { FastTab, PageHeader, PageNote, RibbonAction, pageWidth } from "@/components/bc/page";
import { ListPageSkeleton } from "@/components/skeletons";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { manageAdmin, useAdmins } from "@/lib/admins";
import { useAuth } from "@/lib/auth";
import { db, errMsg } from "@/lib/reimbursement";
import { RIGHTS, type Feature, type Right } from "@/lib/rights";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/admin/admins/$id")({
  head: () => ({ meta: [{ title: "Admin setup — Pluto" }] }),
  component: AdminSetup,
});

const NONE: Right[] = [];

/**
 * One admin's setup as a full page: rights, password reset, removal and the super admin
 * transfer. Only the super admin opens it. Leaving with unsaved rights asks first.
 */
function AdminSetup() {
  const { id } = Route.useParams();
  const { isSuperAdmin, loading, userId, disabledFeatures } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const q = useAdmins(isSuperAdmin);
  const admin = q.data?.find((a) => a.id === id);
  const saved = admin?.denied ?? NONE;

  const [off, setOff] = useState<Set<Right>>(new Set(saved));
  const [dialog, setDialog] = useState<"reset" | "remove" | null>(null);
  const [password, setPassword] = useState("");
  const [handover, setHandover] = useState(false);
  const [confirmName, setConfirmName] = useState("");
  // Set just before we leave on purpose (after saving or removing), so the guard lets us go.
  const leaving = useRef(false);

  // Start from the saved rights whenever they load or change.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setOff(new Set(saved)), [id, saved.join(",")]);

  const isSuper = admin?.role === "super_admin";
  const isSelf = admin?.id === userId;
  const name = admin?.full_name || admin?.email || "Admin";
  const changed = !isSuper && (off.size !== saved.length || saved.some((d) => !off.has(d)));
  const held = RIGHTS.length - off.size;

  const blocker = useBlocker({
    shouldBlockFn: () => changed && !leaving.current,
    enableBeforeUnload: () => changed && !leaving.current,
    withResolver: true,
  });

  const back = () => void navigate({ to: "/admin/admins" });

  const save = useMutation({
    mutationFn: async () => {
      const { error } = await db.rpc("set_admin_rights", { p_user: id, p_denied: [...off] });
      if (error) throw error;
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["admin", "admins"] });
      toast.success(`Rights saved for ${name}`);
    },
    onError: (e) => toast.error(errMsg(e)),
  });

  const reset = useMutation({
    mutationFn: () => manageAdmin({ action: "reset_password", user_id: id, password }),
    onSuccess: () => {
      toast.success(`Password changed for ${name}. Share the new one with them.`);
      setDialog(null);
      setPassword("");
    },
    onError: (e) => toast.error(errMsg(e)),
  });

  const remove = useMutation({
    mutationFn: () => manageAdmin({ action: "delete", user_id: id }),
    onSuccess: async () => {
      toast.success(`${name} removed`);
      leaving.current = true;
      await qc.invalidateQueries({ queryKey: ["admin", "admins"] });
      back();
    },
    onError: (e) => toast.error(errMsg(e)),
  });

  // The database checks the typed name, swaps the two roles in one step and logs it; the old
  // super admin stays an admin with every right.
  const transfer = useMutation({
    mutationFn: async () => {
      const { error } = await db.rpc("transfer_super_admin", {
        p_user: id,
        p_confirm_name: confirmName,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(`${name} is now the super admin. You are an admin.`);
      leaving.current = true;
      // Reload so the whole app picks up the new role.
      window.setTimeout(() => window.location.assign("/admin"), 900);
    },
    onError: (e) => toast.error(errMsg(e)),
  });
  const nameMatches =
    confirmName.trim() !== "" && confirmName.trim().toLowerCase() === name.trim().toLowerCase();

  if (loading || (isSuperAdmin && q.isLoading)) return <ListPageSkeleton />;
  if (!isSuperAdmin) return <PageNote>Only the super admin can open this page.</PageNote>;
  if (!admin)
    return (
      <div className={cn(pageWidth, "space-y-3 py-10 text-sm")}>
        <p>This admin was not found. They may have been removed.</p>
        <Button variant="outline" size="sm" onClick={back}>
          <ArrowLeft className="mr-1.5 size-4" />
          Back to Admins
        </Button>
      </div>
    );

  const busy = save.isPending || transfer.isPending || remove.isPending;

  return (
    <>
      <PageHeader
        title={`${name} · Admin setup`}
        subtitle={
          <span className="inline-flex flex-wrap items-center gap-2">
            <span>{admin.email}</span>
            <span className="rounded-full bg-secondary px-2 py-0.5 text-[11px] font-semibold text-secondary-foreground">
              {isSuper ? "Super admin" : "Admin"}
            </span>
            {isSelf && <span>(you)</span>}
          </span>
        }
      >
        {changed && (
          <span role="status" className="mr-2 text-[13px] font-medium text-amber-800">
            Unsaved changes
          </span>
        )}
        <RibbonAction icon={ArrowLeft} onClick={back}>
          Back
        </RibbonAction>
        {!isSuper && (
          <>
            <RibbonAction icon={KeyRound} disabled={busy} onClick={() => setDialog("reset")}>
              Reset password
            </RibbonAction>
            <RibbonAction
              icon={UserMinus}
              tone="danger"
              disabled={busy}
              onClick={() => setDialog("remove")}
            >
              Remove admin
            </RibbonAction>
            <RibbonAction
              icon={Save}
              tone="primary"
              disabled={!changed || busy}
              onClick={() => save.mutate()}
            >
              {save.isPending ? "Saving…" : "Save"}
            </RibbonAction>
          </>
        )}
      </PageHeader>

      <div className={cn(pageWidth, "space-y-4 pt-3 pb-10")}>
        <FastTab
          title="Rights"
          summary={isSuper ? "All rights" : `${held} of ${RIGHTS.length} on`}
          actions={
            <span className="flex flex-wrap items-center gap-2">
              <span className="mr-2 text-[13px] text-muted-foreground">
                {isSuper ? "All rights" : `${held} of ${RIGHTS.length} rights on`}
              </span>
              {!isSuper && (
                <>
                  <RibbonAction
                    icon={CheckSquare}
                    disabled={off.size === 0 || busy}
                    onClick={() => setOff(new Set())}
                  >
                    Select all
                  </RibbonAction>
                  <RibbonAction
                    icon={Square}
                    disabled={off.size === RIGHTS.length || busy}
                    onClick={() => setOff(new Set(RIGHTS.map((r) => r.key)))}
                  >
                    Select none
                  </RibbonAction>
                  <RibbonAction
                    icon={Undo2}
                    disabled={!changed || busy}
                    onClick={() => setOff(new Set(saved))}
                  >
                    Undo changes
                  </RibbonAction>
                </>
              )}
            </span>
          }
        >
          {isSuper && (
            <p className="mb-3 text-sm text-muted-foreground">
              The super admin always has every right.
              {isSelf && " Change your own password from your profile menu (top right)."}
            </p>
          )}
          <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {RIGHTS.map((r) => {
              const featureOff = !!r.feature && disabledFeatures.includes(r.feature as Feature);
              const checked = isSuper || !off.has(r.key);
              const dirty = !isSuper && off.has(r.key) !== saved.includes(r.key);
              return (
                <li key={r.key}>
                  <label
                    htmlFor={`right-${r.key}`}
                    className={cn(
                      "flex h-full cursor-pointer items-start gap-3 rounded-xl border px-4 py-3 transition-colors hover:bg-accent/50",
                      checked && "border-primary/30 bg-primary/5",
                      dirty && "ring-1 ring-amber-400",
                    )}
                  >
                    <Checkbox
                      id={`right-${r.key}`}
                      className="mt-0.5"
                      checked={checked}
                      disabled={isSuper || busy}
                      onCheckedChange={(v) =>
                        setOff((prev) => {
                          const next = new Set(prev);
                          if (v === true) next.delete(r.key);
                          else next.add(r.key);
                          return next;
                        })
                      }
                    />
                    <span className="min-w-0">
                      <span className="block text-sm font-medium">{r.label}</span>
                      <span className="block text-[13px] text-muted-foreground">{r.hint}</span>
                      {featureOff && (
                        <span className="mt-0.5 block text-[13px] text-amber-800">
                          Turned off for the organisation (Organisation → Developer)
                        </span>
                      )}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        </FastTab>

        {!isSuper && (
          <FastTab title="Make super admin" defaultOpen={false}>
            <div className="space-y-2 rounded-xl border border-red-200 bg-red-50/60 p-4">
              <p className="text-[13px] text-red-800">
                Hands your super admin authority to {name}. You become an ordinary admin with all
                rights, and only they can give it back.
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
                  className="max-w-sm space-y-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (nameMatches) transfer.mutate();
                  }}
                >
                  <label htmlFor="confirm-super" className="block text-[13px] text-red-800">
                    Type <span className="font-semibold">{name}</span> to confirm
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
          </FastTab>
        )}
      </div>

      {/* Leaving with unsaved rights. */}
      <Dialog open={blocker.status === "blocked"} onOpenChange={(o) => !o && blocker.reset?.()}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Leave without saving?</DialogTitle>
            <DialogDescription>
              Your changes to {name}&apos;s rights are not saved yet.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => blocker.reset?.()}>
              Stay
            </Button>
            <Button variant="destructive" onClick={() => blocker.proceed?.()}>
              Leave without saving
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={dialog !== null} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent>
          <form
            className="space-y-4"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              if (dialog === "reset") reset.mutate();
              else if (dialog === "remove") remove.mutate();
            }}
          >
            <DialogHeader>
              <DialogTitle>{dialog === "reset" ? "Reset password" : "Remove admin"}</DialogTitle>
              <DialogDescription>
                {dialog === "reset"
                  ? `New password for ${name}.`
                  : `${name} will no longer be able to sign in.`}
              </DialogDescription>
            </DialogHeader>
            {dialog === "reset" && (
              <div className="space-y-2">
                <Label htmlFor="adm-pass">New password</Label>
                <Input
                  id="adm-pass"
                  type="text"
                  autoComplete="off"
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </div>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialog(null)}>
                Cancel
              </Button>
              <Button
                type="submit"
                variant={dialog === "remove" ? "destructive" : "default"}
                disabled={reset.isPending || remove.isPending}
              >
                {reset.isPending || remove.isPending
                  ? "Please wait…"
                  : dialog === "reset"
                    ? "Change password"
                    : "Remove admin"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
