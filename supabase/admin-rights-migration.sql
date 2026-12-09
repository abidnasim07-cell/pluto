-- Feature switches per organisation and rights per admin (Dec 2026).
--
-- * organizations.disabled_features: optional features the super admin turned off
--   (partial_approval, revisions, reversals, adjustments, vendor_payments). Empty = all on.
-- * admin_rights.denied: rights the super admin took away from one admin. No row = every right,
--   so existing admins keep doing everything they did before.
-- * require_right(right, feature) is called at the top of every admin action.
-- Applied with apply_migration "admin_rights". No DROP and no data UPDATE.

alter table public.organizations
  add column if not exists disabled_features text[] not null default '{}';
-- organizations uses column grants: without this every profile load failed with 403 and the app
-- sent signed-in people to onboarding (applied as "org_disabled_features_grant").
grant select (disabled_features) on public.organizations to authenticated;

create table if not exists public.admin_rights (
  user_id uuid primary key references auth.users(id) on delete cascade,
  org_id uuid not null references public.organizations(id) on delete cascade,
  denied text[] not null default '{}',
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);
alter table public.admin_rights enable row level security;

create policy "admin rights: read own or as super admin" on public.admin_rights
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or (org_id = public.current_org_id() and public.has_role((select auth.uid()), 'super_admin'))
  );

create or replace function public.all_rights()
returns text[] language sql immutable set search_path to '' as $$
  select array['approve', 'partial_approve', 'revise', 'reverse', 'payments', 'adjustments',
               'vendor_payments', 'users', 'setup', 'ledger_reports']
$$;

create or replace function public.all_features()
returns text[] language sql immutable set search_path to '' as $$
  select array['partial_approval', 'revisions', 'reversals', 'adjustments', 'vendor_payments']
$$;

-- Super admin: everything. Admin: everything not denied. Approver: approving claims only.
create or replace function public.has_right(_user_id uuid, _right text)
returns boolean language sql stable security definer set search_path to '' as $$
  select case
    when public.has_role(_user_id, 'super_admin') then true
    when exists (select 1 from public.user_roles where user_id = _user_id and role = 'admin') then
      not exists (select 1 from public.admin_rights where user_id = _user_id and _right = any(denied))
    when public.is_approver(_user_id) then _right in ('approve', 'partial_approve')
    else false
  end
$$;

create or replace function public.feature_on(_feature text)
returns boolean language sql stable security definer set search_path to '' as $$
  select not exists (
    select 1 from public.organizations
     where id = public.current_org_id() and _feature = any(disabled_features)
  )
$$;

create or replace function public.require_right(p_right text, p_feature text default null)
returns void language plpgsql stable security definer set search_path to '' as $$
begin
  if p_feature is not null and not public.feature_on(p_feature) then
    raise exception '% is turned off for this organisation',
      case p_feature
        when 'partial_approval' then 'Partial approval'
        when 'revisions' then 'Claim revision'
        when 'reversals' then 'Reversal'
        when 'adjustments' then 'Adjustments'
        when 'vendor_payments' then 'Vendor payments'
        else p_feature end;
  end if;
  if not public.has_right(auth.uid(), p_right) then
    raise exception 'You do not have the right to do this. Ask the super admin.';
  end if;
end $$;

create or replace function public.set_org_features(p_disabled text[])
returns void language plpgsql security definer set search_path to '' as $$
begin
  if not public.has_role(auth.uid(), 'super_admin') then raise exception 'Only the super admin can do this'; end if;
  if exists (select 1 from unnest(coalesce(p_disabled, '{}')) f where f <> all(public.all_features())) then
    raise exception 'Unknown feature';
  end if;
  update public.organizations
     set disabled_features = (select coalesce(array_agg(distinct f), '{}') from unnest(coalesce(p_disabled, '{}')) f)
   where id = public.current_org_id();
end $$;

create or replace function public.set_admin_rights(p_user uuid, p_denied text[])
returns void language plpgsql security definer set search_path to '' as $$
declare org uuid := public.current_org_id();
begin
  if not public.has_role(auth.uid(), 'super_admin') then raise exception 'Only the super admin can do this'; end if;
  if not exists (
    select 1 from public.profiles p join public.user_roles r on r.user_id = p.id
     where p.id = p_user and p.org_id = org and r.role = 'admin'
  ) then
    raise exception 'Admin not found';
  end if;
  if exists (select 1 from unnest(coalesce(p_denied, '{}')) x where x <> all(public.all_rights())) then
    raise exception 'Unknown right';
  end if;
  insert into public.admin_rights (user_id, org_id, denied, updated_by, updated_at)
  values (p_user, org,
          (select coalesce(array_agg(distinct x), '{}') from unnest(coalesce(p_denied, '{}')) x),
          auth.uid(), now())
  on conflict (user_id) do update
    set denied = excluded.denied, updated_by = excluded.updated_by, updated_at = excluded.updated_at;
end $$;

-- Signed-in users only (applied as "admin_rights_grants").
revoke execute on function public.has_right(uuid, text) from public, anon;
revoke execute on function public.feature_on(text) from public, anon;
revoke execute on function public.require_right(text, text) from public, anon;
revoke execute on function public.set_org_features(text[]) from public, anon;
revoke execute on function public.set_admin_rights(uuid, text[]) from public, anon;
grant execute on function public.has_right(uuid, text) to authenticated;
grant execute on function public.feature_on(text) to authenticated;
grant execute on function public.require_right(text, text) to authenticated;
grant execute on function public.set_org_features(text[]) to authenticated;
grant execute on function public.set_admin_rights(uuid, text[]) to authenticated;

-- Put the check at the top of each admin action. Each function's own guard line is swapped for a
-- require_right call; the rest of the body is unchanged. Fails loudly if a guard is not found.
do $$
declare
  fixes text[][] := array[
    ['public.mark_claim_paid(uuid,text)', 'payments', null],
    ['public.record_employee_payment(uuid,numeric,date,text,text)', 'payments', null],
    ['public.record_user_adjustment(uuid,uuid,numeric,date,text)', 'adjustments', 'adjustments'],
    ['public.record_vendor_payment(text,numeric,date,uuid,text,text)', 'vendor_payments', 'vendor_payments'],
    ['public.reverse_ledger_entry(text,uuid,text)', 'reverse', 'reversals'],
    ['public.revise_claim(uuid,jsonb,text)', 'revise', 'revisions'],
    ['public.rename_organization(text)', 'setup', null],
    ['public.change_org_code(text)', 'setup', null],
    ['public.update_org_policies(numeric,numeric)', 'setup', null],
    ['public.update_category_policy(uuid,numeric,numeric,boolean)', 'setup', null]
  ];
  i int;
  def text;
  patched text;
  call text;
begin
  for i in 1 .. array_length(fixes, 1) loop
    def := pg_get_functiondef(fixes[i][1]::regprocedure);
    call := format('perform public.require_right(%L%s);', fixes[i][2],
                   coalesce(', ' || quote_literal(fixes[i][3]), ''));
    patched := regexp_replace(def,
      'if not public\.has_role\(auth\.uid\(\), ''admin''\) then raise exception ''[^'']+''; end if;',
      call);
    if patched = def then raise exception 'Guard not found in %', fixes[i][1]; end if;
    execute patched;
  end loop;

  -- Approving: approve right; cutting a line also needs partial approval (feature and right).
  def := pg_get_functiondef('public.review_claim_lines(uuid,text,text,jsonb)'::regprocedure);
  patched := replace(def,
    'if not public.is_approver(auth.uid()) then raise exception ''Not allowed''; end if;',
    'perform public.require_right(''approve'');');
  patched := replace(patched,
    'if amt < item.amount and coalesce(btrim(cut->>''reason''), '''') = '''' then',
    'if amt < item.amount then perform public.require_right(''partial_approve'', ''partial_approval''); end if;
      if amt < item.amount and coalesce(btrim(cut->>''reason''), '''') = '''' then');
  if patched = def or position('partial_approve' in patched) = 0 then
    raise exception 'Guard not found in review_claim_lines';
  end if;
  execute patched;

  def := pg_get_functiondef('public.review_claims(uuid[],text,text)'::regprocedure);
  patched := replace(def,
    'if not public.is_approver(auth.uid()) then raise exception ''Not allowed''; end if;',
    'perform public.require_right(''approve'');');
  if patched = def then raise exception 'Guard not found in review_claims'; end if;
  execute patched;
end $$;

-- Categories are written straight to the table: the setup right is needed too.
alter policy "categories: admin insert" on public.expense_categories
  with check (public.has_right((select auth.uid()), 'setup') and org_id = public.current_org_id());
alter policy "categories: admin update" on public.expense_categories
  using (public.has_right((select auth.uid()), 'setup') and org_id = public.current_org_id())
  with check (public.has_right((select auth.uid()), 'setup') and org_id = public.current_org_id());
