import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { AuthShell, authButton, authInput } from "@/components/auth-shell";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/lib/auth";
import {
  db,
  errMsg,
  homePathFor,
  isLoginId,
  loginKind,
  normalizeOrgCode,
} from "@/lib/reimbursement";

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

/** Turns Supabase sign-in errors into something a person can act on. */
function signInMessage(err: unknown): string {
  const m = errMsg(err).toLowerCase();
  if (m.includes("banned") || m.includes("deactivated"))
    return "This account is deactivated. Ask your admin.";
  if (m.includes("invalid login") || m.includes("invalid credentials"))
    return "Wrong password. Check your login ID and password and try again.";
  if (m.includes("rate limit") || m.includes("too many"))
    return "Too many attempts. Wait a minute and try again.";
  return errMsg(err);
}

function LoginPage() {
  const navigate = useNavigate();
  const { session, loading, orgId, isApprover } = useAuth();
  const [mode, setMode] = useState<"signin" | "register">("signin");
  const [fullName, setFullName] = useState("");
  const [orgName, setOrgName] = useState("");
  const [orgCode, setOrgCode] = useState("");
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  // Signing in takes two steps: who you are, then the password.
  const [step, setStep] = useState<"login" | "password">("login");
  const [busy, setBusy] = useState(false);
  const [signInError, setSignInError] = useState("");

  useEffect(() => {
    if (session && !loading)
      void navigate({ to: homePathFor({ hasOrg: !!orgId, isApprover }), replace: true });
  }, [session, loading, orgId, isApprover, navigate]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSignInError("");
    if (mode === "signin") {
      if (!loginKind(login)) {
        setSignInError("Enter your full login ID or email.");
        return;
      }
      if (step === "login") {
        setStep("password");
        return;
      }
    }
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
        if (error) {
          setSignInError(signInMessage(error));
          return;
        }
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
          backToLogin();
          setMode("signin");
        }
      }
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy(false);
    }
  }

  function backToLogin() {
    setStep("login");
    setPassword("");
    setSignInError("");
  }

  const register = mode === "register";
  const askPassword = register || step === "password";
  const kind = loginKind(login);

  return (
    <AuthShell
      title={register ? "Register your organisation" : "Sign in"}
      topRight={
        <button
          type="button"
          className="rounded-full bg-neutral-950 px-4 py-2 text-[13px] font-semibold text-white shadow-sm"
          onClick={() => {
            backToLogin();
            setMode(register ? "signin" : "register");
          }}
        >
          {register ? "Sign in" : "Create new organisation"}
        </button>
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
                className={`${authInput} lowercase`}
                required
              />
            </div>
          </>
        )}
        {!register && step === "password" ? (
          <div className="flex items-center gap-3 rounded-2xl bg-neutral-100 px-5 py-3">
            <div className="min-w-0 flex-1">
              <p className="text-[12px] text-muted-foreground">
                {kind === "admin" ? "Admin sign in" : "User sign in"}
              </p>
              <p className="truncate text-[15px] font-semibold">{login.trim()}</p>
            </div>
            <button
              type="button"
              className="py-2 text-[13px] font-semibold underline underline-offset-4"
              onClick={backToLogin}
              disabled={busy}
            >
              Change
            </button>
            {/* Lets password managers match the password to this account. */}
            <input
              type="text"
              name="username"
              autoComplete="username"
              value={login.trim()}
              readOnly
              hidden
            />
          </div>
        ) : (
          <div className="space-y-2">
            <Label htmlFor="login">{register ? "Your email" : "Email or login ID"}</Label>
            <Input
              id="login"
              type={register ? "email" : "text"}
              autoComplete="username"
              autoCapitalize="none"
              className={authInput}
              value={login}
              onChange={(e) => {
                setLogin(e.target.value);
                setSignInError("");
              }}
              required
            />
          </div>
        )}
        {askPassword && (
          <div className="space-y-2">
            <Label htmlFor="password">Password</Label>
            <Input
              id="password"
              type="password"
              autoFocus={!register}
              autoComplete={register ? "new-password" : "current-password"}
              minLength={register ? 8 : undefined}
              className={authInput}
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                setSignInError("");
              }}
              required
            />
          </div>
        )}
        <Button type="submit" className={authButton} disabled={busy}>
          {busy
            ? "Please wait…"
            : register
              ? "Create organisation"
              : askPassword
                ? "Sign in"
                : "Continue"}
        </Button>
        {signInError && !register && (
          <p
            role="alert"
            className="rounded-2xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700"
          >
            {signInError}
          </p>
        )}
      </form>
    </AuthShell>
  );
}
