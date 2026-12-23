-- Pluto Ledger: the whole ledger, worked out in the database.
--
-- One read-only view, `public.pluto_ledger`. Every ledger line (the fixed Entry No. and Reversed flag
-- come from `ledger_lines`) is joined to the row it comes from, so the expense date, document no.,
-- description, category, source, user, created by, debit, credit and the dates are all produced here,
-- not in the browser. The view stores nothing and changes no table; it reads live, so it can never
-- disagree with the claims, payments and reversals it is built from.
--
-- It runs with the signed-in person's rights (security_invoker), so row level security of every table
-- it reads still applies: an admin sees only their own organisation.
--
-- The "Pluto Ledger" page only shows these rows; the old Ledger page is untouched and still works the
-- way it did, so the two can be compared line by line.

create or replace function public.pluto_doc_ref(p_prefix text, p_n bigint)
returns text language sql immutable set search_path = '' as $$
  select p_prefix || case when length(p_n::text) >= 4 then p_n::text else lpad(p_n::text, 4, '0') end
$$;

create or replace function public.pluto_money(p_n numeric)
returns text language sql immutable set search_path = '' as $$
  select to_char(p_n, 'FM999999999990.00')
$$;

create or replace view public.pluto_ledger with (security_invoker = on) as
with person as (
  select id, coalesce(nullif(full_name, ''), nullif(email, ''), 'Unknown') as name from public.profiles
), cats as (
  select claim_id, string_agg(n, ', ' order by n collate "C") as categories
    from (select distinct i.claim_id, coalesce(ec.name, 'Uncategorised') as n
            from public.claim_items i left join public.expense_categories ec on ec.id = i.category_id) t
   group by claim_id
), srcs as (
  select claim_id, string_agg(v, ', ' order by lower(v) collate "und-x-icu", v collate "und-x-icu") as sources
    from (select distinct on (i.claim_id, lower(btrim(i.source))) i.claim_id, btrim(i.source) as v
            from public.claim_items i
           where btrim(coalesce(i.source, '')) <> ''
           order by i.claim_id, lower(btrim(i.source)), i.created_at, i.id) t
   group by claim_id
), claim_info as (
  select c.id as claim_id, c.claim_number, c.posted_number, c.title, c.user_id, c.submitted_at,
         c.auto_approved, c.total_amount, c.approved_amount,
         (select max(i.expense_date) from public.claim_items i where i.claim_id = c.id) as expense_date,
         cats.categories, srcs.sources,
         case when c.posted_number is not null and c.posted_number <> 0
              then public.pluto_doc_ref('PRC-', c.posted_number)
              when c.claim_number is not null and c.claim_number <> 0
              then public.pluto_doc_ref('RC-', c.claim_number)
              else 'Draft' end as document_no
    from public.claims c
    left join cats on cats.claim_id = c.id
    left join srcs on srcs.claim_id = c.id
), claim_lines as (
  -- Per claim: how many lines, how many carry a bill, and why any amount was cut.
  select i.claim_id, count(*) as items_count, count(i.receipt_path) as bills_count,
         string_agg(distinct nullif(btrim(i.cut_reason), ''), '; ') as cut_reason
    from public.claim_items i group by i.claim_id
), first_revision as (
  select distinct on (claim_id) claim_id, old_total
    from public.claim_revisions order by claim_id, created_at, id
), base as (
  -- Approval of a claim: debits what was approved (before the first revision, if there is one).
  select l.org_id, l.entry_no, l.source_type, l.source_id, l.side, l.is_reversal, l.reversed,
         l.created_at as line_created_at,
         coalesce(ci.expense_date, (e.created_at at time zone 'Asia/Kolkata')::date) as expense_date,
         'approved'::text as type, 'Approved'::text as type_label, ci.document_no, ci.claim_id,
         case when round(ci.total_amount * 100) > round(amt.amount * 100)
              then ci.title || ' (part approved, claimed ' || public.pluto_money(ci.total_amount) || ')'
              else ci.title end as description,
         coalesce(ci.categories, '') as category, coalesce(ci.sources, '') as sources, null::uuid as category_id,
         ci.user_id as employee_id, coalesce(emp.name, 'Unknown') as employee,
         coalesce(actor.name, 'Unknown') as posted_by,
         case when ci.auto_approved then 'Auto approve' else coalesce(actor.name, 'Unknown') end as approved_by,
         null::text as reference, amt.amount as debit, 0::numeric as credit,
         ci.submitted_at, e.created_at as approved_at
    from public.ledger_lines l
    join public.claim_events e on e.id = l.source_id
    join claim_info ci on ci.claim_id = e.claim_id
    left join first_revision fr on fr.claim_id = ci.claim_id
    cross join lateral (select coalesce(fr.old_total, ci.approved_amount, ci.total_amount) as amount) amt
    left join person emp on emp.id = ci.user_id
    left join person actor on actor.id = e.actor_id
   where l.source_type = 'approval'
  union all
  -- Revision of an approved claim: an extra line under the same document no. (debit when raised).
  select l.org_id, l.entry_no, l.source_type, l.source_id, l.side, l.is_reversal, l.reversed,
         l.created_at,
         coalesce(ci.expense_date, (r.created_at at time zone 'Asia/Kolkata')::date),
         'revision', 'Claim revision', ci.document_no, ci.claim_id,
         ci.title || ': approved revised from ' || public.pluto_money(r.old_total) || ' to '
           || public.pluto_money(r.new_total) || case when nullif(r.comment, '') is not null then ' (' || r.comment || ')' else '' end,
         coalesce(ci.categories, ''), coalesce(ci.sources, ''), null::uuid,
         ci.user_id, coalesce(emp.name, 'Unknown'), coalesce(actor.name, 'Unknown'), coalesce(actor.name, 'Unknown'), null::text,
         greatest(round((r.new_total - r.old_total) * 100) / 100, 0),
         greatest(-round((r.new_total - r.old_total) * 100) / 100, 0),
         ci.submitted_at, r.created_at
    from public.ledger_lines l
    join public.claim_revisions r on r.id = l.source_id
    join claim_info ci on ci.claim_id = r.claim_id
    left join person emp on emp.id = ci.user_id
    left join person actor on actor.id = r.created_by
   where l.source_type = 'revision'
  union all
  -- Payment to an employee: credit.
  select l.org_id, l.entry_no, l.source_type, l.source_id, l.side, l.is_reversal, l.reversed,
         l.created_at, p.paid_on, 'payment', 'Payment', public.pluto_doc_ref('PAY-', p.payment_number), null::uuid,
         coalesce(nullif(p.note, ''), 'Payment to ' || coalesce(emp.name, 'Unknown')), '', '', null::uuid,
         p.employee_id, coalesce(emp.name, 'Unknown'), coalesce(actor.name, 'Unknown'), '', p.reference, 0::numeric, p.amount,
         null::timestamptz, null::timestamptz
    from public.ledger_lines l
    join public.employee_payments p on p.id = l.source_id
    left join person emp on emp.id = p.employee_id
    left join person actor on actor.id = p.created_by
   where l.source_type = 'payment'
  union all
  -- Adjustment between two users: two lines, side 0 the one who paid (debit), side 1 the receiver (credit).
  select l.org_id, l.entry_no, l.source_type, l.source_id, l.side, l.is_reversal, l.reversed,
         l.created_at, j.adjusted_on, 'adjustment', 'Adjustment', public.pluto_doc_ref('ADJ-', j.adjustment_number), null::uuid,
         case when l.side = 0 then 'Paid to ' || coalesce(tou.name, 'Unknown') else 'Received from ' || coalesce(fromu.name, 'Unknown') end
           || case when nullif(j.note, '') is not null then ': ' || j.note else '' end,
         '', '', null::uuid,
         case when l.side = 0 then j.from_user else j.to_user end,
         case when l.side = 0 then coalesce(fromu.name, 'Unknown') else coalesce(tou.name, 'Unknown') end,
         coalesce(actor.name, 'Unknown'), '', null::text,
         case when l.side = 0 then j.amount else 0 end, case when l.side = 1 then j.amount else 0 end,
         null::timestamptz, null::timestamptz
    from public.ledger_lines l
    join public.user_adjustments j on j.id = l.source_id
    left join person fromu on fromu.id = j.from_user
    left join person tou on tou.id = j.to_user
    left join person actor on actor.id = j.created_by
   where l.source_type = 'adjustment'
  union all
  -- Payment straight to a vendor: money spent, so a debit (positive); belongs to no user.
  select l.org_id, l.entry_no, l.source_type, l.source_id, l.side, l.is_reversal, l.reversed,
         l.created_at, v.paid_on, 'vendor', 'Vendor payment', public.pluto_doc_ref('VP-', v.payment_number), null::uuid,
         'Paid to ' || v.payee || case when nullif(v.note, '') is not null then ': ' || v.note else '' end,
         coalesce(ec.name, 'Uncategorised'), '', v.category_id,
         null::uuid, '', coalesce(actor.name, 'Unknown'), '', v.reference, v.amount, 0::numeric,
         null::timestamptz, null::timestamptz
    from public.ledger_lines l
    join public.vendor_payments v on v.id = l.source_id
    left join public.expense_categories ec on ec.id = v.category_id
    left join person actor on actor.id = v.created_by
   where l.source_type = 'vendor'
)
-- A reversal line mirrors its original: same expense date, document no. and type, debit and credit
-- swapped, created and dated by the reversal.
select b.org_id,
       b.entry_no,
       b.expense_date,
       b.type,
       b.type_label,
       b.document_no,
       b.claim_id,
       case when b.is_reversal then 'Reversal of ' || b.description || ': ' || coalesce(v.reason, '') else b.description end as description,
       b.category,
       b.sources,
       b.category_id,
       b.employee_id,
       b.employee,
       case when b.is_reversal then coalesce(rev_actor.name, 'Unknown') else b.posted_by end as posted_by,
       case when b.is_reversal then coalesce(rev_actor.name, 'Unknown') when b.type in ('approved', 'revision') then b.approved_by else '' end as approved_by,
       -- Created by: the approver when there is one ("Auto approve" for automatic ones), else who posted it.
       coalesce(nullif(case when b.is_reversal then coalesce(rev_actor.name, 'Unknown') when b.type in ('approved', 'revision') then b.approved_by else '' end, ''),
                case when b.is_reversal then coalesce(rev_actor.name, 'Unknown') else b.posted_by end) as created_by,
       b.reference,
       case when b.is_reversal then b.credit else b.debit end as debit,
       case when b.is_reversal then b.debit else b.credit end as credit,
       case when b.is_reversal then v.created_at else b.submitted_at end as submitted_at,
       case when b.is_reversal then v.created_at else b.approved_at end as approved_at,
       b.reversed,
       b.is_reversal,
       b.source_type,
       b.source_id,
       b.side,
       case when b.is_reversal then v.created_at else b.line_created_at end as posted_at,
       -- One signed amount: + for a debit (approved claims, vendor payments), - for a credit (payments,
       -- and every reversal of a debit). Debit and credit stay above for those who want both.
       case when b.is_reversal then b.credit - b.debit else b.debit - b.credit end as amount,
       -- Financial year (April to March, e.g. 2026-27) and month (YYYY-MM) of the expense date.
       case when extract(month from b.expense_date) >= 4
            then extract(year from b.expense_date)::int || '-' || right((extract(year from b.expense_date)::int + 1)::text, 2)
            else (extract(year from b.expense_date)::int - 1) || '-' || right(extract(year from b.expense_date)::int::text, 2)
       end as fy,
       to_char(b.expense_date, 'YYYY-MM') as month,
       -- Claim details (blank for payments, adjustments and vendor payments). Bill: Yes when every line of
       -- the claim has a bill attached, Partly when some do, No when none do.
       coalesce(cx.title, '') as claim_title,
       cl.items_count,
       cl.bills_count,
       case when b.claim_id is null then ''
            when coalesce(cl.bills_count, 0) = 0 then 'No'
            when cl.bills_count >= cl.items_count then 'Yes'
            else 'Partly' end as bill_status,
       cx.total_amount as claimed_amount,
       cx.approved_amount as claim_approved_amount,
       coalesce(cl.cut_reason, '') as cut_reason,
       -- Lines with a bill out of all lines (e.g. 2/3), and where the claim (and its bills) opens. The bills
       -- sit behind the Pluto sign-in, so the link is safe to share.
       case when cl.items_count is null then '' else coalesce(cl.bills_count, 0)::text || '/' || cl.items_count::text end as bills,
       case when b.claim_id is null then '' else 'https://cloudpluto.vercel.app/admin/claims/' || b.claim_id::text end as claim_link
  from base b
  left join public.ledger_reversals v
    on b.is_reversal and v.org_id = b.org_id and v.source_type = b.source_type and v.source_id = b.source_id
  left join person rev_actor on rev_actor.id = v.created_by
  left join claim_info cx on cx.claim_id = b.claim_id
  left join claim_lines cl on cl.claim_id = b.claim_id;

comment on view public.pluto_ledger is
  'Pluto Ledger: every ledger line with all its columns, worked out from the source tables. Read only.';

revoke all on public.pluto_ledger from anon, authenticated;
grant select on public.pluto_ledger to authenticated;
