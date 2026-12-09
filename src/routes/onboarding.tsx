import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { AuthShell, authButton, authInput } from "@/components/auth-shell";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/lib/auth";
import { db, errMsg, homePathFor, normalizeOrgCode } from "@/lib/reimbursement";

export const Route = createFileRoute("/onboarding")({
  ssr: false,
  head: () => ({ meta: [{ title: "Set up your organisation — Pluto" }] }),
  component: Onboarding,
});

interface SignupMeta {
  org_name?: string;
  org_code?: string;
}

// Only people who register an organisation land here. Employees never sign up: an admin creates
// their account, which already belongs to the organisation.
function Onboarding() {
  const navigate = useNavigate();
  const { session, loading, orgId, isApprover, refresh, signOut } = useAuth();
  const meta = (session?.user.user_metadata ?? {}) as SignupMeta;
  const [orgName, setOrgName] = useState("");
  const [code, setCode] = useState("");
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const autoRan = useRef(false);

  useEffect(() => {
    if (loading) return;
    if (!session) void navigate({ to: "/login", replace: true });
    else if (orgId) void navigate({ to: homePathFor({ hasOrg: true, isApprover }), replace: true });
  }, [loading, session, orgId, isApprover, navigate]);

  async function create(name: string, orgCode: string) {
    setBusy(true);
    try {
      const { data, error } = await db.rpc("create_organization", {
        p_name: name.trim(),
        p_code: normalizeOrgCode(orgCode),
        p_secret: secret.replace(/\D/g, ""),
      });
      if (error) throw error;
      if (!data) throw new Error("Wrong registration code");
      await refresh();
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy(false);
    }
  }

  // Finish what was entered on the register form (stored with the account because, with email
  // confirmation, there is no session yet at that point).
  useEffect(() => {
    if (loading || !session || orgId || autoRan.current) return;
    if (meta.org_name?.trim() && meta.org_code) {
      autoRan.current = true;
      setOrgName(meta.org_name);
      // Only fill the form: creating an organisation needs the registration code.
      setCode(meta.org_code);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, session, orgId]);

  function onCreate(e: FormEvent) {
    e.preventDefault();
    void create(orgName, code);
  }

  return (
    <AuthShell
      title="Set up your organisation"
      footer={
        <p>
          User? Your admin creates your account.{" "}
          <button
            type="button"
            className="font-semibold underline underline-offset-4"
            onClick={() => void signOut()}
          >
            Sign out
          </button>
        </p>
      }
    >
      <form onSubmit={onCreate} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="org">Organisation name</Label>
          <Input
            id="org"
            className={authInput}
            value={orgName}
            onChange={(e) => setOrgName(e.target.value)}
            minLength={2}
            required
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="code">Organisation code</Label>
          <Input
            id="code"
            className={authInput}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            required
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="secret">Registration code</Label>
          <Input
            id="secret"
            type="password"
            inputMode="numeric"
            autoComplete="off"
            placeholder="16 digits"
            className={authInput}
            value={secret}
            onChange={(e) => setSecret(e.target.value)}
            required
          />
          <p className="text-[12px] opacity-70">New organisations need the 16-digit code.</p>
        </div>
        <Button
          type="submit"
          className={authButton}
          disabled={busy || secret.replace(/\D/g, "").length !== 16}
        >
          {busy ? "Setting things up…" : "Create organisation"}
        </Button>
      </form>
    </AuthShell>
  );
}
