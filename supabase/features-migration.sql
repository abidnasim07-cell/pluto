-- Pluto: per-category policies, bulk review, notifications.
-- Applied to the project through the Supabase MCP (not part of supabase/migrations/).

-- 1) Per-category policy rules --------------------------------------------------
alter table public.expense_categories
  add column if not exists receipt_threshold numeric check (receipt_threshold is null or receipt_threshold >= 0),
  add column if not exists max_amount numeric check (max_amount is null or max_amount > 0),
  add column if not exists manual_approval boolean not null default false;

comment on column public.expense_categories.receipt_threshold is 'Overrides the organisation receipt threshold for this category (null = use organisation value)';
comment on column public.expense_categories.max_amount is 'Hard cap for one expense line in this category (null = no cap)';
comment on column public.expense_categories.manual_approval is 'Claims containing this category are never auto approved';

create or replace function public.submit_claim(p_claim_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.claims; o public.organizations; tot numeric; auto boolean := false; bad record;
begin
  select * into c from public.claims where id = p_claim_id for update;
  if not found or c.user_id <> auth.uid() then raise exception 'Claim not found'; end if;
  if c.status <> 'draft' then raise exception 'Only draft claims can be submitted'; end if;
  select * into o from public.organizations where id = c.org_id;
  if not exists (select 1 from public.claim_items where claim_id = p_claim_id) then
    raise exception 'Add at least one expense before submitting';
  end if;

  -- category cap
  select ci.amount, ec.name, ec.max_amount into bad
    from public.claim_items ci join public.expense_categories ec on ec.id = ci.category_id
   where ci.claim_id = p_claim_id and ec.max_amount is not null and ci.amount > ec.max_amount
   limit 1;
  if found then
    raise exception 'A % expense cannot be more than %', bad.name, bad.max_amount;
  end if;

  -- receipt rule: category value wins over the organisation value
  select ci.amount, ec.name,
         coalesce(ec.receipt_threshold, o.receipt_threshold) as thr into bad
    from public.claim_items ci left join public.expense_categories ec on ec.id = ci.category_id
   where ci.claim_id = p_claim_id and ci.receipt_path is null
     and ci.amount >= coalesce(ec.receipt_threshold, o.receipt_threshold)
   limit 1;
  if found then
    raise exception 'A receipt is required for every % expense of % or more', coalesce(bad.name, 'this'), bad.thr;
  end if;

  select total_amount into tot from public.claims where id = p_claim_id;
  auto := o.auto_approve_limit > 0 and tot <= o.auto_approve_limit
          and not exists (
            select 1 from public.claim_items ci join public.expense_categories ec on ec.id = ci.category_id
             where ci.claim_id = p_claim_id and ec.manual_approval);

  if auto then
    update public.claims set status = 'approved', submitted_at = now(), reviewed_by = null, reviewed_at = now(),
           review_comment = 'Auto-approved: within the organisation limit', auto_approved = true
     where id = p_claim_id;
    insert into public.claim_events (claim_id, actor_id, from_status, to_status) values (p_claim_id, auth.uid(), 'draft', 'submitted');
    insert into public.claim_events (claim_id, actor_id, from_status, to_status, comment)
    values (p_claim_id, null, 'submitted', 'approved', 'Auto-approved');
  else
    update public.claims set status = 'submitted', submitted_at = now(),
           reviewed_by = null, reviewed_at = null, review_comment = null, auto_approved = false
     where id = p_claim_id;
    insert into public.claim_events (claim_id, actor_id, from_status, to_status) values (p_claim_id, auth.uid(), 'draft', 'submitted');
  end if;
end $$;

create or replace function public.update_category_policy(
  p_category uuid, p_receipt_threshold numeric, p_max_amount numeric, p_manual_approval boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.has_role(auth.uid(), 'admin') then raise exception 'Only admins can change policies'; end if;
  update public.expense_categories
     set receipt_threshold = p_receipt_threshold, max_amount = p_max_amount, manual_approval = coalesce(p_manual_approval, false)
   where id = p_category and org_id = public.current_org_id();
  if not found then raise exception 'Category not found'; end if;
end $$;

-- 2) Bulk review -----------------------------------------------------------------
-- Reviews many claims; claims that cannot be reviewed (own claim, already decided) are skipped.
create or replace function public.review_claims(p_claim_ids uuid[], p_decision text, p_comment text default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare id uuid; n integer := 0;
begin
  if not public.is_approver(auth.uid()) then raise exception 'Not allowed'; end if;
  if p_decision not in ('approved', 'rejected') then raise exception 'Decision must be approved or rejected'; end if;
  if p_decision = 'rejected' and coalesce(btrim(p_comment), '') = '' then
    raise exception 'A comment is required when rejecting';
  end if;
  foreach id in array p_claim_ids loop
    begin
      perform public.review_claim(id, p_decision, p_comment);
      n := n + 1;
    exception when others then
      null; -- skip claims that cannot be reviewed
    end;
  end loop;
  return n;
end $$;

-- 3) Notifications ---------------------------------------------------------------
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  org_id uuid references public.organizations(id) on delete cascade,
  title text not null,
  body text,
  link text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists notifications_user_idx on public.notifications (user_id, created_at desc);
alter table public.notifications enable row level security;

drop policy if exists "notifications: read own" on public.notifications;
create policy "notifications: read own" on public.notifications for select to authenticated using (user_id = auth.uid());
drop policy if exists "notifications: update own" on public.notifications;
create policy "notifications: update own" on public.notifications for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

revoke all on public.notifications from anon, authenticated;
grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;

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
     where ur.role in ('approver', 'admin') and p.org_id = new.org_id and ur.user_id <> new.user_id;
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

drop trigger if exists claims_notify on public.claims;
create trigger claims_notify after update of status on public.claims
  for each row execute function public.notify_claim_change();

create or replace function public.notify_payment()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.notifications (user_id, org_id, title, body, link)
  values (new.employee_id, new.org_id, 'Payment received',
          new.amount || ' was paid to you' || coalesce(' (ref ' || nullif(new.reference, '') || ')', ''), '/app/payments');
  return new;
end $$;

drop trigger if exists employee_payments_notify on public.employee_payments;
create trigger employee_payments_notify after insert on public.employee_payments
  for each row execute function public.notify_payment();

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.notifications;
    exception when duplicate_object then null;
    end;
  end if;
end $$;

-- functions are called by signed-in users only
revoke execute on function public.review_claims(uuid[], text, text) from public, anon;
grant execute on function public.review_claims(uuid[], text, text) to authenticated;
revoke execute on function public.update_category_policy(uuid, numeric, numeric, boolean) from public, anon;
grant execute on function public.update_category_policy(uuid, numeric, numeric, boolean) to authenticated;
