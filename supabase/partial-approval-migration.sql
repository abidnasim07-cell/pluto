-- Partial approval. Applied as migration `partial_approval` through the Supabase MCP; kept here
-- for reference.
-- An approver may approve less than claimed on any expense line (down to 0) with a reason. The cut
-- is final. The claim is still "approved" with its normal PRC; the ledger and every report use the
-- approved amount. Claimed amounts are never overwritten.
--   claim_items.approved_amount  what was approved for the line (null until the claim is approved)
--   claim_items.cut_reason       why the line was cut (null when approved in full)
--   claims.approved_amount       sum of the lines' approved amounts (null until approved)
-- review_claim and submit_claim (auto approval) always set these for every line, so anything a
-- user might have typed into them while the claim was a draft is overwritten.

alter table public.claim_items
  add column approved_amount numeric(12,2) check (approved_amount >= 0),
  add column cut_reason text;
alter table public.claims
  add column approved_amount numeric(12,2) check (approved_amount >= 0);

-- Claims approved before this change keep null approved amounts: the app reads a null approved
-- amount on an approved claim or line as "approved in full" (coalesce with the claimed amount).

-- p_cuts: [{"item_id": uuid, "approved_amount": number, "reason": text}, ...] for the lines that
-- are approved for less than claimed. Lines not listed are approved in full.
-- New entry point with the cuts. The old 3-argument review_claim stays and calls it with no cuts,
-- so nothing is dropped and older app versions keep working.
create or replace function public.review_claim_lines(
  p_claim_id uuid,
  p_decision text,
  p_comment text default null,
  p_cuts jsonb default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  c public.claims;
  new_status public.claim_status;
  cut jsonb;
  item public.claim_items;
  amt numeric(12,2);
  approved_total numeric(12,2);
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
  if p_decision = 'rejected' and p_cuts is not null and jsonb_array_length(p_cuts) > 0 then
    raise exception 'Lines can only be cut when approving';
  end if;
  new_status := p_decision::public.claim_status;

  if new_status = 'approved' then
    -- every line starts approved in full, then the cuts are applied
    update public.claim_items set approved_amount = amount, cut_reason = null where claim_id = p_claim_id;
    for cut in select * from jsonb_array_elements(coalesce(p_cuts, '[]'::jsonb)) loop
      select * into item from public.claim_items
       where id = (cut->>'item_id')::uuid and claim_id = p_claim_id;
      if not found then raise exception 'Expense line not found on this claim'; end if;
      begin
        amt := round((cut->>'approved_amount')::numeric, 2);
      exception when others then
        raise exception 'Enter a valid approved amount';
      end;
      if amt is null or amt < 0 then raise exception 'Approved amount cannot be negative'; end if;
      if amt > item.amount then raise exception 'Approved amount cannot be more than claimed'; end if;
      if amt < item.amount and coalesce(btrim(cut->>'reason'), '') = '' then
        raise exception 'Give a reason for every line approved for less than claimed';
      end if;
      update public.claim_items
         set approved_amount = amt,
             cut_reason = case when amt < item.amount then btrim(cut->>'reason') end
       where id = item.id;
    end loop;
    select coalesce(sum(approved_amount), 0) into approved_total
      from public.claim_items where claim_id = p_claim_id;
    if approved_total <= 0 then
      raise exception 'Nothing is left to approve: reject the claim instead';
    end if;
  else
    update public.claim_items set approved_amount = null, cut_reason = null where claim_id = p_claim_id;
    approved_total := null;
  end if;

  update public.claims set status = new_status, reviewed_by = auth.uid(),
         reviewed_at = now(), review_comment = nullif(btrim(p_comment), ''),
         approved_amount = approved_total,
         posted_number = case when new_status = 'approved'
                              then coalesce(posted_number, public.next_doc_number(c.org_id, 'prc'))
                              else posted_number end
   where id = p_claim_id;
  insert into public.claim_events (claim_id, actor_id, from_status, to_status, comment)
  values (p_claim_id, auth.uid(), 'submitted', new_status,
          nullif(concat_ws(' · ',
            nullif(btrim(p_comment), ''),
            case when new_status = 'approved' and approved_total < c.total_amount
                 then 'Approved ' || approved_total || ' of ' || c.total_amount || ' claimed' end
          ), ''));
end $$;
revoke execute on function public.review_claim_lines(uuid, text, text, jsonb) from public, anon;
grant execute on function public.review_claim_lines(uuid, text, text, jsonb) to authenticated;

create or replace function public.review_claim(p_claim_id uuid, p_decision text, p_comment text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.review_claim_lines(p_claim_id, p_decision, p_comment, null);
end $$;

-- Bulk review approves in full (no cuts).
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
      perform public.review_claim_lines(id, p_decision, p_comment, null);
      n := n + 1;
    exception when others then
      null;
    end;
  end loop;
  return n;
end $$;

-- Auto approval approves every line in full; a claim going back to review has no approved amounts.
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

  rc := coalesce(c.claim_number, public.next_doc_number(c.org_id, 'rc'));

  if auto then
    update public.claim_items set approved_amount = amount, cut_reason = null where claim_id = p_claim_id;
    update public.claims set status = 'approved', submitted_at = now(), reviewed_by = null, reviewed_at = now(),
           review_comment = 'Auto-approved: within the organisation limit', auto_approved = true,
           approved_amount = tot,
           claim_number = rc, posted_number = coalesce(posted_number, public.next_doc_number(c.org_id, 'prc'))
     where id = p_claim_id;
    insert into public.claim_events (claim_id, actor_id, from_status, to_status) values (p_claim_id, auth.uid(), 'draft', 'submitted');
    insert into public.claim_events (claim_id, actor_id, from_status, to_status, comment)
    values (p_claim_id, null, 'submitted', 'approved', 'Auto-approved');
  else
    update public.claim_items set approved_amount = null, cut_reason = null where claim_id = p_claim_id;
    update public.claims set status = 'submitted', submitted_at = now(),
           reviewed_by = null, reviewed_at = null, review_comment = null, auto_approved = false,
           approved_amount = null,
           claim_number = rc
     where id = p_claim_id;
    insert into public.claim_events (claim_id, actor_id, from_status, to_status) values (p_claim_id, auth.uid(), 'draft', 'submitted');
  end if;
end $$;
