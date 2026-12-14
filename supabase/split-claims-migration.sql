-- One expense, one claim.
-- Run after partial-approval-migration.sql (it replaces that version of submit_claim).
--
-- An employee can still add many expenses to one draft. When the draft is submitted it is split:
-- the first expense (oldest expense date) stays in the draft's claim, and every other expense moves
-- to a new claim of its own. Each claim then goes through the usual submit steps on its own: its own
-- RC number, its own auto approval check, its own PRC when approved. In the admin panel every
-- expense is therefore its own card, and the Ledger shows one line per card with one category.
-- Each claim's title is the description of its expense, so cards and Ledger lines read by expense.
-- Claims that are already submitted are not touched.

-- A claim's total follows its items. An item can now move to another claim, so recompute both.
create or replace function public.recompute_claim_total()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op <> 'DELETE' then
    update public.claims
       set total_amount = coalesce((select sum(amount) from public.claim_items where claim_id = new.claim_id), 0)
     where id = new.claim_id;
  end if;
  if tg_op = 'DELETE' or (tg_op = 'UPDATE' and old.claim_id is distinct from new.claim_id) then
    update public.claims
       set total_amount = coalesce((select sum(amount) from public.claim_items where claim_id = old.claim_id), 0)
     where id = old.claim_id;
  end if;
  return null;
end $$;

create or replace function public.submit_claim(p_claim_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  c public.claims; o public.organizations; bad record; it record;
  n int; i int := 0; cid uuid; ids uuid[] := '{}';
  tot numeric; auto boolean; rc bigint;
begin
  select * into c from public.claims where id = p_claim_id for update;
  if not found or c.user_id <> auth.uid() then raise exception 'Claim not found'; end if;
  if c.status <> 'draft' then raise exception 'Only draft claims can be submitted'; end if;
  select * into o from public.organizations where id = c.org_id;
  select count(*) into n from public.claim_items where claim_id = p_claim_id;
  if n = 0 then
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

  -- Split: one claim per expense. The first stays here, the rest each get a new draft claim.
  for it in
    select id, description from public.claim_items
     where claim_id = p_claim_id order by expense_date, created_at, id
  loop
    i := i + 1;
    if i = 1 then
      cid := p_claim_id;
    else
      insert into public.claims (user_id, org_id, title, description, currency, status)
      values (c.user_id, c.org_id, c.title, c.description, c.currency, 'draft')
      returning id into cid;
      update public.claim_items set claim_id = cid where id = it.id;
    end if;
    ids := ids || cid;
    -- The card is named after its expense: the line description becomes the card title.
    if nullif(btrim(it.description), '') is not null then
      update public.claims set title = left(btrim(it.description), 140) where id = cid;
    end if;
  end loop;

  -- Submit each claim on its own, exactly as before.
  foreach cid in array ids loop
    select coalesce(sum(amount), 0) into tot from public.claim_items where claim_id = cid;
    auto := o.auto_approve_limit > 0 and tot <= o.auto_approve_limit
            and not exists (
              select 1 from public.claim_items ci join public.expense_categories ec on ec.id = ci.category_id
               where ci.claim_id = cid and ec.manual_approval);

    rc := coalesce((select claim_number from public.claims where id = cid),
                   public.next_doc_number(c.org_id, 'rc'));

    if auto then
      update public.claim_items set approved_amount = amount, cut_reason = null where claim_id = cid;
      update public.claims set status = 'approved', submitted_at = now(), reviewed_by = null, reviewed_at = now(),
             review_comment = 'Auto-approved: within the organisation limit', auto_approved = true,
             approved_amount = tot,
             claim_number = rc, posted_number = coalesce(posted_number, public.next_doc_number(c.org_id, 'prc'))
       where id = cid;
      insert into public.claim_events (claim_id, actor_id, from_status, to_status) values (cid, auth.uid(), 'draft', 'submitted');
      insert into public.claim_events (claim_id, actor_id, from_status, to_status, comment)
      values (cid, null, 'submitted', 'approved', 'Auto-approved');
    else
      update public.claim_items set approved_amount = null, cut_reason = null where claim_id = cid;
      update public.claims set status = 'submitted', submitted_at = now(),
             reviewed_by = null, reviewed_at = null, review_comment = null, auto_approved = false,
             approved_amount = null,
             claim_number = rc
       where id = cid;
      insert into public.claim_events (claim_id, actor_id, from_status, to_status) values (cid, auth.uid(), 'draft', 'submitted');
    end if;
  end loop;
end $$;
