-- Delete expense categories without losing history (Dec 10 2026).
-- An archived category disappears from every picker but stays under Archived on the Categories
-- page; claims, vendor payments, the ledger and reports that use it keep showing its name.
-- Adding a category again with the same name brings the archived one back.

alter table public.expense_categories add column if not exists deleted_at timestamptz;
comment on column public.expense_categories.deleted_at is
  'Set when an admin deletes the category. Hidden everywhere, kept for history.';

-- Used by the app since the follow-up (replaces delete_category, which always archived and is
-- kept only so the first version keeps working until it is gone).
-- Dec 10 2026 (person's ask): a category no claim line or vendor payment uses is deleted for
-- real; one that is in use is archived instead (deleted_at set), shown under Archived on the
-- Categories page and restorable. Returns 'deleted' or 'archived'.
create or replace function public.remove_category(p_category uuid)
returns text
language plpgsql
security definer
set search_path to ''
as $$
declare
  org uuid := public.current_org_id();
begin
  perform public.require_right('setup');
  if not exists (select 1 from public.expense_categories where id = p_category and org_id = org) then
    raise exception 'Category not found';
  end if;
  if exists (select 1 from public.claim_items where category_id = p_category)
     or exists (select 1 from public.vendor_payments where category_id = p_category) then
    update public.expense_categories
       set deleted_at = coalesce(deleted_at, now()), is_active = false
     where id = p_category and org_id = org;
    return 'archived';
  end if;
  delete from public.expense_categories where id = p_category and org_id = org;
  return 'deleted';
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

revoke all on function public.remove_category(uuid) from public, anon;
revoke all on function public.restore_category(uuid) from public, anon;
grant execute on function public.remove_category(uuid) to authenticated;
grant execute on function public.restore_category(uuid) to authenticated;
