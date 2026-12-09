-- Reversing a ledger entry (admins only).
-- Applied as migration `ledger_reversals` through the Supabase MCP. Kept here for reference.
-- A reversal posts the exact opposite of an entry, with the same posting date and document number;
-- its Created By, Submission Date and Approval Date are the admin and the time of the reversal.
-- Append-only: an entry can be reversed once, and a reversal cannot be reversed.
--   approval   -> ledger only: the claim keeps its status and amounts (person's decision,
--                 Dec 9 2026). Its revisions must be reversed first, and it cannot be revised after.
--   revision   -> also restores the claim's line amounts from before that revision (latest first).
--   payment, adjustment (both lines), vendor payment -> the row is marked reversed.

alter table public.claims add column approval_reversed_at timestamptz;
alter table public.claim_revisions add column reversed_at timestamptz;
alter table public.employee_payments add column reversed_at timestamptz;
alter table public.user_adjustments add column reversed_at timestamptz;
alter table public.vendor_payments add column reversed_at timestamptz;

create table public.ledger_reversals (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  source_type text not null check (source_type in ('approval', 'revision', 'payment', 'adjustment', 'vendor')),
  -- approval: claim_events.id; revision: claim_revisions.id; payment: employee_payments.id;
  -- adjustment: user_adjustments.id; vendor: vendor_payments.id
  source_id uuid not null,
  reason text not null check (length(btrim(reason)) between 1 and 500),
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  unique (source_type, source_id)
);
create index ledger_reversals_org_idx on public.ledger_reversals (org_id, created_at);
create index ledger_reversals_created_by_idx on public.ledger_reversals (created_by);

alter table public.ledger_reversals enable row level security;
revoke all on public.ledger_reversals from anon, authenticated;
grant select on public.ledger_reversals to authenticated;
create policy "ledger reversals: org admin reads" on public.ledger_reversals
  for select to authenticated
  using (org_id = public.current_org_id() and public.has_role((select auth.uid()), 'admin'));

-- revise_claim: also refuse once the approval was reversed, and keep each line's previous reason
-- so reversing the revision can put it back.
create or replace function public.revise_claim(
  p_claim_id uuid,
  p_changes jsonb,
  p_comment text default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  c public.claims;
  ch jsonb;
  item public.claim_items;
  amt numeric(12,2);
  cur numeric(12,2);
  why text;
  old_total numeric(12,2);
  new_total numeric(12,2);
  changed jsonb := '[]'::jsonb;
begin
  if not public.has_role(auth.uid(), 'admin') then raise exception 'Not allowed'; end if;
  select * into c from public.claims where id = p_claim_id for update;
  if not found or c.org_id is distinct from public.current_org_id() then raise exception 'Claim not found'; end if;
  if c.status not in ('approved', 'paid') then raise exception 'Only approved claims can be revised'; end if;
  if c.approval_reversed_at is not null then raise exception 'The approval of this claim was reversed in the ledger'; end if;
  if c.user_id = auth.uid() then raise exception 'You cannot revise your own claim'; end if;
  if p_changes is null or jsonb_typeof(p_changes) <> 'array' or jsonb_array_length(p_changes) = 0 then
    raise exception 'Change at least one line';
  end if;

  update public.claim_items set approved_amount = amount
   where claim_id = p_claim_id and approved_amount is null;
  select coalesce(sum(approved_amount), 0) into old_total from public.claim_items where claim_id = p_claim_id;

  for ch in select * from jsonb_array_elements(p_changes) loop
    select * into item from public.claim_items
     where id = (ch->>'item_id')::uuid and claim_id = p_claim_id;
    if not found then raise exception 'Expense line not found on this claim'; end if;
    begin
      amt := round((ch->>'approved_amount')::numeric, 2);
    exception when others then
      raise exception 'Enter a valid approved amount';
    end;
    if amt is null or amt < 0 then raise exception 'Approved amount cannot be negative'; end if;
    if amt > item.amount then raise exception 'Approved amount cannot be more than claimed'; end if;
    cur := item.approved_amount;
    if amt = cur then continue; end if;
    why := btrim(coalesce(ch->>'reason', ''));
    if why = '' then raise exception 'Give a reason for every line you change'; end if;
    update public.claim_items
       set approved_amount = amt,
           cut_reason = case when amt < item.amount then why end
     where id = item.id;
    changed := changed || jsonb_build_object(
      'item_id', item.id, 'description', item.description, 'claimed', item.amount,
      'old', cur, 'new', amt, 'reason', why, 'old_reason', item.cut_reason);
  end loop;

  if jsonb_array_length(changed) = 0 then raise exception 'Nothing changed'; end if;
  select coalesce(sum(approved_amount), 0) into new_total from public.claim_items where claim_id = p_claim_id;
  if new_total = old_total then
    raise exception 'The changes cancel out: the approved total is the same';
  end if;

  update public.claims set approved_amount = new_total, revised_at = now() where id = p_claim_id;
  insert into public.claim_revisions (org_id, claim_id, old_total, new_total, lines, comment, created_by)
  values (c.org_id, p_claim_id, old_total, new_total, changed, nullif(btrim(p_comment), ''), auth.uid());
end $$;

create or replace function public.reverse_ledger_entry(
  p_type text,
  p_id uuid,
  p_reason text
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  org uuid := public.current_org_id();
  why text := btrim(coalesce(p_reason, ''));
  ev public.claim_events;
  c public.claims;
  rv public.claim_revisions;
  ln jsonb;
begin
  if not public.has_role(auth.uid(), 'admin') then raise exception 'Not allowed'; end if;
  if org is null then raise exception 'Not allowed'; end if;
  if why = '' then raise exception 'Give a reason for the reversal'; end if;
  if length(why) > 500 then raise exception 'The reason is too long'; end if;
  if exists (select 1 from public.ledger_reversals where source_type = p_type and source_id = p_id) then
    raise exception 'This entry is already reversed';
  end if;

  if p_type = 'approval' then
    select * into ev from public.claim_events where id = p_id and to_status = 'approved';
    if not found then raise exception 'Entry not found'; end if;
    select * into c from public.claims where id = ev.claim_id for update;
    if not found or c.org_id <> org then raise exception 'Entry not found'; end if;
    if c.approval_reversed_at is not null then raise exception 'This entry is already reversed'; end if;
    if exists (select 1 from public.claim_revisions where claim_id = c.id and reversed_at is null) then
      raise exception 'Reverse the claim revisions of this claim first, newest first';
    end if;
    update public.claims set approval_reversed_at = now() where id = c.id;

  elsif p_type = 'revision' then
    select * into rv from public.claim_revisions where id = p_id for update;
    if not found or rv.org_id <> org then raise exception 'Entry not found'; end if;
    if rv.reversed_at is not null then raise exception 'This entry is already reversed'; end if;
    if exists (select 1 from public.claim_revisions
                where claim_id = rv.claim_id and reversed_at is null and created_at > rv.created_at) then
      raise exception 'Reverse the later revisions of this claim first';
    end if;
    perform 1 from public.claims where id = rv.claim_id for update;
    for ln in select * from jsonb_array_elements(rv.lines) loop
      update public.claim_items
         set approved_amount = (ln->>'old')::numeric,
             cut_reason = case when (ln->>'old')::numeric < amount then ln->>'old_reason' end
       where id = (ln->>'item_id')::uuid and claim_id = rv.claim_id;
    end loop;
    update public.claims
       set approved_amount = (select coalesce(sum(approved_amount), 0) from public.claim_items where claim_id = rv.claim_id),
           revised_at = now()
     where id = rv.claim_id;
    update public.claim_revisions set reversed_at = now() where id = rv.id;

  elsif p_type = 'payment' then
    update public.employee_payments set reversed_at = now()
     where id = p_id and org_id = org and reversed_at is null;
    if not found then raise exception 'Entry not found'; end if;

  elsif p_type = 'adjustment' then
    update public.user_adjustments set reversed_at = now()
     where id = p_id and org_id = org and reversed_at is null;
    if not found then raise exception 'Entry not found'; end if;

  elsif p_type = 'vendor' then
    update public.vendor_payments set reversed_at = now()
     where id = p_id and org_id = org and reversed_at is null;
    if not found then raise exception 'Entry not found'; end if;

  else
    raise exception 'This entry cannot be reversed';
  end if;

  insert into public.ledger_reversals (org_id, source_type, source_id, reason, created_by)
  values (org, p_type, p_id, why, auth.uid());
end $$;
revoke execute on function public.reverse_ledger_entry(text, uuid, text) from public, anon;
grant execute on function public.reverse_ledger_entry(text, uuid, text) to authenticated;

-- Users may only write title and description on their own drafts. Numbers, totals, approval,
-- revision and reversal fields are set by the system functions only (they run as the owner, so
-- current_user is not "authenticated" inside them).
create or replace function public.guard_claim_columns() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      new.total_amount := 0;
      new.approved_amount := null;
      new.revised_at := null;
      new.approval_reversed_at := null;
      new.posted_number := null;
      new.claim_number := null;
      new.reviewed_by := null;
      new.reviewed_at := null;
      new.review_comment := null;
      new.submitted_at := null;
      new.auto_approved := false;
      new.paid_at := null;
      new.payment_reference := null;
    else
      new.total_amount := old.total_amount;
      new.approved_amount := old.approved_amount;
      new.revised_at := old.revised_at;
      new.approval_reversed_at := old.approval_reversed_at;
      new.posted_number := old.posted_number;
      new.claim_number := old.claim_number;
      new.reviewed_by := old.reviewed_by;
      new.reviewed_at := old.reviewed_at;
      new.review_comment := old.review_comment;
      new.submitted_at := old.submitted_at;
      new.auto_approved := old.auto_approved;
      new.paid_at := old.paid_at;
      new.payment_reference := old.payment_reference;
    end if;
  end if;
  return new;
end $$;
create trigger claims_guard before insert or update on public.claims
  for each row execute function public.guard_claim_columns();
