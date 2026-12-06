-- Payments are made to an employee, not against one claim. Each payment is a credit in the ledger;
-- claims flip to "paid" automatically, oldest approval first, as payments cover them.
-- (applied as migration `employee_wise_payments`)
create table public.employee_payments (
  id uuid primary key default gen_random_uuid(),
  payment_number bigint generated always as identity,
  org_id uuid not null references public.organizations(id) on delete cascade,
  employee_id uuid not null references public.profiles(id),
  amount numeric(12,2) not null check (amount > 0),
  paid_on date not null default current_date,
  reference text,
  note text,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);
create index employee_payments_org_idx on public.employee_payments (org_id, created_at);
create index employee_payments_employee_idx on public.employee_payments (employee_id);

alter table public.employee_payments enable row level security;
revoke all on public.employee_payments from anon, authenticated;
grant select on public.employee_payments to authenticated;
create policy "payments: read own or org admin" on public.employee_payments for select to authenticated
  using (employee_id = auth.uid() or (org_id = public.current_org_id() and public.has_role(auth.uid(), 'admin')));

create function public.record_employee_payment(
  p_employee uuid, p_amount numeric, p_paid_on date default current_date,
  p_reference text default null, p_note text default null)
returns bigint language plpgsql security definer set search_path = ''
as $$
declare
  org uuid := public.current_org_id();
  amt numeric(12,2) := round(coalesce(p_amount, 0), 2);
  approved_total numeric; paid_total numeric; outstanding numeric;
  pay public.employee_payments; c record; cum numeric := 0; ref text := nullif(btrim(p_reference), '');
begin
  if not public.has_role(auth.uid(), 'admin') then raise exception 'Not allowed'; end if;
  if not exists (select 1 from public.profiles where id = p_employee and org_id = org) then
    raise exception 'Employee not found';
  end if;
  if amt <= 0 then raise exception 'Enter an amount greater than zero'; end if;

  perform pg_advisory_xact_lock(hashtext(p_employee::text));
  select coalesce(sum(total_amount), 0) into approved_total
    from public.claims where user_id = p_employee and status in ('approved', 'paid');
  select coalesce(sum(amount), 0) into paid_total
    from public.employee_payments where employee_id = p_employee;
  outstanding := approved_total - paid_total;
  if amt > outstanding then
    raise exception 'Amount is more than the % outstanding for this employee', outstanding;
  end if;

  insert into public.employee_payments (org_id, employee_id, amount, paid_on, reference, note, created_by)
  values (org, p_employee, amt, coalesce(p_paid_on, current_date), ref, nullif(btrim(p_note), ''), auth.uid())
  returning * into pay;

  paid_total := paid_total + amt;
  for c in
    select id, status, total_amount from public.claims
     where user_id = p_employee and status in ('approved', 'paid')
     order by reviewed_at, claim_number
  loop
    cum := cum + c.total_amount;
    exit when cum > paid_total;
    if c.status = 'approved' then
      update public.claims set status = 'paid', paid_at = now(), payment_reference = ref where id = c.id;
      insert into public.claim_events (claim_id, actor_id, from_status, to_status, comment)
      values (c.id, auth.uid(), 'approved', 'paid', 'Payment PAY-' || lpad(pay.payment_number::text, 4, '0'));
    end if;
  end loop;
  return pay.payment_number;
end $$;
revoke all on function public.record_employee_payment(uuid, numeric, date, text, text) from public, anon;
grant execute on function public.record_employee_payment(uuid, numeric, date, text, text) to authenticated;

-- paying one claim at a time is gone
revoke execute on function public.mark_claim_paid(uuid, text) from authenticated;
