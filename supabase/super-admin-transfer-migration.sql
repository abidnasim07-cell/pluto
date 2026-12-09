-- Super admin hands over their authority to another admin of the same organisation.
-- Afterwards the old super admin is an ordinary admin with all rights; the org keeps exactly one
-- super admin. Every handover is logged.

create table if not exists public.super_admin_transfers (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  from_user uuid not null references auth.users(id),
  to_user uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);
alter table public.super_admin_transfers enable row level security;
create policy "super admin transfers: admins of the org read"
  on public.super_admin_transfers for select to authenticated
  using (org_id = public.current_org_id() and public.has_role(auth.uid(), 'admin'));
-- Written only by transfer_super_admin.

create or replace function public.transfer_super_admin(p_user uuid, p_confirm_name text)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  me uuid := auth.uid();
  org uuid := public.current_org_id();
  target public.profiles;
begin
  if me is null or org is null or not exists (
    select 1 from public.user_roles where user_id = me and role = 'super_admin'
  ) then
    raise exception 'Only the super admin can do this';
  end if;
  if p_user = me then raise exception 'You are already the super admin'; end if;

  select p.* into target from public.profiles p
    join public.user_roles r on r.user_id = p.id
   where p.id = p_user and p.org_id = org and r.role = 'admin'
     for update of r;
  if not found then raise exception 'Admin not found'; end if;
  if target.deactivated_at is not null then raise exception 'This admin is deactivated'; end if;
  if lower(btrim(coalesce(p_confirm_name, ''))) <>
     lower(btrim(coalesce(nullif(target.full_name, ''), target.email, ''))) then
    raise exception 'Type the admin''s name exactly to confirm';
  end if;

  -- Lock my role row too, so two handovers cannot run at once.
  perform 1 from public.user_roles where user_id = me for update;

  update public.user_roles set role = 'super_admin' where user_id = p_user;
  update public.user_roles set role = 'admin' where user_id = me;

  -- The old super admin keeps every right as an ordinary admin.
  insert into public.admin_rights (user_id, org_id, denied, updated_by, updated_at)
  values (me, org, '{}', me, now())
  on conflict (user_id) do update
    set denied = '{}', updated_by = excluded.updated_by, updated_at = excluded.updated_at;

  insert into public.super_admin_transfers (org_id, from_user, to_user) values (org, me, p_user);
end $function$;

revoke all on function public.transfer_super_admin(uuid, text) from public, anon;
grant execute on function public.transfer_super_admin(uuid, text) to authenticated;
