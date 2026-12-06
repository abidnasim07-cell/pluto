import { useMutation, useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { FastTab, Field, FieldGrid, PageHeader, RibbonAction } from "@/components/bc/page";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/lib/auth";
import { db, errMsg } from "@/lib/reimbursement";

export const Route = createFileRoute("/admin/organisation")({
  head: () => ({ meta: [{ title: "Organisation — Pluto" }] }),
  component: OrganisationPage,
});

function OrganisationPage() {
  const { isAdmin, loading, orgName, orgCode, orgId, refresh } = useAuth();
  const [name, setName] = useState(orgName ?? "");
  useEffect(() => setName(orgName ?? ""), [orgName]);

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
            <Field label="Organisation code">{orgCode}</Field>
            <Field label="People in organisation">{members.data ?? "—"}</Field>
          </FieldGrid>
        </FastTab>
        <FastTab title="Employee sign-in">
          <p className="text-[13px] text-muted-foreground">
            Employees sign in as <b>name@{orgCode}</b>, for example <b>abid@{orgCode}</b>, with the
            password you set when you add them under Employees. They can only submit and track their
            own expenses.
          </p>
        </FastTab>
      </div>
    </>
  );
}
