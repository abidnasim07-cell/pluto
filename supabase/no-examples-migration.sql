-- Removes the hard-coded example ("dpsv") from user-visible database error messages.
create or replace function public.change_org_code(p_code text)
 returns text language plpgsql security definer set search_path to ''
as $function$
declare code text := lower(btrim(coalesce(p_code, '')));
begin
  if not public.has_role(auth.uid(), 'admin') then raise exception 'Not allowed'; end if;
  if code !~ '^[a-z0-9]{2,20}$' then
    raise exception 'Organisation code must be 2 to 20 letters or digits';
  end if;
  if exists (select 1 from public.organizations where org_code = code and id <> public.current_org_id()) then
    raise exception 'That organisation code is already taken';
  end if;
  update public.organizations set org_code = code where id = public.current_org_id();
  return code;
end $function$;

create or replace function public.create_organization(p_name text, p_code text)
 returns uuid language plpgsql security definer set search_path to ''
as $function$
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
    raise exception 'Organisation code must be 2 to 20 letters or digits';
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
end $function$;
