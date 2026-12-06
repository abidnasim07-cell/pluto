import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/lib/auth";
import { db, homePathFor, normalizeJoinCode } from "@/lib/reimbursement";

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

type Mode = "signin" | "employee" | "organisation";

function LoginPage() {
  const navigate = useNavigate();
  const { session, loading, orgId, isApprover } = useAuth();
  const [mode, setMode] = useState<Mode>("signin");
  const [orgName, setOrgName] = useState("");
  const [joinCode, setJoinCode] = useState("");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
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
        const { error } = await db.auth.signInWithPassword({ email, password });
        if (error) throw error;
      } else {
        const { data, error } = await db.auth.signUp({
          email,
          password,
          options: {
            data: {
              full_name: fullName.trim() || email.split("@")[0],
              signup_intent: mode,
              org_name: mode === "organisation" ? orgName.trim() : "",
              join_code: mode === "employee" ? normalizeJoinCode(joinCode) : "",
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
      toast.error(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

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
          <CardTitle>
            {mode === "signin"
              ? "Sign in"
              : mode === "organisation"
                ? "Register your organisation"
                : "Join as an employee"}
          </CardTitle>
          <CardDescription>
            {mode === "signin"
              ? "Expense reimbursements"
              : mode === "organisation"
                ? "You become the admin and can invite employees with a company code."
                : "Use the company code your organisation gave you."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={onSubmit} className="space-y-4">
            {mode !== "signin" && (
              <div className="space-y-2">
                <Label htmlFor="name">Full name</Label>
                <Input
                  id="name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  required
                />
              </div>
            )}
            <div className="space-y-2">
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">Password</Label>
              <Input
                id="password"
                type="password"
                autoComplete={mode === "signin" ? "current-password" : "new-password"}
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>
            {mode === "organisation" && (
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
            )}
            {mode === "employee" && (
              <div className="space-y-2">
                <Label htmlFor="code">Company code</Label>
                <Input
                  id="code"
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value)}
                  className="uppercase tracking-widest"
                  required
                />
              </div>
            )}
            <Button type="submit" className="w-full" disabled={busy}>
              {busy ? "Please wait…" : mode === "signin" ? "Sign in" : "Create account"}
            </Button>
          </form>
          <div className="mt-4 space-y-1 text-center text-sm text-muted-foreground">
            {mode === "signin" ? (
              <>
                <button
                  type="button"
                  className="block w-full underline-offset-4 hover:underline"
                  onClick={() => setMode("employee")}
                >
                  I am an employee — join my organisation
                </button>
                <button
                  type="button"
                  className="block w-full underline-offset-4 hover:underline"
                  onClick={() => setMode("organisation")}
                >
                  Register a new organisation
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="block w-full underline-offset-4 hover:underline"
                  onClick={() => setMode(mode === "employee" ? "organisation" : "employee")}
                >
                  {mode === "employee"
                    ? "Register a new organisation instead"
                    : "Join an existing organisation instead"}
                </button>
                <button
                  type="button"
                  className="block w-full underline-offset-4 hover:underline"
                  onClick={() => setMode("signin")}
                >
                  Already have an account? Sign in
                </button>
              </>
            )}
          </div>
        </CardContent>
      </Card>
    </main>
  );
}
