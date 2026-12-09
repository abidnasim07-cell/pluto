-- Revising an approved claim (admins only).
-- Applied as migration `claim_revisions` through the Supabase MCP. Kept here for reference.
-- A revision changes the approved amount of one or more lines of an approved claim (never above
-- what was claimed; ₹0 allowed, also for the whole claim). It is append-only: the original approval
-- stays as it was, and each revision is one extra ledger line under the claim's same PRC number:
-- a debit when the approved amount went up, a credit when it went down.
-- Posting date = the claim's expense date, submission date = the claim's, approval date = revision.

alter table public.claims add column revised_at timestamptz;

create table public.claim_revisions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  claim_id uuid not null references public.claims(id) on delete cascade,
  -- approved total of the claim before and after this revision
  old_total numeric(12,2) not null check (old_total >= 0),
  new_total numeric(12,2) not null check (new_total >= 0),
  -- [{item_id, description, claimed, old, new, reason}] for every line that changed
  lines jsonb not null,
  comment text,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  check (old_total <> new_total)
);
create index claim_revisions_claim_idx on public.claim_revisions (claim_id, created_at);
create index claim_revisions_org_idx on public.claim_revisions (org_id, created_at);
create index claim_revisions_created_by_idx on public.claim_revisions (created_by);

alter table public.claim_revisions enable row level security;
revoke all on public.claim_revisions from anon, authenticated;
grant select on public.claim_revisions to authenticated;

-- The claim's user and the organisation's approvers and admins can read; nobody can write directly.
create policy "claim revisions: read with the claim" on public.claim_revisions
  for select to authenticated
  using (public.can_view_claim(claim_id));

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
  if c.user_id = auth.uid() then raise exception 'You cannot revise your own claim'; end if;
  if p_changes is null or jsonb_typeof(p_changes) <> 'array' or jsonb_array_length(p_changes) = 0 then
    raise exception 'Change at least one line';
  end if;

  -- Claims approved before partial approval have no line amounts yet: they were approved in full.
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
      'old', cur, 'new', amt, 'reason', why);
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
revoke execute on function public.revise_claim(uuid, jsonb, text) from public, anon;
grant execute on function public.revise_claim(uuid, jsonb, text) to authenticated;
