-- Organisation setting: which expense fields must be filled before a claim can be sent.
-- Any of 'category', 'description' and 'source'; none by default, so nothing changes until an admin
-- switches one on (Organisation, Mandatory fields). submit_claim() refuses a claim that misses one.

alter table public.organizations
  add column if not exists required_fields text[] not null default '{}'
  constraint organizations_required_fields_check
  check (required_fields <@ array['category', 'description', 'source']::text[]);
grant select (required_fields) on public.organizations to authenticated;

create or replace function public.set_required_fields(p_fields text[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_right('setup');
  if p_fields is null or not (p_fields <@ array['category', 'description', 'source']::text[]) then
    raise exception 'Choose from category, description and source';
  end if;
  update public.organizations
     set required_fields = (select coalesce(array_agg(distinct f order by f), '{}') from unnest(p_fields) f)
   where id = public.current_org_id();
end $$;
revoke all on function public.set_required_fields(text[]) from public, anon;
grant execute on function public.set_required_fields(text[]) to authenticated;

-- The first field missing from a draft claim, or null. The apps fill an empty description with the
-- category name (or "Expense"), so a description that only repeats that counts as missing.
create or replace function public.missing_required_field(p_claim_id uuid, p_required text[])
returns text language sql stable security definer set search_path = '' as $$
  select case
           when 'category' = any (p_required) and ci.category_id is null then 'category'
           when 'description' = any (p_required)
                and lower(btrim(coalesce(ci.description, ''))) in ('', 'expense', lower(btrim(coalesce(ec.name, '')))) then 'description'
           when 'source' = any (p_required) and btrim(coalesce(ci.source, '')) = '' then 'source'
         end as field
    from public.claim_items ci left join public.expense_categories ec on ec.id = ci.category_id
   where ci.claim_id = p_claim_id
   order by 1 nulls last
   limit 1
$$;
revoke all on function public.missing_required_field(uuid, text[]) from public, anon, authenticated;

-- Add the check to submit_claim(), right after the "at least one expense" check.
do $patch$
declare
  def text := pg_get_functiondef('public.submit_claim(uuid)'::regprocedure);
  mark text := E'raise exception ''Add at least one expense before submitting'';\n  end if;\n';
begin
  if position('missing_required_field' in def) > 0 then return; end if;
  if position(mark in def) = 0 then raise exception 'submit_claim() is not in the expected form'; end if;
  execute replace(def, mark, mark || $add$
  case public.missing_required_field(p_claim_id, o.required_fields)
    when 'category' then raise exception 'Choose a category for every expense before sending';
    when 'description' then raise exception 'Add a description to every expense before sending';
    when 'source' then raise exception 'Add a source to every expense before sending';
    else null;
  end case;
$add$);
end $patch$;
