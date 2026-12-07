-- Pluto: separate admin accounts from employee accounts and add a super admin.
-- Applied to the project through the Supabase MCP (not part of supabase/migrations/).
-- Step 1 (own migration, an enum value cannot be used in the transaction that adds it):
--   alter type public.app_role add value if not exists 'super_admin';

-- 1) One role per account: employees are only employees, admin side accounts are never employees.
delete from public.user_roles ur
 where ur.role = 'employee'
   and exists (select 1 from public.user_roles x where x.user_id = ur.user_id and x.role <> 'employee');
-- the organisation owners become super admins
update public.user_roles set role = 'super_admin' where role = 'admin';
create unique index if not exists user_roles_one_role_per_user on public.user_roles (user_id);

-- 2) super_admin counts as admin and as approver everywhere
create or replace function public.has_role(_user_id uuid, _role public.app_role)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.user_roles
     where user_id = _user_id
       and (role = _role or (_role = 'admin' and role = 'super_admin'))
  )
$$;

create or replace function public.is_approver(_user_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.user_roles where user_id = _user_id and role in ('approver', 'admin', 'super_admin'))
$$;

-- 3) a person who creates an organisation becomes its super admin (and stops being an employee)
create or replace function public.create_organization(p_name text, p_code text)
returns uuid language plpgsql security definer set search_path = '' as $$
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
  delete from public.user_roles where user_id = uid;
  insert into public.user_roles (user_id, role) values (uid, 'super_admin');
  perform public.seed_default_categories(o);
  return o;
end $$;

-- 4) only employee accounts can file claims
drop policy if exists "claims: insert own draft" on public.claims;
create policy "claims: insert own draft" on public.claims for insert to authenticated
  with check (user_id = auth.uid() and status = 'draft' and org_id = public.current_org_id()
              and public.has_role(auth.uid(), 'employee'));

-- 5) roles are no longer toggled by hand: admins are created and removed by the super admin
drop function if exists public.set_user_role(uuid, public.app_role, boolean);

-- 6) review notifications also go to super admins
create or replace function public.notify_claim_change()
returns trigger language plpgsql security definer set search_path = '' as $$
declare who text; ref text;
begin
  if new.status is not distinct from old.status then return new; end if;
  ref := 'RC-' || lpad(new.claim_number::text, 4, '0');
  if new.status = 'submitted' then
    select coalesce(full_name, email, 'An employee') into who from public.profiles where id = new.user_id;
    insert into public.notifications (user_id, org_id, title, body, link)
    select distinct ur.user_id, new.org_id, 'Claim waiting for review',
           who || ' submitted ' || ref || ' (' || new.total_amount || ')', '/admin/claims/' || new.id
      from public.user_roles ur join public.profiles p on p.id = ur.user_id
     where ur.role in ('approver', 'admin', 'super_admin') and p.org_id = new.org_id and ur.user_id <> new.user_id;
  elsif new.status = 'approved' then
    insert into public.notifications (user_id, org_id, title, body, link)
    values (new.user_id, new.org_id,
            case when new.auto_approved then 'Claim auto approved' else 'Claim approved' end,
            ref || ' for ' || new.total_amount || ' was approved', '/app/claims/' || new.id);
  elsif new.status = 'rejected' then
    insert into public.notifications (user_id, org_id, title, body, link)
    values (new.user_id, new.org_id, 'Claim rejected',
            ref || ' was rejected' || coalesce(': ' || new.review_comment, ''), '/app/claims/' || new.id);
  end if;
  return new;
end $$;
