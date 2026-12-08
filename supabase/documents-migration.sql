-- Pluto: two document numbers. RC is given when a claim is submitted (server side, so the series has
-- no gaps); PRC (posted) is given when it is approved, by hand or automatically. Existing claims
-- keep the RC number they already have and get no PRC.
-- Applied to the project through the Supabase MCP (not part of supabase/migrations/).

-- 1) a claim has no number while it is a draft
alter table public.claims alter column claim_number drop identity if exists;
alter table public.claims alter column claim_number drop not null;
alter table public.claims add column if not exists posted_number bigint;

-- 2) gapless counters per organisation
create table if not exists public.doc_counters (
  org_id uuid not null references public.organizations(id) on delete cascade,
  doc text not null check (doc in ('rc', 'prc')),
  last_value bigint not null default 0,
  primary key (org_id, doc)
);
alter table public.doc_counters enable row level security;
revoke all on public.doc_counters from anon, authenticated;

insert into public.doc_counters (org_id, doc, last_value)
select o.id, 'rc', coalesce((select max(claim_number) from public.claims c where c.org_id = o.id), 0)
  from public.organizations o
on conflict do nothing;
insert into public.doc_counters (org_id, doc, last_value)
select o.id, 'prc', 0 from public.organizations o
on conflict do nothing;

create unique index if not exists claims_rc_unique on public.claims (org_id, claim_number) where claim_number is not null;
create unique index if not exists claims_prc_unique on public.claims (org_id, posted_number) where posted_number is not null;

create or replace function public.next_doc_number(p_org uuid, p_doc text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare n bigint;
begin
  insert into public.doc_counters (org_id, doc, last_value) values (p_org, p_doc, 1)
  on conflict (org_id, doc) do update set last_value = public.doc_counters.last_value + 1
  returning last_value into n;
  return n;
end $$;
revoke execute on function public.next_doc_number(uuid, text) from public, anon, authenticated;

-- new organisations start their counters on first use (next_doc_number inserts the row)

-- 3) RC at submit, PRC at approval (manual or automatic)
create or replace function public.submit_claim(p_claim_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.claims; o public.organizations; tot numeric; auto boolean := false; bad record; rc bigint;
begin
  select * into c from public.claims where id = p_claim_id for update;
  if not found or c.user_id <> auth.uid() then raise exception 'Claim not found'; end if;
  if c.status <> 'draft' then raise exception 'Only draft claims can be submitted'; end if;
  select * into o from public.organizations where id = c.org_id;
  if not exists (select 1 from public.claim_items where claim_id = p_claim_id) then
    raise exception 'Add at least one expense before submitting';
  end if;

  select ci.amount, ec.name, ec.max_amount into bad
    from public.claim_items ci join public.expense_categories ec on ec.id = ci.category_id
   where ci.claim_id = p_claim_id and ec.max_amount is not null and ci.amount > ec.max_amount
   limit 1;
  if found then
    raise exception 'A % expense cannot be more than %', bad.name, bad.max_amount;
  end if;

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

  -- RC is given once, the first time the claim is submitted
  rc := coalesce(c.claim_number, public.next_doc_number(c.org_id, 'rc'));

  if auto then
    update public.claims set status = 'approved', submitted_at = now(), reviewed_by = null, reviewed_at = now(),
           review_comment = 'Auto-approved: within the organisation limit', auto_approved = true,
           claim_number = rc, posted_number = coalesce(posted_number, public.next_doc_number(c.org_id, 'prc'))
     where id = p_claim_id;
    insert into public.claim_events (claim_id, actor_id, from_status, to_status) values (p_claim_id, auth.uid(), 'draft', 'submitted');
    insert into public.claim_events (claim_id, actor_id, from_status, to_status, comment)
    values (p_claim_id, null, 'submitted', 'approved', 'Auto-approved');
  else
    update public.claims set status = 'submitted', submitted_at = now(),
           reviewed_by = null, reviewed_at = null, review_comment = null, auto_approved = false,
           claim_number = rc
     where id = p_claim_id;
    insert into public.claim_events (claim_id, actor_id, from_status, to_status) values (p_claim_id, auth.uid(), 'draft', 'submitted');
  end if;
end $$;

create or replace function public.review_claim(p_claim_id uuid, p_decision text, p_comment text default null)
returns void language plpgsql security definer set search_path = '' as $$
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
         reviewed_at = now(), review_comment = nullif(btrim(p_comment), ''),
         posted_number = case when new_status = 'approved'
                              then coalesce(posted_number, public.next_doc_number(c.org_id, 'prc'))
                              else posted_number end
   where id = p_claim_id;
  insert into public.claim_events (claim_id, actor_id, from_status, to_status, comment)
  values (p_claim_id, auth.uid(), 'submitted', new_status, nullif(btrim(p_comment), ''));
end $$;

-- 4) notifications name the right document
create or replace function public.notify_claim_change()
returns trigger language plpgsql security definer set search_path = '' as $$
declare who text; ref text; pref text;
begin
  if new.status is not distinct from old.status then return new; end if;
  ref := 'RC-' || lpad(coalesce(new.claim_number, 0)::text, 4, '0');
  pref := case when new.posted_number is null then ref else 'PRC-' || lpad(new.posted_number::text, 4, '0') end;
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
            pref || ' for ' || new.total_amount || ' was approved', '/app/claims/' || new.id);
  elsif new.status = 'rejected' then
    insert into public.notifications (user_id, org_id, title, body, link)
    values (new.user_id, new.org_id, 'Claim rejected',
            ref || ' was rejected' || coalesce(': ' || new.review_comment, ''), '/app/claims/' || new.id);
  end if;
  return new;
end $$;
