-- Delete expense categories without losing history (Dec 10 2026).
-- A "deleted" category is archived: it disappears from the Categories page and every picker, but
-- claims, vendor payments, the ledger and reports that already use it keep showing its name.
-- Adding a category again with the same name brings the archived one back.

alter table public.expense_categories add column if not exists deleted_at timestamptz;
comment on column public.expense_categories.deleted_at is
  'Set when an admin deletes the category. Hidden everywhere, kept for history.';

create or replace function public.delete_category(p_category uuid)
returns void
language plpgsql
security definer
set search_path to ''
as $$
begin
  perform public.require_right('setup');
  update public.expense_categories
     set deleted_at = now(), is_active = false
   where id = p_category and org_id = public.current_org_id() and deleted_at is null;
  if not found then raise exception 'Category not found'; end if;
end $$;

create or replace function public.restore_category(p_category uuid)
returns void
language plpgsql
security definer
set search_path to ''
as $$
begin
  perform public.require_right('setup');
  update public.expense_categories
     set deleted_at = null, is_active = true
   where id = p_category and org_id = public.current_org_id() and deleted_at is not null;
  if not found then raise exception 'Category not found'; end if;
end $$;

revoke all on function public.delete_category(uuid) from public, anon;
revoke all on function public.restore_category(uuid) from public, anon;
grant execute on function public.delete_category(uuid) to authenticated;
grant execute on function public.restore_category(uuid) to authenticated;
