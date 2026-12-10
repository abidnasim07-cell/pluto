// Deployed to Supabase as the `manage-employee` edge function (verify_jwt = true).
// Lets an organisation admin create employee accounts and reset their passwords. Employees sign in
// with "name@orgcode"; the real auth email is "name@orgcode.pluto-login.app" and is auto-confirmed.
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
  const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

  const caller = createClient(url, anon, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
  });
  const { data: u } = await caller.auth.getUser();
  if (!u.user) return reply({ error: "Not signed in" }, 401);

  const admin = createClient(url, service);
  const { data: me } = await admin.from("profiles").select("org_id").eq("id", u.user.id).maybeSingle();
  const { data: role } = await admin
    .from("user_roles").select("role").eq("user_id", u.user.id).in("role", ["admin", "super_admin"]).maybeSingle();
  if (!me?.org_id || !role) return reply({ error: "Only organisation admins can do this" }, 403);
  // The super admin can take the "Manage users" right away from an admin (Admins → setup).
  if (role.role === "admin") {
    const { data: rights } = await admin
      .from("admin_rights").select("denied").eq("user_id", u.user.id).maybeSingle();
    if ((rights?.denied ?? []).includes("users"))
      return reply({ error: "You don't have the right to manage users. Ask the super admin." }, 403);
  }

  let body: Record<string, string>;
  try { body = await req.json(); } catch { return reply({ error: "Bad request" }, 400); }
  const password = String(body.password ?? "");
  const needsPassword = body.action === "create" || body.action === "reset_password";
  if (needsPassword && password.length < 8)
    return reply({ error: "Password must be at least 8 characters" }, 400);

  if (body.action === "create") {
    const username = String(body.username ?? "").trim().toLowerCase();
    const fullName = String(body.full_name ?? "").trim();
    if (!/^[a-z0-9._-]{2,30}$/.test(username))
      return reply({ error: "Login name: 2 to 30 letters, digits, dot, dash or underscore" }, 400);
    if (fullName.length < 2) return reply({ error: "Enter the user's full name" }, 400);

    const { data: org } = await admin.from("organizations").select("org_code").eq("id", me.org_id).single();
    const { data: taken } = await admin
      .from("profiles").select("id").eq("org_id", me.org_id).eq("username", username).maybeSingle();
    if (taken) return reply({ error: `${username}@${org!.org_code} already exists` }, 409);

    const email = `${username}@${org!.org_code}.pluto-login.app`;
    const { data: created, error } = await admin.auth.admin.createUser({
      email, password, email_confirm: true, user_metadata: { full_name: fullName },
    });
    if (error || !created.user) {
      // A leftover login from another organisation (e.g. one that used this code before) still owns
      // this address. change_org_code now moves logins along with the code, so this should be rare.
      const msg = error?.message ?? "";
      if (/already (been )?registered|already exists/i.test(msg))
        return reply({ error: `${username}@${org!.org_code} is already used by another account. Pick a different login name.` }, 409);
      return reply({ error: msg || "Could not create the account" }, 400);
    }

    const { error: pErr } = await admin
      .from("profiles").update({ org_id: me.org_id, username, full_name: fullName }).eq("id", created.user.id);
    if (pErr) {
      await admin.auth.admin.deleteUser(created.user.id);
      return reply({ error: pErr.message }, 400);
    }
    return reply({ ok: true, login_id: `${username}@${org!.org_code}`, user_id: created.user.id });
  }

  if (body.action === "reset_password") {
    const { data: target } = await admin
      .from("profiles").select("org_id").eq("id", String(body.user_id ?? "")).maybeSingle();
    const { data: trole } = await admin
      .from("user_roles").select("role").eq("user_id", String(body.user_id ?? "")).maybeSingle();
    // only employee accounts: an admin must never be able to reset another admin's password
    if (!target || target.org_id !== me.org_id || trole?.role !== "employee")
      return reply({ error: "User not found" }, 404);
    const { error } = await admin.auth.admin.updateUserById(String(body.user_id), { password });
    if (error) return reply({ error: error.message }, 400);
    return reply({ ok: true });
  }

  if (body.action === "deactivate" || body.action === "reactivate") {
    const id = String(body.user_id ?? "");
    const { data: target } = await admin.from("profiles").select("org_id").eq("id", id).maybeSingle();
    const { data: trole } = await admin.from("user_roles").select("role").eq("user_id", id).maybeSingle();
    if (!target || target.org_id !== me.org_id || trole?.role !== "employee")
      return reply({ error: "User not found" }, 404);
    const off = body.action === "deactivate";
    const { error } = await admin.auth.admin.updateUserById(id, { ban_duration: off ? "876000h" : "none" });
    if (error) return reply({ error: error.message }, 400);
    await admin.from("profiles").update({ deactivated_at: off ? new Date().toISOString() : null }).eq("id", id);
    return reply({ ok: true });
  }

  return reply({ error: "Unknown action" }, 400);
});
