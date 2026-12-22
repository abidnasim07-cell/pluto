-- Organisation setting: may users enter expenses dated after today? Off by default.
-- The organisation admin switches it on or off (Organisation, Expense policies). While it is off the
-- database refuses a future expense date exactly as before; the old fixed CHECK is replaced by a
-- trigger because a CHECK cannot look at the organisation's setting.

alter table public.organizations
  add column if not exists allow_future_dates boolean not null default false;
grant select (allow_future_dates) on public.organizations to authenticated;

create or replace function public.set_allow_future_dates(p_allow boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_right('setup');
  if p_allow is null then raise exception 'Choose on or off'; end if;
  update public.organizations set allow_future_dates = p_allow where id = public.current_org_id();
end $$;
revoke all on function public.set_allow_future_dates(boolean) from public, anon;
grant execute on function public.set_allow_future_dates(boolean) to authenticated;

-- A line keeps its date when it is only edited: the rule applies when a line is added or its date
-- is changed, so turning the setting off never blocks edits to lines already dated in the future.
create or replace function public.claim_items_date_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.expense_date > public.local_today()
     and (tg_op = 'INSERT' or new.expense_date is distinct from old.expense_date)
     and not coalesce((select o.allow_future_dates
                         from public.claims c join public.organizations o on o.id = c.org_id
                        where c.id = new.claim_id), false) then
    raise exception 'The expense date can''t be in the future (dates follow India time).'
      using errcode = 'check_violation', constraint = 'claim_items_expense_date_check';
  end if;
  return new;
end $$;
revoke all on function public.claim_items_date_guard() from public, anon, authenticated;

alter table public.claim_items drop constraint if exists claim_items_expense_date_check;
drop trigger if exists claim_items_date_guard on public.claim_items;
create trigger claim_items_date_guard
  before insert or update of expense_date on public.claim_items
  for each row execute function public.claim_items_date_guard();
