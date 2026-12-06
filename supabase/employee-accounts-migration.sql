-- Employees no longer sign themselves up. An organisation admin creates their accounts and they
-- sign in with "<name>@<organisation code>" (for example abid@dpsv) and a password the admin sets.
-- Accounts are created by the `manage-employee` edge function (service role), which also stores the
-- login id on the profile.

alter table public.organizations add column org_code text;
update public.organizations
   set org_code = coalesce(nullif(substr(regexp_replace(lower(name), '[^a-z0-9]', '', 'g'), 1, 20), ''), 'org' || substr(id::text, 1, 6))
 where org_code is null;
alter table public.organizations alter column org_code set not null;
alter table public.organizations add constraint organizations_org_code_format check (org_code ~ '^[a-z0-9]{2,20}$');
create unique index organizations_org_code_key on public.organizations (org_code);
grant select (org_code) on public.organizations to authenticated;

alter table public.profiles add column username text;
alter table public.profiles add constraint profiles_username_format check (username is null or username ~ '^[a-z0-9._-]{2,30}$');
create unique index profiles_org_username_key on public.profiles (org_id, username) where username is not null;

-- joining by company code is gone
drop function if exists public.join_organization(text);
drop function if exists public.organization_join_code();
drop function if exists public.regenerate_join_code();

drop function if exists public.create_organization(text);
create function public.create_organization(p_name text, p_code text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); o uuid; code text := lower(btrim(coalesce(p_code, '')));
begin
  if uid is null then raise exception 'Not signed in'; end if;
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
  insert into public.user_roles (user_id, role) values (uid, 'admin') on conflict do nothing;
  perform public.seed_default_categories(o);
  return o;
end $$;
revoke all on function public.create_organization(text, text) from public, anon;
grant execute on function public.create_organization(text, text) to authenticated;

-- ───────────── editable organisation code (applied as migration `editable_org_code`) ─────────────
-- Login ids (name@orgcode) are resolved to the stored auth email at sign-in, so the organisation
-- code can change without touching any account.
create function public.resolve_login(p_login text)
returns text language sql stable security definer set search_path = ''
as $$
  select p.email
    from public.profiles p
    join public.organizations o on o.id = p.org_id
   where p.username = lower(btrim(split_part(p_login, '@', 1)))
     and o.org_code = lower(btrim(split_part(p_login, '@', 2)))
   limit 1
$$;
revoke all on function public.resolve_login(text) from public;
grant execute on function public.resolve_login(text) to anon, authenticated;

create function public.change_org_code(p_code text)
returns text language plpgsql security definer set search_path = ''
as $$
declare code text := lower(btrim(coalesce(p_code, '')));
begin
  if not public.has_role(auth.uid(), 'admin') then raise exception 'Not allowed'; end if;
  if code !~ '^[a-z0-9]{2,20}$' then
    raise exception 'Organisation code must be 2 to 20 letters or digits, for example dpsv';
  end if;
  if exists (select 1 from public.organizations where org_code = code and id <> public.current_org_id()) then
    raise exception 'That organisation code is already taken';
  end if;
  update public.organizations set org_code = code where id = public.current_org_id();
  return code;
end $$;
revoke all on function public.change_org_code(text) from public, anon;
grant execute on function public.change_org_code(text) to authenticated;
