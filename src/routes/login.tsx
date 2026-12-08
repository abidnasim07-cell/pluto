import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { ForgotPassword } from "@/components/forgot-password";
import { AuthShell, authButton, authInput } from "@/components/auth-shell";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/lib/auth";
import { db, errMsg, homePathFor, isLoginId, normalizeOrgCode } from "@/lib/reimbursement";

export const Route = createFileRoute("/login")({
  head: () => ({
    meta: [
      { title: "Sign in — Pluto" },
      {
        name: "description",
        content: "Sign in to Pluto to submit and approve expense reimbursements.",
      },
    ],
  }),
  component: LoginPage,
});

// Internal tool: organisations are created by the owner, not by visitors.
const ALLOW_REGISTRATION = import.meta.env["VITE_ALLOW_REGISTRATION"] === "true";

function LoginPage() {
  const navigate = useNavigate();
  const { session, loading, orgId, isApprover } = useAuth();
  const [mode, setMode] = useState<"signin" | "register" | "forgot">("signin");
  const [fullName, setFullName] = useState("");
  const [orgName, setOrgName] = useState("");
  const [orgCode, setOrgCode] = useState("");
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (session && !loading)
      void navigate({ to: homePathFor({ hasOrg: !!orgId, isApprover }), replace: true });
  }, [session, loading, orgId, isApprover, navigate]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      if (mode === "signin") {
        let email = login.trim();
        if (isLoginId(email)) {
          const { data: resolved } = await db.rpc("resolve_login", { p_login: email });
          // An unknown id still goes through sign-in so the error is the same as a wrong password.
          email = (resolved as string | null) ?? "unknown@pluto-login.app";
        }
        const { error } = await db.auth.signInWithPassword({ email, password });
        if (error) throw error;
      } else {
        const code = normalizeOrgCode(orgCode);
        if (!/^[a-z0-9]{2,20}$/.test(code))
          throw new Error("Organisation code needs 2 to 20 letters or digits");
        const { data, error } = await db.auth.signUp({
          email: login.trim(),
          password,
          options: {
            data: {
              full_name: fullName.trim() || login.split("@")[0],
              org_name: orgName.trim(),
              org_code: code,
            },
            emailRedirectTo: `${window.location.origin}/onboarding`,
          },
        });
        if (error) throw error;
        if (!data.session) {
          toast.success("Account created. Check your email to confirm it, then sign in.");
          setMode("signin");
        }
      }
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy(false);
    }
  }

  const register = mode === "register";

  if (mode === "forgot") {
    return (
      <AuthShell title="Reset password" subtitle="Admin accounts only.">
        <ForgotPassword onBack={() => setMode("signin")} />
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title={register ? "Register your organisation" : "Sign in"}
      subtitle={
        register
          ? "You become the admin and create the employee accounts."
          : "Employees: use the login ID your admin gave you, like abid@dpsv."
      }
      footer={
        !ALLOW_REGISTRATION && !register ? null : (
          <button
            type="button"
            className="font-semibold underline underline-offset-4"
            onClick={() => setMode(register ? "signin" : "register")}
          >
            {register ? "Already have an account? Sign in" : "Register a new organisation"}
          </button>
        )
      }
    >
      <form onSubmit={(e) => void onSubmit(e)} className="space-y-4">
        {register && (
          <>
            <div className="space-y-2">
              <Label htmlFor="name">Your full name</Label>
              <Input
                id="name"
                className={authInput}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
              />
            </div>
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
                value={orgCode}
                onChange={(e) => setOrgCode(e.target.value)}
                placeholder="dpsv"
                className={`${authInput} lowercase`}
                required
              />
              <p className="px-2 text-xs text-muted-foreground">
                Employee logins become name@{normalizeOrgCode(orgCode) || "code"}.
              </p>
            </div>
          </>
        )}
        <div className="space-y-2">
          <Label htmlFor="login">{register ? "Your email" : "Email or login ID"}</Label>
          <Input
            id="login"
            type={register ? "email" : "text"}
            autoComplete="username"
            autoCapitalize="none"
            className={authInput}
            value={login}
            onChange={(e) => setLogin(e.target.value)}
            required
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="password">Password</Label>
          <Input
            id="password"
            type="password"
            autoComplete={register ? "new-password" : "current-password"}
            minLength={register ? 8 : undefined}
            className={authInput}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </div>
        <Button type="submit" className={authButton} disabled={busy}>
          {busy ? "Please wait…" : register ? "Create organisation" : "Sign in"}
        </Button>
        {!register && (
          <button
            type="button"
            className="block w-full text-center text-sm underline underline-offset-4"
            onClick={() => setMode("forgot")}
          >
            Forgot password? (admins)
          </button>
        )}
      </form>
    </AuthShell>
  );
}
