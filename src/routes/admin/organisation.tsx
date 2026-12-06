import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Copy, RefreshCw } from "lucide-react";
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
  const { isAdmin, loading, orgName, orgId, refresh } = useAuth();
  const qc = useQueryClient();
  const [name, setName] = useState(orgName ?? "");
  useEffect(() => setName(orgName ?? ""), [orgName]);

  const code = useQuery({
    queryKey: ["org", "code", orgId],
    enabled: isAdmin,
    queryFn: async () => {
      const { data, error } = await db.rpc("organization_join_code");
      if (error) throw error;
      return data as string;
    },
  });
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
  const regenerate = useMutation({
    mutationFn: async () => {
      const { error } = await db.rpc("regenerate_join_code");
      if (error) throw error;
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["org", "code"] });
      toast.success("New company code created. The old one no longer works.");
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
            <Field label="People in organisation">{members.data ?? "—"}</Field>
          </FieldGrid>
        </FastTab>
        <FastTab title="Company code">
          <p className="mb-3 text-[13px] text-muted-foreground">
            Employees choose “Join an organisation” on the sign-up page and enter this code. Create
            a new code any time to stop the old one from working.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <code className="rounded-sm border bg-muted px-3 py-1.5 text-lg font-semibold tracking-widest">
              {code.data ?? "…"}
            </code>
            <RibbonAction
              icon={Copy}
              disabled={!code.data}
              onClick={() => {
                void navigator.clipboard
                  .writeText(code.data ?? "")
                  .then(() => toast.success("Code copied"))
                  .catch(() => toast.error("Could not copy"));
              }}
            >
              Copy
            </RibbonAction>
            <RibbonAction
              icon={RefreshCw}
              disabled={regenerate.isPending}
              onClick={() => regenerate.mutate()}
            >
              New code
            </RibbonAction>
          </div>
        </FastTab>
      </div>
    </>
  );
}
