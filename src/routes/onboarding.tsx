import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/lib/auth";
import { db, errMsg, homePathFor, normalizeJoinCode } from "@/lib/reimbursement";

export const Route = createFileRoute("/onboarding")({
  ssr: false,
  head: () => ({ meta: [{ title: "Get started — Pluto" }] }),
  component: Onboarding,
});

interface SignupMeta {
  signup_intent?: string;
  org_name?: string;
  join_code?: string;
}

function Onboarding() {
  const navigate = useNavigate();
  const { session, loading, orgId, isApprover, refresh, signOut } = useAuth();
  const meta = (session?.user.user_metadata ?? {}) as SignupMeta;
  const [orgName, setOrgName] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const autoRan = useRef(false);

  useEffect(() => {
    if (loading) return;
    if (!session) void navigate({ to: "/login", replace: true });
    else if (orgId) void navigate({ to: homePathFor({ hasOrg: true, isApprover }), replace: true });
  }, [loading, session, orgId, isApprover, navigate]);

  async function createOrg(name: string) {
    const { error } = await db.rpc("create_organization", { p_name: name.trim() });
    if (error) throw error;
  }
  async function joinOrg(raw: string) {
    const { error } = await db.rpc("join_organization", { p_code: normalizeJoinCode(raw) });
    if (error) throw error;
  }

  async function run(action: () => Promise<void>) {
    setBusy(true);
    try {
      await action();
      await refresh();
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy(false);
    }
  }

  // Finish what the person chose on the sign-up page (it was stored with the account, because
  // with email confirmation there is no session at sign-up time).
  useEffect(() => {
    if (loading || !session || orgId || autoRan.current) return;
    if (meta.signup_intent === "organisation" && meta.org_name?.trim()) {
      autoRan.current = true;
      void run(() => createOrg(meta.org_name ?? ""));
    } else if (meta.signup_intent === "employee" && meta.join_code) {
      autoRan.current = true;
      void run(() => joinOrg(meta.join_code ?? ""));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, session, orgId]);

  function onCreate(e: FormEvent) {
    e.preventDefault();
    void run(() => createOrg(orgName));
  }
  function onJoin(e: FormEvent) {
    e.preventDefault();
    void run(() => joinOrg(code));
  }

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6 bg-bc-page px-4 py-10">
      <div className="flex items-center gap-2.5 text-2xl font-semibold tracking-tight">
        <span className="grid size-9 place-items-center rounded-sm bg-bc-header text-lg font-bold text-bc-accent">
          P
        </span>
        Pluto
      </div>
      <p className="text-sm text-muted-foreground">
        {busy ? "Setting things up…" : "One more step: choose how you will use Pluto."}
      </p>
      <div className="grid w-full max-w-3xl gap-4 md:grid-cols-2">
        <Card className="rounded-sm border-t-4 border-t-bc-accent shadow-sm">
          <CardHeader>
            <CardTitle>Join as an employee</CardTitle>
            <CardDescription>Submit expense claims to your company.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={onJoin} className="space-y-3">
              <Label htmlFor="code">Company code</Label>
              <Input
                id="code"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                className="uppercase tracking-widest"
                required
              />
              <Button type="submit" className="w-full" disabled={busy}>
                Join organisation
              </Button>
            </form>
          </CardContent>
        </Card>
        <Card className="rounded-sm border-t-4 border-t-primary shadow-sm">
          <CardHeader>
            <CardTitle>Register an organisation</CardTitle>
            <CardDescription>
              Be the admin: approve claims, manage people and payments.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={onCreate} className="space-y-3">
              <Label htmlFor="org">Organisation name</Label>
              <Input
                id="org"
                value={orgName}
                onChange={(e) => setOrgName(e.target.value)}
                minLength={2}
                required
              />
              <Button type="submit" className="w-full" disabled={busy}>
                Create organisation
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
      <button
        type="button"
        className="text-sm text-muted-foreground underline-offset-4 hover:underline"
        onClick={() => void signOut()}
      >
        Sign out
      </button>
    </main>
  );
}
