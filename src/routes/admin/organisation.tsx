import { useMutation, useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";

import {
  FastTab,
  Field,
  FieldGrid,
  PageHeader,
  PageNote,
  RibbonAction,
  pageWidth,
} from "@/components/bc/page";
import { CardPageSkeleton } from "@/components/skeletons";
import { NoAccess } from "@/components/no-access";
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
import { Switch } from "@/components/ui/switch";
import { useAuth } from "@/lib/auth";
import { FEATURES } from "@/lib/rights";
import {
  db,
  errMsg,
  formatINR,
  normalizeOrgCode,
  REQUIRABLE_FIELDS,
  type RequiredField,
} from "@/lib/reimbursement";

const FIELD_LABEL: Record<RequiredField, string> = {
  category: "Category",
  description: "Description",
  source: "Source",
};

function parseMoney(v: string): number | null {
  const n = Number(v.replace(/[₹,\s]/g, ""));
  return v.trim() !== "" && Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
}

export const Route = createFileRoute("/admin/organisation")({
  head: () => ({ meta: [{ title: "Organisation — Pluto" }] }),
  component: OrganisationPage,
});

function OrganisationPage() {
  const {
    isAdmin,
    isSuperAdmin,
    loading,
    orgName,
    orgCode,
    orgId,
    refresh,
    receiptThreshold,
    autoApproveLimit,
    allowFutureDates,
    requiredFields,
    can,
    featureOn,
    disabledFeatures,
  } = useAuth();
  const [receiptAt, setReceiptAt] = useState(String(receiptThreshold));
  const [autoUpTo, setAutoUpTo] = useState(String(autoApproveLimit));
  const [code, setCode] = useState(orgCode ?? "");
  const [name, setName] = useState(orgName ?? "");
  useEffect(() => setName(orgName ?? ""), [orgName]);
  useEffect(() => setCode(orgCode ?? ""), [orgCode]);
  useEffect(() => setReceiptAt(String(receiptThreshold)), [receiptThreshold]);
  useEffect(() => setAutoUpTo(String(autoApproveLimit)), [autoApproveLimit]);

  const members = useQuery({
    queryKey: ["org", "members", orgId],
    enabled: isAdmin,
    queryFn: async () => {
      const { count, error } = await db
        .from("profiles")
        .select("id", { count: "exact", head: true });
      if (error) throw error;
      return count ?? 0;
    },
  });

  const rename = useMutation({
    mutationFn: async () => {
      const { error } = await db.rpc("rename_organization", { p_name: name.trim() });
      if (error) throw error;
    },
    onSuccess: async () => {
      await refresh();
      toast.success("Organisation renamed");
    },
    onError: (e) => toast.error(errMsg(e)),
  });
  const saveCode = useMutation({
    mutationFn: async () => {
      const { error } = await db.rpc("change_org_code", { p_code: normalizeOrgCode(code) });
      if (error) throw error;
    },
    onSuccess: async () => {
      await refresh();
      toast.success("Organisation code changed. Users now sign in with the new code.");
    },
    onError: (e) => toast.error(errMsg(e)),
  });

  // Developer switches are changed here first and saved together with the developer code.
  const [draft, setDraft] = useState<string[] | null>(null);
  const [askCode, setAskCode] = useState(false);
  const shownOff = draft ?? disabledFeatures;
  const draftChanged =
    draft !== null &&
    (draft.length !== disabledFeatures.length || draft.some((f) => !disabledFeatures.includes(f)));
  const features = useMutation({
    mutationFn: async (a: { disabled: string[]; code: string }) => {
      const { data, error } = await db.rpc("set_org_features", {
        p_disabled: a.disabled,
        p_secret: a.code,
      });
      if (error) throw error;
      if (data !== "ok") throw new Error("Wrong developer code");
    },
    onSuccess: async (_r, a) => {
      await refresh();
      setDraft(null);
      setAskCode(false);
      toast.success(
        a.disabled.length === 0
          ? "All features are on"
          : `${a.disabled.length} feature(s) turned off`,
      );
    },
    onError: (e) => toast.error(errMsg(e)),
  });

  const policies = useMutation({
    mutationFn: async () => {
      const receipt = parseMoney(receiptAt);
      const auto = parseMoney(autoUpTo);
      if (receipt === null || auto === null) throw new Error("Enter amounts as numbers");
      const { error } = await db.rpc("update_org_policies", {
        p_receipt_threshold: receipt,
        p_auto_approve_limit: auto,
      });
      if (error) throw error;
    },
    onSuccess: async () => {
      await refresh();
      toast.success("Policies saved");
    },
    onError: (e) => toast.error(errMsg(e)),
  });

  const futureDates = useMutation({
    mutationFn: async (allow: boolean) => {
      const { error } = await db.rpc("set_allow_future_dates", { p_allow: allow });
      if (error) throw error;
      return allow;
    },
    onSuccess: async (allow) => {
      await refresh();
      toast.success(
        allow ? "Users can now enter future-dated expenses" : "Future-dated expenses are off",
      );
    },
    onError: (e) => toast.error(errMsg(e)),
  });

  const mandatory = useMutation({
    mutationFn: async (a: { field: RequiredField; on: boolean }) => {
      const fields = a.on
        ? [...requiredFields.filter((f) => f !== a.field), a.field]
        : requiredFields.filter((f) => f !== a.field);
      const { error } = await db.rpc("set_required_fields", { p_fields: fields });
      if (error) throw error;
      return a;
    },
    onSuccess: async ({ field, on }) => {
      await refresh();
      toast.success(`${FIELD_LABEL[field]} is now ${on ? "mandatory" : "optional"}`);
    },
    onError: (e) => toast.error(errMsg(e)),
  });

  if (loading) return <CardPageSkeleton />;
  if (!isAdmin) return <PageNote>Only admins can open this page.</PageNote>;
  if (!can("setup")) return <NoAccess right="setup" featureOn={featureOn} />;

  const changed = name.trim() !== (orgName ?? "") && name.trim().length > 1;

  return (
    <>
      <PageHeader title="Organisation" subtitle={orgName ?? undefined} />
      <div className={`${pageWidth} grid items-start gap-4 pt-3 pb-10 xl:grid-cols-2`}>
        <div className="space-y-4">
          <FastTab title="General">
            <dl className="space-y-4">
              <Setting htmlFor="org-name" label="Organisation name">
                <Input id="org-name" value={name} onChange={(e) => setName(e.target.value)} />
                <RibbonAction
                  tone="primary"
                  disabled={!changed || rename.isPending}
                  onClick={() => rename.mutate()}
                >
                  Save
                </RibbonAction>
              </Setting>
              <Setting htmlFor="org-code" label="Organisation code">
                <Input
                  id="org-code"
                  value={code}
                  onChange={(e) => setCode(e.target.value.toLowerCase())}
                />
                <RibbonAction
                  disabled={
                    saveCode.isPending ||
                    normalizeOrgCode(code) === orgCode ||
                    normalizeOrgCode(code).length < 2
                  }
                  onClick={() => saveCode.mutate()}
                >
                  Change
                </RibbonAction>
              </Setting>
              <Setting label="People in organisation">
                <span className="text-sm tabular-nums">{members.data ?? "—"}</span>
              </Setting>
            </dl>
          </FastTab>
          <FastTab
            title="Expense policies"
            actions={
              <RibbonAction
                tone="primary"
                disabled={
                  policies.isPending ||
                  (parseMoney(receiptAt) === receiptThreshold &&
                    parseMoney(autoUpTo) === autoApproveLimit)
                }
                onClick={() => policies.mutate()}
              >
                Save policies
              </RibbonAction>
            }
          >
            <dl className="space-y-4">
              <Setting htmlFor="receipt-from" label="Receipt required from (₹)">
                <Input
                  id="receipt-from"
                  className="max-w-40"
                  value={receiptAt}
                  inputMode="decimal"
                  onChange={(e) => setReceiptAt(e.target.value)}
                />
              </Setting>
              <Setting htmlFor="auto-approve" label="Auto approve claims up to (₹)">
                <Input
                  id="auto-approve"
                  className="max-w-40"
                  value={autoUpTo}
                  inputMode="decimal"
                  onChange={(e) => setAutoUpTo(e.target.value)}
                />
              </Setting>
              <Setting htmlFor="allow-future-dates" label="Future-dated expenses">
                <Switch
                  id="allow-future-dates"
                  checked={allowFutureDates}
                  disabled={futureDates.isPending}
                  onCheckedChange={(v) => futureDates.mutate(v)}
                />
                <span className="text-[13px] text-muted-foreground">
                  {allowFutureDates
                    ? "On: users can pick a date after today"
                    : "Off: expenses cannot be dated after today"}
                </span>
              </Setting>
            </dl>
          </FastTab>
          <FastTab title="User sign-in">
            <p className="text-[13px] text-muted-foreground">
              Users sign in as <b>name@{orgCode}</b>.
            </p>
          </FastTab>
        </div>
        <div className="space-y-4">
          <FastTab
            title="Mandatory fields"
            summary={
              requiredFields.length === 0
                ? "All optional"
                : `${requiredFields.map((f) => FIELD_LABEL[f]).join(", ")} mandatory`
            }
          >
            <p className="mb-3 text-[13px] text-muted-foreground">
              Choose what users must fill in for every expense. A claim that misses a mandatory
              field can't be sent, on the website or in the app.
            </p>
            <ul className="divide-y rounded-xl border">
              {REQUIRABLE_FIELDS.map((f) => {
                const on = requiredFields.includes(f);
                return (
                  <li key={f} className="flex items-center justify-between gap-4 px-4 py-3">
                    <label htmlFor={`required-${f}`} className="min-w-0 cursor-pointer">
                      <span className="block text-sm font-medium">{FIELD_LABEL[f]}</span>
                      <span className="block text-[13px] text-muted-foreground">
                        {on
                          ? "Mandatory: users must fill it in"
                          : "Optional: users can leave it out"}
                      </span>
                    </label>
                    <Switch
                      id={`required-${f}`}
                      checked={on}
                      disabled={mandatory.isPending}
                      onCheckedChange={(v) => mandatory.mutate({ field: f, on: v })}
                    />
                  </li>
                );
              })}
            </ul>
          </FastTab>
          {isSuperAdmin && (
            <FastTab
              title="Developer"
              summary={
                disabledFeatures.length === 0 ? "All features on" : `${disabledFeatures.length} off`
              }
              actions={
                <span className="flex items-center gap-1">
                  {draftChanged && (
                    <RibbonAction onClick={() => setDraft(null)}>Undo changes</RibbonAction>
                  )}
                  <RibbonAction
                    tone="primary"
                    disabled={!draftChanged || features.isPending}
                    onClick={() => setAskCode(true)}
                  >
                    Save switches
                  </RibbonAction>
                </span>
              }
            >
              <p className="mb-3 text-[13px] text-muted-foreground">
                Turn optional features on or off for the whole organisation. When a feature is off,
                its buttons are hidden and the database refuses it. Entries already posted stay in
                the Ledger and Reports. Only the super admin sees this tab, and saving needs the
                16-digit developer code.
              </p>
              <ul className="divide-y rounded-xl border">
                {FEATURES.map((f) => {
                  const on = !shownOff.includes(f.key);
                  return (
                    <li key={f.key} className="flex items-center justify-between gap-4 px-4 py-3">
                      <label htmlFor={`feat-${f.key}`} className="min-w-0 cursor-pointer">
                        <span className="block text-sm font-medium">{f.label}</span>
                        <span className="block text-[13px] text-muted-foreground">{f.hint}</span>
                      </label>
                      <Switch
                        id={`feat-${f.key}`}
                        checked={on}
                        disabled={features.isPending}
                        onCheckedChange={(v) =>
                          setDraft(v ? shownOff.filter((x) => x !== f.key) : [...shownOff, f.key])
                        }
                      />
                    </li>
                  );
                })}
              </ul>
            </FastTab>
          )}
          <CodeDialog
            open={askCode}
            busy={features.isPending}
            onClose={() => setAskCode(false)}
            onConfirm={(code) => draft && features.mutate({ disabled: draft, code })}
          />
        </div>
      </div>
    </>
  );
}

/** One setting: its name, then the box or switch that changes it. */
function Setting({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor?: string;
  children: ReactNode;
}) {
  return (
    <div className="grid items-center gap-x-4 gap-y-1.5 sm:grid-cols-[14rem_1fr]">
      <dt className="text-sm text-muted-foreground">
        {htmlFor ? <label htmlFor={htmlFor}>{label}</label> : label}
      </dt>
      <dd className="flex min-w-0 items-center gap-2">{children}</dd>
    </div>
  );
}

/** Asks for the 16-digit developer code before the Developer switches are saved. */
function CodeDialog({
  open,
  busy,
  onClose,
  onConfirm,
}: {
  open: boolean;
  busy: boolean;
  onClose: () => void;
  onConfirm: (code: string) => void;
}) {
  const [code, setCode] = useState("");
  const digits = code.replace(/\D/g, "");
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) {
          setCode("");
          onClose();
        }
      }}
    >
      <DialogContent className="max-w-sm">
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (digits.length === 16) onConfirm(digits);
          }}
        >
          <DialogHeader>
            <DialogTitle>Developer code</DialogTitle>
            <DialogDescription>
              Enter the 16-digit developer code to save the switches. Five wrong tries lock it for
              15 minutes.
            </DialogDescription>
          </DialogHeader>
          <Input
            autoFocus
            aria-label="Developer code"
            type="password"
            inputMode="numeric"
            autoComplete="off"
            placeholder="0000 0000 0000 0000"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            className="h-9 tracking-widest"
          />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={digits.length !== 16 || busy}>
              {busy ? "Saving…" : "Save switches"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
