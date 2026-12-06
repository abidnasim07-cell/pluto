import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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

function LoginPage() {
  const navigate = useNavigate();
  const { session, loading, orgId, isApprover } = useAuth();
  const [mode, setMode] = useState<"signin" | "register">("signin");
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

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6 bg-bc-page px-4">
      <div className="flex items-center gap-2.5 text-2xl font-semibold tracking-tight">
        <span className="grid size-9 place-items-center rounded-sm bg-bc-header text-lg font-bold text-bc-accent">
          P
        </span>
        Pluto
      </div>
      <Card className="w-full max-w-sm rounded-sm border-t-4 border-t-bc-accent shadow-sm">
        <CardHeader>
          <CardTitle>{register ? "Register your organisation" : "Sign in"}</CardTitle>
          <CardDescription>
            {register
              ? "You become the admin and create the employee accounts."
              : "Employees: use the login ID your admin gave you, like abid@dpsv."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={(e) => void onSubmit(e)} className="space-y-4">
            {register && (
              <>
                <div className="space-y-2">
                  <Label htmlFor="name">Your full name</Label>
                  <Input
                    id="name"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="org">Organisation name</Label>
                  <Input
                    id="org"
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
                    className="lowercase"
                    required
                  />
                  <p className="text-xs text-muted-foreground">
                    Employee logins become name@{normalizeOrgCode(orgCode) || "code"}. It cannot be
                    changed later.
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
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>
            <Button type="submit" className="w-full" disabled={busy}>
              {busy ? "Please wait…" : register ? "Create organisation" : "Sign in"}
            </Button>
          </form>
          <button
            type="button"
            className="mt-4 w-full text-center text-sm text-muted-foreground underline-offset-4 hover:underline"
            onClick={() => setMode(register ? "signin" : "register")}
          >
            {register ? "Already have an account? Sign in" : "Register a new organisation"}
          </button>
        </CardContent>
      </Card>
    </main>
  );
}
