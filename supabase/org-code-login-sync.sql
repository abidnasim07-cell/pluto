-- Keep "name@orgcode" logins working when an organisation changes its code.
-- Users created with Login IDs have an auth email "name@<code>.pluto-login.app". Before this fix,
-- change_org_code only updated organizations.org_code, so the old code's emails stayed behind and
-- blocked anyone else from using that code (e.g. a new org taking the freed code could not add
-- "abid" because abid@dpsv.pluto-login.app still belonged to the renamed org's user).

create or replace function public.sync_login_emails(p_org uuid, p_old text, p_new text)
returns integer
language plpgsql
security definer
set search_path to ''
as $$
declare
  old_suffix text := '@' || p_old || '.pluto-login.app';
  new_suffix text := '@' || p_new || '.pluto-login.app';
  n integer;
begin
  if p_old is null or p_new is null or p_old = p_new then return 0; end if;

  if exists (
    select 1
      from public.profiles p
      join auth.users u on u.id = p.id
      join auth.users clash on clash.email = split_part(u.email, '@', 1) || new_suffix and clash.id <> u.id
     where p.org_id = p_org and u.email like '%' || old_suffix
  ) then
    raise exception 'Another account already uses a login under @%', p_new;
  end if;

  update auth.users u
     set email = split_part(u.email, '@', 1) || new_suffix, updated_at = now()
    from public.profiles p
   where p.id = u.id and p.org_id = p_org and u.email like '%' || old_suffix;
  get diagnostics n = row_count;

  update auth.identities i
     set identity_data = jsonb_set(i.identity_data, '{email}', to_jsonb(u.email)), updated_at = now()
    from auth.users u join public.profiles p on p.id = u.id
   where i.user_id = u.id and i.provider = 'email' and p.org_id = p_org
     and i.identity_data->>'email' like '%' || old_suffix;

  update public.profiles p
     set email = u.email
    from auth.users u
   where u.id = p.id and p.org_id = p_org and p.email like '%' || old_suffix;

  return n;
end $$;

revoke all on function public.sync_login_emails(uuid, text, text) from public, anon, authenticated;

create or replace function public.change_org_code(p_code text)
returns text
language plpgsql
security definer
set search_path to ''
as $$
declare
  code text := lower(btrim(coalesce(p_code, '')));
  old_code text;
begin
  perform public.require_right('setup');
  if code !~ '^[a-z0-9]{2,20}$' then
    raise exception 'Organisation code must be 2 to 20 letters or digits';
  end if;
  if exists (select 1 from public.organizations where org_code = code and id <> public.current_org_id()) then
    raise exception 'That organisation code is already taken';
  end if;
  select org_code into old_code from public.organizations where id = public.current_org_id();
  update public.organizations set org_code = code where id = public.current_org_id();
  perform public.sync_login_emails(public.current_org_id(), old_code, code);
  return code;
end $$;

-- One-time repair (Dec 10 2026): "Dpsv & Associates LLP" moved from dpsv to dpsvv before this fix.
-- select public.sync_login_emails('fab14425-1549-4b54-ae92-82ce2c5b012f', 'dpsv', 'dpsvv');
