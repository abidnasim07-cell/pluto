-- Ledger lines: the Entry No. and the Reversed flag live in the database.
--
-- Until now the ledger page counted its lines every time it opened (position 1, 2, 3 ...), so an
-- Entry No. moved when the list was filtered by user or when an older line appeared. Now every line
-- gets a number once, when it is posted, and keeps it. The numbers of the lines that exist today are
-- frozen in the order the ledger already showed them (oldest posting first).
--
-- A line is posted by a trigger on the table it comes from, so every way of posting is covered:
--   approval          claim_events with to_status = 'approved'
--   revision          claim_revisions
--   payment           employee_payments
--   adjustment        user_adjustments (two lines: side 0 = from, side 1 = to)
--   vendor payment    vendor_payments
--   reversal          ledger_reversals (one reversal line for every line of the reversed entry)
-- `reversed` is true for a line that was reversed and for the reversal line itself.

-- doc_counters only allowed rc, prc, jv, vp; the ledger entry counter is 'le'.
alter table public.doc_counters drop constraint if exists doc_counters_doc_check;
alter table public.doc_counters add constraint doc_counters_doc_check
  check (doc = any (array['rc'::text, 'prc'::text, 'jv'::text, 'vp'::text, 'le'::text]));

create table if not exists public.ledger_lines (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id),
  entry_no bigint not null,
  source_type text not null check (source_type in ('approval', 'revision', 'payment', 'adjustment', 'vendor')),
  source_id uuid not null,
  side smallint not null default 0 check (side in (0, 1)),
  is_reversal boolean not null default false,
  reversed boolean not null default false,
  created_at timestamptz not null default now(),
  unique (org_id, entry_no),
  unique (org_id, source_type, source_id, side, is_reversal)
);

alter table public.ledger_lines enable row level security;
revoke all on public.ledger_lines from anon, authenticated;
grant select on public.ledger_lines to authenticated;
drop policy if exists "ledger lines: read" on public.ledger_lines;
create policy "ledger lines: read" on public.ledger_lines for select to authenticated
  using (org_id = public.current_org_id() and public.is_approver(auth.uid()));

-- Append only: a line is never deleted or renumbered. The one change allowed is reversed false -> true.
create or replace function public.ledger_lines_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Ledger lines cannot be deleted';
  end if;
  if (new.id, new.org_id, new.entry_no, new.source_type, new.source_id, new.side, new.is_reversal, new.created_at)
       is distinct from
     (old.id, old.org_id, old.entry_no, old.source_type, old.source_id, old.side, old.is_reversal, old.created_at)
     or (old.reversed and not new.reversed) then
    raise exception 'Ledger lines cannot be changed';
  end if;
  return new;
end $$;
drop trigger if exists ledger_lines_guard on public.ledger_lines;
create trigger ledger_lines_guard before update or delete on public.ledger_lines
  for each row execute function public.ledger_lines_guard();

-- Posts one line with the next Entry No. of the organisation.
create or replace function public.ledger_post(
  p_org uuid, p_type text, p_id uuid, p_side smallint, p_reversal boolean
) returns void language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.ledger_lines
              where org_id = p_org and source_type = p_type and source_id = p_id
                and side = p_side and is_reversal = p_reversal) then
    return;
  end if;
  insert into public.ledger_lines (org_id, entry_no, source_type, source_id, side, is_reversal, reversed)
  values (p_org, public.next_doc_number(p_org, 'le'), p_type, p_id, p_side, p_reversal, p_reversal);
end $$;
revoke all on function public.ledger_post(uuid, text, uuid, smallint, boolean) from public, anon, authenticated;

create or replace function public.ledger_post_approval() returns trigger
language plpgsql security definer set search_path = '' as $$
declare org uuid;
begin
  select org_id into org from public.claims where id = new.claim_id;
  if org is not null then perform public.ledger_post(org, 'approval', new.id, 0::smallint, false); end if;
  return null;
end $$;
create or replace function public.ledger_post_revision() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.ledger_post(new.org_id, 'revision', new.id, 0::smallint, false);
  return null;
end $$;
create or replace function public.ledger_post_payment() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.ledger_post(new.org_id, 'payment', new.id, 0::smallint, false);
  return null;
end $$;
create or replace function public.ledger_post_adjustment() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.ledger_post(new.org_id, 'adjustment', new.id, 0::smallint, false);
  perform public.ledger_post(new.org_id, 'adjustment', new.id, 1::smallint, false);
  return null;
end $$;
create or replace function public.ledger_post_vendor() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.ledger_post(new.org_id, 'vendor', new.id, 0::smallint, false);
  return null;
end $$;
-- A reversal posts the opposite of every line of the entry and marks those lines reversed.
create or replace function public.ledger_post_reversal() returns trigger
language plpgsql security definer set search_path = '' as $$
declare l record;
begin
  for l in select id, side from public.ledger_lines
            where org_id = new.org_id and source_type = new.source_type and source_id = new.source_id
              and not is_reversal
            order by side
  loop
    update public.ledger_lines set reversed = true where id = l.id;
    perform public.ledger_post(new.org_id, new.source_type, new.source_id, l.side, true);
  end loop;
  return null;
end $$;
revoke all on function public.ledger_post_approval(), public.ledger_post_revision(), public.ledger_post_payment(),
  public.ledger_post_adjustment(), public.ledger_post_vendor(), public.ledger_post_reversal()
  from public, anon, authenticated;

drop trigger if exists ledger_post_approval on public.claim_events;
create trigger ledger_post_approval after insert on public.claim_events
  for each row when (new.to_status = 'approved') execute function public.ledger_post_approval();
drop trigger if exists ledger_post_revision on public.claim_revisions;
create trigger ledger_post_revision after insert on public.claim_revisions
  for each row execute function public.ledger_post_revision();
drop trigger if exists ledger_post_payment on public.employee_payments;
create trigger ledger_post_payment after insert on public.employee_payments
  for each row execute function public.ledger_post_payment();
drop trigger if exists ledger_post_adjustment on public.user_adjustments;
create trigger ledger_post_adjustment after insert on public.user_adjustments
  for each row execute function public.ledger_post_adjustment();
drop trigger if exists ledger_post_vendor on public.vendor_payments;
create trigger ledger_post_vendor after insert on public.vendor_payments
  for each row execute function public.ledger_post_vendor();
drop trigger if exists ledger_post_reversal on public.ledger_reversals;
create trigger ledger_post_reversal after insert on public.ledger_reversals
  for each row execute function public.ledger_post_reversal();

-- Freeze the lines that exist today, numbered in the order the ledger already shows them:
-- posting time, then document number, then the kind of line.
with base as (
  select c.org_id, 'approval'::text st, e.id sid, 0::smallint side, e.created_at at,
         coalesce(c.posted_number, c.claim_number, 0)::bigint seq, 1 rank
    from public.claim_events e join public.claims c on c.id = e.claim_id where e.to_status = 'approved'
  union all
  select r.org_id, 'revision', r.id, 0, r.created_at, coalesce(c.posted_number, c.claim_number, 0)::bigint, 2
    from public.claim_revisions r join public.claims c on c.id = r.claim_id
  union all select org_id, 'payment', id, 0, created_at, payment_number, 3 from public.employee_payments
  union all select org_id, 'adjustment', id, 0, created_at, adjustment_number * 2, 4 from public.user_adjustments
  union all select org_id, 'adjustment', id, 1, created_at, adjustment_number * 2 + 1, 4 from public.user_adjustments
  union all select org_id, 'vendor', id, 0, created_at, payment_number, 5 from public.vendor_payments
), reversal_lines as (
  select b.org_id, b.st, b.sid, b.side, v.created_at at, b.seq, 6 rank
    from public.ledger_reversals v
    join base b on b.org_id = v.org_id and b.st = v.source_type and b.sid = v.source_id
), all_lines as (
  select org_id, st, sid, side, false is_rev, at, seq, rank from base
  union all
  select org_id, st, sid, side, true, at, seq, rank from reversal_lines
), numbered as (
  select a.*, row_number() over (partition by org_id order by at, seq, rank, sid, side) n from all_lines a
)
insert into public.ledger_lines (org_id, entry_no, source_type, source_id, side, is_reversal, reversed, created_at)
select n.org_id, n.n, n.st, n.sid, n.side, n.is_rev,
       n.is_rev or exists (select 1 from public.ledger_reversals v
                            where v.org_id = n.org_id and v.source_type = n.st and v.source_id = n.sid),
       n.at
  from numbered n
on conflict do nothing;

-- The counter continues after the highest number of each organisation.
insert into public.doc_counters (org_id, doc, last_value)
select org_id, 'le', max(entry_no) from public.ledger_lines group by org_id
on conflict (org_id, doc) do update set last_value = greatest(public.doc_counters.last_value, excluded.last_value);
