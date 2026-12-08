import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import { authButton, authInput } from "@/components/auth-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { db, errMsg, isLoginId } from "@/lib/reimbursement";

/**
 * Admin password reset by emailed code. Employees have no real email address, so their
 * admin resets the password for them (Employees page).
 */
export function ForgotPassword({ onBack }: { onBack: () => void }) {
  const [step, setStep] = useState<"email" | "code">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  async function sendCode(e: FormEvent) {
    e.preventDefault();
    const addr = email.trim().toLowerCase();
    if (isLoginId(addr) || addr.endsWith(".pluto-login.app")) {
      toast.error("Employees: ask your admin to reset your password.");
      return;
    }
    setBusy(true);
    try {
      const { error } = await db.auth.resetPasswordForEmail(addr);
      // Same answer whether or not the address exists, so this cannot be used to probe accounts.
      if (error && error.status !== 400) throw error;
      toast.success("If that admin email exists, a code is on its way.");
      setStep("code");
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy(false);
    }
  }

  async function reset(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const { error } = await db.auth.verifyOtp({
        email: email.trim().toLowerCase(),
        token: code.trim(),
        type: "recovery",
      });
      if (error) throw new Error("That code is wrong or has expired. Request a new one.");
      const { error: upErr } = await db.auth.updateUser({ password });
      if (upErr) {
        await db.auth.signOut();
        throw upErr;
      }
      toast.success("Password changed. You are signed in.");
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy(false);
    }
  }

  return step === "email" ? (
    <form onSubmit={(e) => void sendCode(e)} className="space-y-4">
      <p className="px-2 text-sm text-muted-foreground">
        Admins only. We email a one-time code to your admin email address.
      </p>
      <div className="space-y-2">
        <Label htmlFor="fp-email">Admin email</Label>
        <Input
          id="fp-email"
          type="email"
          autoComplete="email"
          autoCapitalize="none"
          className={authInput}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
      </div>
      <Button type="submit" className={authButton} disabled={busy}>
        {busy ? "Please wait…" : "Send code"}
      </Button>
      <BackLink onBack={onBack} />
    </form>
  ) : (
    <form onSubmit={(e) => void reset(e)} className="space-y-4">
      <p className="px-2 text-sm text-muted-foreground">
        Enter the code sent to {email.trim()} and choose a new password.
      </p>
      <div className="space-y-2">
        <Label htmlFor="fp-code">Code</Label>
        <Input
          id="fp-code"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]{6,10}"
          className={authInput}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
          required
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="fp-pass">New password</Label>
        <Input
          id="fp-pass"
          type="password"
          autoComplete="new-password"
          minLength={8}
          className={authInput}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
      </div>
      <Button type="submit" className={authButton} disabled={busy}>
        {busy ? "Please wait…" : "Change password"}
      </Button>
      <button
        type="button"
        className="block w-full text-center text-sm underline underline-offset-4"
        onClick={() => setStep("email")}
      >
        Send a new code
      </button>
      <BackLink onBack={onBack} />
    </form>
  );
}

function BackLink({ onBack }: { onBack: () => void }) {
  return (
    <button
      type="button"
      className="block w-full text-center text-sm font-semibold underline underline-offset-4"
      onClick={onBack}
    >
      Back to sign in
    </button>
  );
}
