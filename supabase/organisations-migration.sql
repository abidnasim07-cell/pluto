-- Pluto: organisations (applied to the Pluto Supabase project via the Supabase MCP).
-- Kept outside supabase/migrations/ because Lovable manages that folder (see AGENTS.md).
-- Every employee, claim and category now belongs to one organisation. Admins create the
-- organisation; employees join it with a company code.

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 120),
  join_code text not null unique,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);
alter table public.organizations enable row level security;

alter table public.profiles add column org_id uuid references public.organizations(id);
create index profiles_org_idx on public.profiles(org_id);
alter table public.expense_categories add column org_id uuid references public.organizations(id) on delete cascade;
alter table public.claims add column org_id uuid references public.organizations(id);
create index claims_org_idx on public.claims(org_id, status);

-- ───────────── helpers ─────────────
create function public.new_join_code()
returns text language plpgsql set search_path = ''
as $$
declare c text;
begin
  loop
    c := upper(substr(md5(random()::text || clock_timestamp()::text), 1, 8));
    exit when not exists (select 1 from public.organizations where join_code = c);
  end loop;
  return c;
end $$;

create function public.current_org_id()
returns uuid language sql stable security definer set search_path = ''
as $$ select org_id from public.profiles where id = auth.uid() $$;

create function public.same_org(_user_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = _user_id and p.org_id is not null and p.org_id = public.current_org_id()
  )
$$;

create function public.seed_default_categories(_org uuid)
returns void language sql set search_path = ''
as $$
  insert into public.expense_categories (org_id, name)
  select _org, n from unnest(array['Travel','Accommodation','Meals','Fuel','Local Transport',
    'Communication','Office Supplies','Client Entertainment','Other']) as n
  on conflict do nothing
$$;

-- ───────────── move existing data into one organisation ─────────────
do $$
declare o uuid; admin_id uuid;
begin
  select user_id into admin_id from public.user_roles where role = 'admin' order by id limit 1;
  if admin_id is not null then
    insert into public.organizations (name, join_code, created_by)
    values ('My Organisation', public.new_join_code(), admin_id) returning id into o;
    update public.profiles set org_id = o;
    update public.expense_categories set org_id = o;
    update public.claims set org_id = o;
  end if;
end $$;

alter table public.expense_categories alter column org_id set not null;
alter table public.claims alter column org_id set not null;
alter table public.expense_categories alter column org_id set default public.current_org_id();
alter table public.claims alter column org_id set default public.current_org_id();
alter table public.expense_categories drop constraint expense_categories_name_key;
alter table public.expense_categories add constraint expense_categories_org_name_key unique (org_id, name);

-- people can edit only their own name and department, never which organisation they are in
revoke update on public.profiles from authenticated;
grant update (full_name, department) on public.profiles to authenticated;

-- join codes are never readable directly: admins get theirs through organization_join_code()
revoke all on public.organizations from anon, authenticated;
grant select (id, name, created_by, created_at) on public.organizations to authenticated;

-- ───────────── sign-up no longer makes the first user an admin ─────────────
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)));
  insert into public.user_roles (user_id, role) values (new.id, 'employee');
  return new;
end $$;

-- ───────────── organisation RPCs ─────────────
create function public.create_organization(p_name text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); o uuid;
begin
  if uid is null then raise exception 'Not signed in'; end if;
  if exists (select 1 from public.profiles where id = uid and org_id is not null) then
    raise exception 'You already belong to an organisation';
  end if;
  if char_length(btrim(coalesce(p_name, ''))) < 2 then raise exception 'Enter the organisation name'; end if;
  insert into public.organizations (name, join_code, created_by)
  values (btrim(p_name), public.new_join_code(), uid) returning id into o;
  update public.profiles set org_id = o where id = uid;
  insert into public.user_roles (user_id, role) values (uid, 'admin') on conflict do nothing;
  perform public.seed_default_categories(o);
  return o;
end $$;

create function public.join_organization(p_code text)
returns text language plpgsql security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); o public.organizations;
begin
  if uid is null then raise exception 'Not signed in'; end if;
  if exists (select 1 from public.profiles where id = uid and org_id is not null) then
    raise exception 'You already belong to an organisation';
  end if;
  select * into o from public.organizations where join_code = upper(btrim(coalesce(p_code, '')));
  if not found then raise exception 'That company code is not valid'; end if;
  update public.profiles set org_id = o.id where id = uid;
  return o.name;
end $$;

create function public.organization_join_code()
returns text language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.has_role(auth.uid(), 'admin') then raise exception 'Not allowed'; end if;
  return (select join_code from public.organizations where id = public.current_org_id());
end $$;

create function public.regenerate_join_code()
returns text language plpgsql security definer set search_path = ''
as $$
declare c text;
begin
  if not public.has_role(auth.uid(), 'admin') then raise exception 'Not allowed'; end if;
  c := public.new_join_code();
  update public.organizations set join_code = c where id = public.current_org_id();
  return c;
end $$;

create function public.rename_organization(p_name text)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.has_role(auth.uid(), 'admin') then raise exception 'Not allowed'; end if;
  if char_length(btrim(coalesce(p_name, ''))) < 2 then raise exception 'Enter the organisation name'; end if;
  update public.organizations set name = btrim(p_name) where id = public.current_org_id();
end $$;

-- ───────────── workflow functions now respect the organisation ─────────────
create or replace function public.can_view_claim(_claim_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.claims c
    where c.id = _claim_id
      and (c.user_id = auth.uid()
           or (public.is_approver(auth.uid()) and c.org_id = public.current_org_id()))
  )
$$;

create or replace function public.review_claim(p_claim_id uuid, p_decision text, p_comment text default null)
returns void language plpgsql security definer set search_path = ''
as $$
declare c public.claims; new_status public.claim_status;
begin
  if not public.is_approver(auth.uid()) then raise exception 'Not allowed'; end if;
  if p_decision not in ('approved', 'rejected') then raise exception 'Decision must be approved or rejected'; end if;
  select * into c from public.claims where id = p_claim_id for update;
  if not found or c.org_id is distinct from public.current_org_id() then raise exception 'Claim not found'; end if;
  if c.status <> 'submitted' then raise exception 'Claim is not awaiting review'; end if;
  if c.user_id = auth.uid() then raise exception 'You cannot review your own claim'; end if;
  if p_decision = 'rejected' and coalesce(btrim(p_comment), '') = '' then
    raise exception 'A comment is required when rejecting';
  end if;
  new_status := p_decision::public.claim_status;
  update public.claims set status = new_status, reviewed_by = auth.uid(),
         reviewed_at = now(), review_comment = nullif(btrim(p_comment), '')
   where id = p_claim_id;
  insert into public.claim_events (claim_id, actor_id, from_status, to_status, comment)
  values (p_claim_id, auth.uid(), 'submitted', new_status, nullif(btrim(p_comment), ''));
end $$;

create or replace function public.mark_claim_paid(p_claim_id uuid, p_reference text default null)
returns void language plpgsql security definer set search_path = ''
as $$
declare c public.claims;
begin
  if not public.has_role(auth.uid(), 'admin') then raise exception 'Not allowed'; end if;
  select * into c from public.claims where id = p_claim_id for update;
  if not found or c.org_id is distinct from public.current_org_id() then raise exception 'Claim not found'; end if;
  if c.status <> 'approved' then raise exception 'Only approved claims can be marked paid'; end if;
  update public.claims set status = 'paid', paid_at = now(),
         payment_reference = nullif(btrim(p_reference), '')
   where id = p_claim_id;
  insert into public.claim_events (claim_id, actor_id, from_status, to_status, comment)
  values (p_claim_id, auth.uid(), 'approved', 'paid', nullif(btrim(p_reference), ''));
end $$;

create or replace function public.set_user_role(p_user_id uuid, p_role public.app_role, p_enabled boolean)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.has_role(auth.uid(), 'admin') then raise exception 'Not allowed'; end if;
  if not public.same_org(p_user_id) then raise exception 'That person is not in your organisation'; end if;
  if p_role = 'employee' then raise exception 'The employee role cannot be changed'; end if;
  if p_enabled then
    insert into public.user_roles (user_id, role) values (p_user_id, p_role) on conflict do nothing;
  else
    if p_role = 'admin' and (
      select count(*) from public.user_roles ur where ur.role = 'admin' and public.same_org(ur.user_id)
    ) <= 1 then
      raise exception 'There must be at least one admin';
    end if;
    delete from public.user_roles where user_id = p_user_id and role = p_role;
  end if;
end $$;

-- ───────────── privileges ─────────────
revoke all on function public.new_join_code() from public, anon, authenticated;
revoke all on function public.seed_default_categories(uuid) from public, anon, authenticated;
revoke all on function public.current_org_id() from public, anon;
revoke all on function public.same_org(uuid) from public, anon;
revoke all on function public.create_organization(text) from public, anon;
revoke all on function public.join_organization(text) from public, anon;
revoke all on function public.organization_join_code() from public, anon;
revoke all on function public.regenerate_join_code() from public, anon;
revoke all on function public.rename_organization(text) from public, anon;
grant execute on function public.current_org_id() to authenticated;
grant execute on function public.same_org(uuid) to authenticated;
grant execute on function public.create_organization(text) to authenticated;
grant execute on function public.join_organization(text) to authenticated;
grant execute on function public.organization_join_code() to authenticated;
grant execute on function public.regenerate_join_code() to authenticated;
grant execute on function public.rename_organization(text) to authenticated;

-- ───────────── row level security, scoped to the organisation ─────────────
create policy "orgs: read own" on public.organizations for select to authenticated
  using (id = public.current_org_id());

drop policy "profiles: read own or as approver" on public.profiles;
create policy "profiles: read own or org as approver" on public.profiles for select to authenticated
  using (id = auth.uid() or (public.is_approver(auth.uid()) and public.same_org(id)));

drop policy "roles: read own or as admin" on public.user_roles;
create policy "roles: read own or org as admin" on public.user_roles for select to authenticated
  using (user_id = auth.uid() or (public.has_role(auth.uid(), 'admin') and public.same_org(user_id)));

drop policy "categories: read" on public.expense_categories;
drop policy "categories: admin insert" on public.expense_categories;
drop policy "categories: admin update" on public.expense_categories;
create policy "categories: read own org" on public.expense_categories for select to authenticated
  using (org_id = public.current_org_id());
create policy "categories: admin insert" on public.expense_categories for insert to authenticated
  with check (public.has_role(auth.uid(), 'admin') and org_id = public.current_org_id());
create policy "categories: admin update" on public.expense_categories for update to authenticated
  using (public.has_role(auth.uid(), 'admin') and org_id = public.current_org_id())
  with check (public.has_role(auth.uid(), 'admin') and org_id = public.current_org_id());

drop policy "claims: read own or as approver" on public.claims;
drop policy "claims: insert own draft" on public.claims;
drop policy "claims: update own draft" on public.claims;
create policy "claims: read own or org as approver" on public.claims for select to authenticated
  using (user_id = auth.uid() or (org_id = public.current_org_id() and public.is_approver(auth.uid())));
create policy "claims: insert own draft" on public.claims for insert to authenticated
  with check (user_id = auth.uid() and status = 'draft' and org_id = public.current_org_id());
create policy "claims: update own draft" on public.claims for update to authenticated
  using (user_id = auth.uid() and status = 'draft')
  with check (user_id = auth.uid() and status = 'draft' and org_id = public.current_org_id());

drop policy "receipts: owner or approver read" on storage.objects;
create policy "receipts: owner or org approver read" on storage.objects for select to authenticated
  using (
    bucket_id = 'receipts'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or (
        public.is_approver(auth.uid())
        and exists (
          select 1 from public.profiles p
          where p.id::text = (storage.foldername(name))[1] and p.org_id = public.current_org_id()
        )
      )
    )
  );
