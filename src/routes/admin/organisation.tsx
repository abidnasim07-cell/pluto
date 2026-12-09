import { useMutation, useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { FastTab, Field, FieldGrid, PageHeader, RibbonAction } from "@/components/bc/page";
import { CardPageSkeleton } from "@/components/skeletons";
import { NoAccess } from "@/components/no-access";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useAuth } from "@/lib/auth";
import { FEATURES } from "@/lib/rights";
import { db, errMsg, formatINR, normalizeOrgCode } from "@/lib/reimbursement";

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

  const features = useMutation({
    mutationFn: async (disabled: string[]) => {
      const { error } = await db.rpc("set_org_features", { p_disabled: disabled });
      if (error) throw error;
    },
    onSuccess: async (_r, disabled) => {
      await refresh();
      toast.success(
        disabled.length === 0 ? "All features are on" : `${disabled.length} feature(s) turned off`,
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

  if (loading) return <CardPageSkeleton />;
  if (!isAdmin) return <p className="p-6 text-sm">Only admins can open this page.</p>;
  if (!can("setup")) return <NoAccess right="setup" featureOn={featureOn} />;

  const changed = name.trim() !== (orgName ?? "") && name.trim().length > 1;

  return (
    <>
      <PageHeader title="Organisation" subtitle={orgName ?? undefined}>
        <RibbonAction
          tone="primary"
          disabled={!changed || rename.isPending}
          onClick={() => rename.mutate()}
        >
          Save
        </RibbonAction>
      </PageHeader>
      <div className="max-w-3xl space-y-4 p-6">
        <FastTab title="General">
          <FieldGrid>
            <Field label="Organisation name">
              <Input value={name} onChange={(e) => setName(e.target.value)} className="h-8" />
            </Field>
            <Field label="Organisation code">
              <div className="flex items-center gap-2">
                <Input
                  value={code}
                  onChange={(e) => setCode(e.target.value.toLowerCase())}
                  className="h-8"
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
              </div>
            </Field>
            <Field label="People in organisation">{members.data ?? "—"}</Field>
          </FieldGrid>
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
          <FieldGrid>
            <Field label="Receipt required from (₹)">
              <Input
                value={receiptAt}
                inputMode="decimal"
                onChange={(e) => setReceiptAt(e.target.value)}
                className="h-8"
              />
            </Field>
            <Field label="Auto approve claims up to (₹)">
              <Input
                value={autoUpTo}
                inputMode="decimal"
                onChange={(e) => setAutoUpTo(e.target.value)}
                className="h-8"
              />
            </Field>
          </FieldGrid>
        </FastTab>
        {isSuperAdmin && (
          <FastTab
            title="Developer"
            summary={
              disabledFeatures.length === 0 ? "All features on" : `${disabledFeatures.length} off`
            }
          >
            <p className="mb-3 text-[13px] text-muted-foreground">
              Turn optional features on or off for the whole organisation. When a feature is off,
              its buttons are hidden and the database refuses it. Entries already posted stay in the
              Ledger and Reports. Only the super admin sees this tab.
            </p>
            <ul className="divide-y rounded-md border">
              {FEATURES.map((f) => {
                const on = !disabledFeatures.includes(f.key);
                return (
                  <li key={f.key} className="flex items-center justify-between gap-4 px-3 py-2.5">
                    <label htmlFor={`feat-${f.key}`} className="min-w-0 cursor-pointer">
                      <span className="block text-[13px] font-medium">{f.label}</span>
                      <span className="block text-[12px] text-muted-foreground">{f.hint}</span>
                    </label>
                    <Switch
                      id={`feat-${f.key}`}
                      checked={on}
                      disabled={features.isPending}
                      onCheckedChange={(v) =>
                        features.mutate(
                          v
                            ? disabledFeatures.filter((x) => x !== f.key)
                            : [...disabledFeatures, f.key],
                        )
                      }
                    />
                  </li>
                );
              })}
            </ul>
          </FastTab>
        )}
        <FastTab title="User sign-in">
          <p className="text-[13px] text-muted-foreground">
            Users sign in as <b>name@{orgCode}</b>.
          </p>
        </FastTab>
      </div>
    </>
  );
}
