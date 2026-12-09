-- Vendor payments: money the office pays straight to a vendor (not to a user, not against a claim).
-- Applied as migration `vendor_payments` through the Supabase MCP. Kept here for reference.
-- Numbered VP-0001... per organisation via next_doc_number(org, 'vp'). Append-only: no update or
-- delete policy and no grant, so rows can only be added through record_vendor_payment.
-- Reports show it as "Direct spend"; it never touches any user's claimed, approved, paid or due.

alter table public.doc_counters drop constraint doc_counters_doc_check;
alter table public.doc_counters add constraint doc_counters_doc_check
  check (doc = any (array['rc'::text, 'prc'::text, 'jv'::text, 'vp'::text]));

create table public.vendor_payments (
  id uuid primary key default gen_random_uuid(),
  payment_number bigint not null,
  org_id uuid not null references public.organizations(id) on delete cascade,
  payee text not null check (length(btrim(payee)) between 1 and 200),
  paid_on date not null default current_date,
  amount numeric(12,2) not null check (amount > 0),
  category_id uuid references public.expense_categories(id),
  reference text,
  note text,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  unique (org_id, payment_number)
);
create index vendor_payments_org_idx on public.vendor_payments (org_id, paid_on);
create index vendor_payments_category_idx on public.vendor_payments (category_id);
create index vendor_payments_created_by_idx on public.vendor_payments (created_by);

alter table public.vendor_payments enable row level security;
revoke all on public.vendor_payments from anon, authenticated;
grant select on public.vendor_payments to authenticated;

-- Only admins (and super admins) of the organisation can see vendor payments.
create policy "vendor payments: org admin reads" on public.vendor_payments
  for select to authenticated
  using (org_id = public.current_org_id() and public.has_role((select auth.uid()), 'admin'));

create or replace function public.record_vendor_payment(
  p_payee text,
  p_amount numeric,
  p_on date default current_date,
  p_category uuid default null,
  p_reference text default null,
  p_note text default null
) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  org uuid := public.current_org_id();
  amt numeric(12,2) := round(coalesce(p_amount, 0), 2);
  payee text := btrim(coalesce(p_payee, ''));
  n bigint;
begin
  if not public.has_role(auth.uid(), 'admin') then raise exception 'Not allowed'; end if;
  if org is null then raise exception 'Not allowed'; end if;
  if payee = '' then raise exception 'Enter who was paid'; end if;
  if length(payee) > 200 then raise exception 'Payee name is too long'; end if;
  if amt <= 0 then raise exception 'Enter an amount greater than zero'; end if;
  if p_category is not null
     and not exists (select 1 from public.expense_categories where id = p_category and org_id = org) then
    raise exception 'Category not found';
  end if;

  n := public.next_doc_number(org, 'vp');
  insert into public.vendor_payments
    (payment_number, org_id, payee, paid_on, amount, category_id, reference, note, created_by)
  values
    (n, org, payee, coalesce(p_on, current_date), amt, p_category,
     nullif(btrim(p_reference), ''), nullif(btrim(p_note), ''), auth.uid());
  return n;
end $$;
revoke execute on function public.record_vendor_payment(text, numeric, date, uuid, text, text) from public, anon;
grant execute on function public.record_vendor_payment(text, numeric, date, uuid, text, text) to authenticated;
