-- Dates follow India time. The database runs in UTC, so between 00:00 and 05:30 IST plain
-- current_date was still yesterday and "Today" expenses were refused as future dates.
create or replace function public.local_today()
returns date
language sql
stable
set search_path to ''
as $$ select (now() at time zone 'Asia/Kolkata')::date $$;
grant execute on function public.local_today() to authenticated, anon;

alter table public.claim_items drop constraint claim_items_expense_date_check;
alter table public.claim_items
  add constraint claim_items_expense_date_check check (expense_date <= public.local_today());

alter table public.employee_payments alter column paid_on set default public.local_today();
alter table public.user_adjustments alter column adjusted_on set default public.local_today();
alter table public.vendor_payments alter column paid_on set default public.local_today();

-- record_employee_payment, record_user_adjustment and record_vendor_payment default their date
-- to public.local_today() instead of current_date (patched in place).
do $$
declare f record;
begin
  for f in select p.oid from pg_proc p
            where p.pronamespace = 'public'::regnamespace
              and p.proname in ('record_employee_payment', 'record_user_adjustment', 'record_vendor_payment')
  loop
    execute replace(pg_get_functiondef(f.oid), 'current_date', 'public.local_today()');
  end loop;
end $$;
