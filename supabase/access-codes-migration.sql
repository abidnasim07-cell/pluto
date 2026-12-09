-- Two secret 16-digit access codes (Dec 2026).
--
-- * Vault secret "pluto_registration_code": needed to create a new organisation.
-- * Vault secret "pluto_developer_code": needed to change Organisation -> Developer switches.
-- The codes were generated inside the database with gen_random_bytes and stored in Supabase Vault
-- (encrypted). Nobody signed in to the app can read them; only the project owner, in the Supabase
-- dashboard (Project Settings -> Vault, or SQL: select name, decrypted_secret from
-- vault.decrypted_secrets where name like 'pluto_%'). To change one, edit the secret in Vault.
-- 5 wrong tries in 15 minutes blocks that code for the user for 15 minutes.
-- New organisations start with Partial approval, Claim revisions and Reversals turned off.
-- Applied as access_codes_check, access_codes_developer, access_codes_registration.

create table if not exists public.secret_attempts (
  id bigint generated always as identity primary key,
  user_id uuid not null,
  name text not null,
  at timestamptz not null default now()
);
create index if not exists secret_attempts_user_name_at on public.secret_attempts (user_id, name, at);
alter table public.secret_attempts enable row level security;
revoke all on public.secret_attempts from anon, authenticated;

-- 'ok', 'wrong' or 'locked'. Records a wrong try and never raises, so the record is kept.
create or replace function public.check_secret(p_name text, p_code text)
returns text language plpgsql volatile security definer set search_path to '' as $$
declare
  uid uuid := auth.uid();
  real text;
  digits text := regexp_replace(coalesce(p_code, ''), '\D', '', 'g');
begin
  if uid is null then return 'wrong'; end if;
  if (select count(*) from public.secret_attempts
       where user_id = uid and name = p_name and at > now() - interval '15 minutes') >= 5 then
    return 'locked';
  end if;
  select decrypted_secret into real from vault.decrypted_secrets
   where name = 'pluto_' || p_name || '_code';
  if real is not null and length(digits) = 16 and digits = real then
    return 'ok';
  end if;
  insert into public.secret_attempts (user_id, name) values (uid, p_name);
  return 'wrong';
end $$;
revoke execute on function public.check_secret(text, text) from public, anon, authenticated;

-- Generate the codes (run once, never shows them):
-- do $$ declare n text; code text; b bytea; begin
--   foreach n in array array['registration','developer'] loop
--     code := '';
--     while length(code) < 16 loop
--       b := extensions.gen_random_bytes(1);
--       if get_byte(b, 0) < 250 then code := code || (get_byte(b, 0) % 10)::text; end if;
--     end loop;
--     perform vault.create_secret(code, 'pluto_' || n || '_code', '...');
--   end loop; end $$;

-- Developer switches: 'ok' when saved, 'wrong' when the code is wrong.
create or replace function public.set_org_features(p_disabled text[], p_secret text)
returns text language plpgsql security definer set search_path to '' as $$
declare chk text;
begin
  if not public.has_role(auth.uid(), 'super_admin') then raise exception 'Only the super admin can do this'; end if;
  if exists (select 1 from unnest(coalesce(p_disabled, '{}')) f where f <> all(public.all_features())) then
    raise exception 'Unknown feature';
  end if;
  chk := public.check_secret('developer', p_secret);
  if chk = 'locked' then raise exception 'Too many wrong codes. Try again in 15 minutes.'; end if;
  if chk <> 'ok' then return 'wrong'; end if;
  perform public.apply_org_features(p_disabled);
  return 'ok';
end $$;

create or replace function public.apply_org_features(p_disabled text[])
returns void language sql security definer set search_path to '' as $$
  update public.organizations
     set disabled_features = (select coalesce(array_agg(distinct f), '{}') from unnest(coalesce(p_disabled, '{}')) f)
   where id = public.current_org_id()
$$;
revoke execute on function public.apply_org_features(text[]) from public, anon, authenticated;
revoke execute on function public.set_org_features(text[], text) from public, anon;
grant execute on function public.set_org_features(text[], text) to authenticated;

-- create_organization(p_name, p_code, p_secret): the old two-argument function with the
-- allow_org_creation check replaced by check_secret('registration', p_secret); returns null when
-- the code is wrong. Built from the old definition with a DO block (see the migration history).

-- The old forms without a code are refused.
create or replace function public.create_organization(p_name text, p_code text)
returns uuid language plpgsql security definer set search_path to '' as $$
begin
  raise exception 'Enter the registration code';
end $$;

create or replace function public.set_org_features(p_disabled text[])
returns void language plpgsql security definer set search_path to '' as $$
begin
  raise exception 'Enter the developer code';
end $$;

revoke execute on function public.create_organization(text, text, text) from public, anon;
grant execute on function public.create_organization(text, text, text) to authenticated;

alter table public.organizations
  alter column disabled_features set default '{partial_approval,revisions,reversals}';
