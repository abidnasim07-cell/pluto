// Deployed to Supabase as the `manage-admin` edge function (verify_jwt = true).
// Only the organisation's super admin can create admins, reset their passwords and remove them.
// Admin accounts sign in with their own email and are never employees.
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function reply(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);

  const url = Deno.env.get("SUPABASE_URL")!;
  const caller = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
  });
  const { data: u } = await caller.auth.getUser();
  if (!u.user) return reply({ error: "Not signed in" }, 401);

  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: me } = await admin.from("profiles").select("org_id").eq("id", u.user.id).maybeSingle();
  const { data: mine } = await admin
    .from("user_roles").select("role").eq("user_id", u.user.id).eq("role", "super_admin").maybeSingle();
  if (!me?.org_id || !mine) return reply({ error: "Only the super admin can do this" }, 403);

  let body: Record<string, string>;
  try {
    body = await req.json();
  } catch {
    return reply({ error: "Bad request" }, 400);
  }

  // The person being changed must be an admin of this same organisation.
  async function targetAdmin(id: string) {
    const { data: t } = await admin.from("profiles").select("org_id, email").eq("id", id).maybeSingle();
    const { data: r } = await admin.from("user_roles").select("role").eq("user_id", id).maybeSingle();
    if (!t || t.org_id !== me!.org_id || r?.role !== "admin") return null;
    return t;
  }

  if (body.action === "create") {
    const email = String(body.email ?? "").trim().toLowerCase();
    const fullName = String(body.full_name ?? "").trim();
    const password = String(body.password ?? "");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reply({ error: "Enter a valid email" }, 400);
    if (fullName.length < 2) return reply({ error: "Enter the admin's full name" }, 400);
    if (password.length < 8) return reply({ error: "Password must be at least 8 characters" }, 400);

    const { data: created, error } = await admin.auth.admin.createUser({
      email, password, email_confirm: true, user_metadata: { full_name: fullName },
    });
    if (error || !created.user) return reply({ error: error?.message ?? "Could not create the account" }, 400);

    // new accounts start as employees: switch this one to an admin account
    const { error: pErr } = await admin
      .from("profiles").update({ org_id: me.org_id, full_name: fullName }).eq("id", created.user.id);
    const { error: rErr } = await admin
      .from("user_roles").update({ role: "admin" }).eq("user_id", created.user.id);
    if (pErr || rErr) {
      await admin.auth.admin.deleteUser(created.user.id);
      return reply({ error: (pErr ?? rErr)!.message }, 400);
    }
    return reply({ ok: true, user_id: created.user.id });
  }

  if (body.action === "reset_password") {
    const password = String(body.password ?? "");
    if (password.length < 8) return reply({ error: "Password must be at least 8 characters" }, 400);
    if (!(await targetAdmin(String(body.user_id ?? "")))) return reply({ error: "Admin not found" }, 404);
    const { error } = await admin.auth.admin.updateUserById(String(body.user_id), { password });
    if (error) return reply({ error: error.message }, 400);
    return reply({ ok: true });
  }

  if (body.action === "delete") {
    const id = String(body.user_id ?? "");
    if (id === u.user.id) return reply({ error: "You cannot remove yourself" }, 400);
    if (!(await targetAdmin(id))) return reply({ error: "Admin not found" }, 404);
    // Their name stays on past approvals and payments, so the account is switched off, not erased:
    // no role, signing in blocked, and the email freed for reuse.
    await admin.from("user_roles").delete().eq("user_id", id);
    const { error } = await admin.auth.admin.updateUserById(id, {
      ban_duration: "876000h",
      email: `removed-${id}@removed.pluto-login.app`,
    });
    if (error) return reply({ error: error.message }, 400);
    return reply({ ok: true });
  }

  return reply({ error: "Unknown action" }, 400);
});
