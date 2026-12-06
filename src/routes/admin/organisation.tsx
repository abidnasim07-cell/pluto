import { useMutation, useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { FastTab, Field, FieldGrid, PageHeader, RibbonAction } from "@/components/bc/page";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/lib/auth";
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
  const { isAdmin, loading, orgName, orgCode, orgId, refresh, receiptThreshold, autoApproveLimit } =
    useAuth();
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
      toast.success("Organisation code changed. Employees now sign in with the new code.");
    },
    onError: (e) => toast.error(errMsg(e)),
  });

  const policies = useMutation({
    mutationFn: async () => {
      const receipt = parseMoney(receiptAt);
      const auto = parseMoney(autoUpTo);
      if (receipt === null || auto === null)
        throw new Error("Enter amounts as numbers, for example 500");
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

  if (loading) return null;
  if (!isAdmin) return <p className="p-6 text-sm">Only admins can open this page.</p>;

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
          <p className="mt-3 text-[13px] text-muted-foreground">
            An expense of {formatINR(parseMoney(receiptAt) ?? 0)} or more needs a receipt before the
            claim can be submitted.{" "}
            {(parseMoney(autoUpTo) ?? 0) > 0
              ? `A claim with a total up to ${formatINR(parseMoney(autoUpTo) ?? 0)} is approved automatically when the employee submits it; you can review those under Approvals, Auto approved.`
              : "Auto approval is off: every claim waits for an approver. Enter an amount above 0 to turn it on."}
          </p>
        </FastTab>
        <FastTab title="Employee sign-in">
          <p className="text-[13px] text-muted-foreground">
            Employees sign in as <b>name@{orgCode}</b>, for example <b>abid@{orgCode}</b>, with the
            password you set when you add them under Employees. If you change the code, employees
            use the new one from then on; their passwords stay the same. They can only submit and
            track their own expenses.
          </p>
        </FastTab>
      </div>
    </>
  );
}
