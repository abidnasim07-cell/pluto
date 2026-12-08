-- Pluto: production hardening for use as an internal tool.
-- Applied to the project through the Supabase MCP (not part of supabase/migrations/).

-- 1) Signed-out visitors need no table access at all (login uses the resolve_login function only).
revoke all on all tables in schema public from anon;
alter default privileges in schema public revoke all on tables from anon;
-- a leftover helper must not be callable from the API
revoke execute on function public.rls_auto_enable() from public, anon, authenticated;

-- 2) Indexes on foreign keys that had none
create index if not exists claim_events_actor_idx on public.claim_events (actor_id);
create index if not exists claim_items_category_idx on public.claim_items (category_id);
create index if not exists claims_reviewed_by_idx on public.claims (reviewed_by);
create index if not exists employee_payments_created_by_idx on public.employee_payments (created_by);
create index if not exists notifications_org_idx on public.notifications (org_id);
create index if not exists organizations_created_by_idx on public.organizations (created_by);

-- 3) Creating new organisations is switched off: this is an internal tool for one organisation.
create table if not exists public.app_settings (
  key text primary key,
  value text not null
);
alter table public.app_settings enable row level security;
revoke all on public.app_settings from anon, authenticated;
insert into public.app_settings (key, value) values ('allow_org_creation', 'false') on conflict do nothing;

create or replace function public.create_organization(p_name text, p_code text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); o uuid; code text := lower(btrim(coalesce(p_code, '')));
begin
  if uid is null then raise exception 'Not signed in'; end if;
  if coalesce((select value from public.app_settings where key = 'allow_org_creation'), 'false') <> 'true' then
    raise exception 'New organisations cannot be created here. Ask your administrator.';
  end if;
  if exists (select 1 from public.profiles where id = uid and org_id is not null) then
    raise exception 'You already belong to an organisation';
  end if;
  if char_length(btrim(coalesce(p_name, ''))) < 2 then raise exception 'Enter the organisation name'; end if;
  if code !~ '^[a-z0-9]{2,20}$' then
    raise exception 'Organisation code must be 2 to 20 letters or digits, for example dpsv';
  end if;
  if exists (select 1 from public.organizations where org_code = code) then
    raise exception 'That organisation code is already taken';
  end if;
  insert into public.organizations (name, org_code, join_code, created_by)
  values (btrim(p_name), code, public.new_join_code(), uid) returning id into o;
  update public.profiles set org_id = o where id = uid;
  delete from public.user_roles where user_id = uid;
  insert into public.user_roles (user_id, role) values (uid, 'super_admin');
  perform public.seed_default_categories(o);
  return o;
end $$;

-- 4) Leaving employees are deactivated, not deleted: their claims and payments stay on the books.
alter table public.profiles add column if not exists deactivated_at timestamptz;

-- payments_allow_advance: record_employee_payment no longer caps the amount at what is outstanding
-- (an overpayment is an advance). Applied to the database as migration "payments_allow_advance".
