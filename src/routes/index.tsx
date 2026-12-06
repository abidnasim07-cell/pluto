import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";

import { useAuth } from "@/lib/auth";
import { homePathFor } from "@/lib/reimbursement";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Pluto" },
      { name: "description", content: "Submit, approve and pay employee expense reimbursements." },
    ],
  }),
  component: Index,
});

function Index() {
  const navigate = useNavigate();
  const { session, loading, orgId, isApprover } = useAuth();

  useEffect(() => {
    if (loading) return;
    if (!session) void navigate({ to: "/login", replace: true });
    else void navigate({ to: homePathFor({ hasOrg: !!orgId, isApprover }), replace: true });
  }, [session, loading, orgId, isApprover, navigate]);

  return (
    <div className="flex min-h-screen items-center justify-center text-sm text-muted-foreground">
      Loading…
    </div>
  );
}
