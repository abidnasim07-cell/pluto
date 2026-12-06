-- Organisation policies set by the admin (applied as migration `org_policies`):
--   receipt_threshold  : expenses at or above this amount need a receipt (default 500)
--   auto_approve_limit : claims up to this total are approved automatically on submit (0 = off)
alter table public.organizations
  add column receipt_threshold numeric(12,2) not null default 500 check (receipt_threshold >= 0),
  add column auto_approve_limit numeric(12,2) not null default 0 check (auto_approve_limit >= 0);
grant select (receipt_threshold, auto_approve_limit) on public.organizations to authenticated;

alter table public.claims add column auto_approved boolean not null default false;
create index claims_auto_approved_idx on public.claims (org_id, auto_approved) where auto_approved;

create function public.update_org_policies(p_receipt_threshold numeric, p_auto_approve_limit numeric)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.has_role(auth.uid(), 'admin') then raise exception 'Not allowed'; end if;
  if p_receipt_threshold is null or p_receipt_threshold < 0 or p_auto_approve_limit is null or p_auto_approve_limit < 0 then
    raise exception 'Amounts cannot be negative';
  end if;
  update public.organizations
     set receipt_threshold = round(p_receipt_threshold, 2),
         auto_approve_limit = round(p_auto_approve_limit, 2)
   where id = public.current_org_id();
end $$;
revoke all on function public.update_org_policies(numeric, numeric) from public, anon;
grant execute on function public.update_org_policies(numeric, numeric) to authenticated;

create or replace function public.submit_claim(p_claim_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare c public.claims; o public.organizations; tot numeric;
begin
  select * into c from public.claims where id = p_claim_id for update;
  if not found or c.user_id <> auth.uid() then raise exception 'Claim not found'; end if;
  if c.status <> 'draft' then raise exception 'Only draft claims can be submitted'; end if;
  select * into o from public.organizations where id = c.org_id;
  if not exists (select 1 from public.claim_items where claim_id = p_claim_id) then
    raise exception 'Add at least one expense before submitting';
  end if;
  if exists (select 1 from public.claim_items where claim_id = p_claim_id and amount >= o.receipt_threshold and receipt_path is null) then
    raise exception 'A receipt is required for every expense of % or more', o.receipt_threshold;
  end if;
  update public.claims set status = 'submitted', submitted_at = now(),
         reviewed_by = null, reviewed_at = null, review_comment = null, auto_approved = false
   where id = p_claim_id;
  insert into public.claim_events (claim_id, actor_id, from_status, to_status)
  values (p_claim_id, auth.uid(), 'draft', 'submitted');

  select total_amount into tot from public.claims where id = p_claim_id;
  if o.auto_approve_limit > 0 and tot <= o.auto_approve_limit then
    update public.claims set status = 'approved', reviewed_at = now(), reviewed_by = null,
           review_comment = 'Auto-approved: within the organisation limit', auto_approved = true
     where id = p_claim_id;
    insert into public.claim_events (claim_id, actor_id, from_status, to_status, comment)
    values (p_claim_id, null, 'submitted', 'approved', 'Auto-approved');
  end if;
end $$;
