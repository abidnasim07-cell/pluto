-- Reimbursement app schema (applied to the Pluto Supabase project via the Supabase MCP).
-- Kept outside supabase/migrations/ because Lovable manages that folder (see AGENTS.md).
-- Roles live in their own table (never on profiles) so users cannot escalate themselves.

create type public.app_role as enum ('employee', 'approver', 'admin');
create type public.claim_status as enum ('draft', 'submitted', 'approved', 'rejected', 'paid');

-- ───────────────────────── tables ─────────────────────────
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  email text,
  department text,
  created_at timestamptz not null default now()
);

create table public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.app_role not null,
  unique (user_id, role)
);

create table public.expense_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.claims (
  id uuid primary key default gen_random_uuid(),
  claim_number bigint generated always as identity,
  user_id uuid not null default auth.uid() references public.profiles(id),
  title text not null check (char_length(title) between 1 and 200),
  description text,
  status public.claim_status not null default 'draft',
  total_amount numeric(12,2) not null default 0,
  currency text not null default 'INR',
  submitted_at timestamptz,
  reviewed_by uuid references public.profiles(id),
  reviewed_at timestamptz,
  review_comment text,
  paid_at timestamptz,
  payment_reference text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index claims_user_idx on public.claims(user_id, created_at desc);
create index claims_status_idx on public.claims(status);

create table public.claim_items (
  id uuid primary key default gen_random_uuid(),
  claim_id uuid not null references public.claims(id) on delete cascade,
  expense_date date not null check (expense_date <= current_date),
  category_id uuid references public.expense_categories(id),
  description text not null check (char_length(description) between 1 and 500),
  amount numeric(12,2) not null check (amount > 0 and amount < 10000000),
  receipt_path text,
  created_at timestamptz not null default now()
);
create index claim_items_claim_idx on public.claim_items(claim_id);

create table public.claim_events (
  id uuid primary key default gen_random_uuid(),
  claim_id uuid not null references public.claims(id) on delete cascade,
  actor_id uuid references public.profiles(id),
  from_status public.claim_status,
  to_status public.claim_status not null,
  comment text,
  created_at timestamptz not null default now()
);
create index claim_events_claim_idx on public.claim_events(claim_id, created_at);

-- ───────────────────────── helpers ─────────────────────────
create function public.has_role(_user_id uuid, _role public.app_role)
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.user_roles where user_id = _user_id and role = _role) $$;

create function public.is_approver(_user_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.user_roles where user_id = _user_id and role in ('approver','admin')) $$;

create function public.can_view_claim(_claim_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.claims c
    where c.id = _claim_id and (c.user_id = auth.uid() or public.is_approver(auth.uid()))
  )
$$;

create function public.can_edit_claim(_claim_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.claims c
    where c.id = _claim_id and c.user_id = auth.uid() and c.status = 'draft'
  )
$$;

create function public.touch_updated_at()
returns trigger language plpgsql set search_path = ''
as $$ begin new.updated_at = now(); return new; end $$;

create trigger claims_touch before update on public.claims
  for each row execute function public.touch_updated_at();

-- keep claims.total_amount in sync with its items
create function public.recompute_claim_total()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare cid uuid := coalesce(new.claim_id, old.claim_id);
begin
  update public.claims
     set total_amount = coalesce((select sum(amount) from public.claim_items where claim_id = cid), 0)
   where id = cid;
  return null;
end $$;

create trigger claim_items_total after insert or update or delete on public.claim_items
  for each row execute function public.recompute_claim_total();

-- new signup → profile + employee role; the very first user also becomes admin
create function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)));
  insert into public.user_roles (user_id, role) values (new.id, 'employee');
  if not exists (select 1 from public.user_roles where role = 'admin') then
    insert into public.user_roles (user_id, role) values (new.id, 'admin');
  end if;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ───────────────────────── workflow RPCs ─────────────────────────
-- Status changes only happen through these functions; users cannot UPDATE status directly.

create function public.submit_claim(p_claim_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare c public.claims;
begin
  select * into c from public.claims where id = p_claim_id for update;
  if not found or c.user_id <> auth.uid() then raise exception 'Claim not found'; end if;
  if c.status <> 'draft' then raise exception 'Only draft claims can be submitted'; end if;
  if not exists (select 1 from public.claim_items where claim_id = p_claim_id) then
    raise exception 'Add at least one expense before submitting';
  end if;
  if exists (select 1 from public.claim_items where claim_id = p_claim_id and amount >= 500 and receipt_path is null) then
    raise exception 'A receipt is required for every expense of 500 or more';
  end if;
  update public.claims set status = 'submitted', submitted_at = now(),
         reviewed_by = null, reviewed_at = null, review_comment = null
   where id = p_claim_id;
  insert into public.claim_events (claim_id, actor_id, from_status, to_status)
  values (p_claim_id, auth.uid(), 'draft', 'submitted');
end $$;

create function public.reopen_claim(p_claim_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare c public.claims;
begin
  select * into c from public.claims where id = p_claim_id for update;
  if not found or c.user_id <> auth.uid() then raise exception 'Claim not found'; end if;
  if c.status not in ('submitted', 'rejected') then
    raise exception 'Only submitted or rejected claims can be moved back to draft';
  end if;
  update public.claims set status = 'draft' where id = p_claim_id;
  insert into public.claim_events (claim_id, actor_id, from_status, to_status, comment)
  values (p_claim_id, auth.uid(), c.status, 'draft',
          case when c.status = 'submitted' then 'Withdrawn by claimant' else 'Reopened for changes' end);
end $$;

create function public.review_claim(p_claim_id uuid, p_decision text, p_comment text default null)
returns void language plpgsql security definer set search_path = ''
as $$
declare c public.claims; new_status public.claim_status;
begin
  if not public.is_approver(auth.uid()) then raise exception 'Not allowed'; end if;
  if p_decision not in ('approved', 'rejected') then raise exception 'Decision must be approved or rejected'; end if;
  select * into c from public.claims where id = p_claim_id for update;
  if not found then raise exception 'Claim not found'; end if;
  if c.status <> 'submitted' then raise exception 'Claim is not awaiting review'; end if;
  if c.user_id = auth.uid() then raise exception 'You cannot review your own claim'; end if;
  if p_decision = 'rejected' and coalesce(btrim(p_comment), '') = '' then
    raise exception 'A comment is required when rejecting';
  end if;
  new_status := p_decision::public.claim_status;
  update public.claims set status = new_status, reviewed_by = auth.uid(),
         reviewed_at = now(), review_comment = nullif(btrim(p_comment), '')
   where id = p_claim_id;
  insert into public.claim_events (claim_id, actor_id, from_status, to_status, comment)
  values (p_claim_id, auth.uid(), 'submitted', new_status, nullif(btrim(p_comment), ''));
end $$;

create function public.mark_claim_paid(p_claim_id uuid, p_reference text default null)
returns void language plpgsql security definer set search_path = ''
as $$
declare c public.claims;
begin
  if not public.has_role(auth.uid(), 'admin') then raise exception 'Not allowed'; end if;
  select * into c from public.claims where id = p_claim_id for update;
  if not found then raise exception 'Claim not found'; end if;
  if c.status <> 'approved' then raise exception 'Only approved claims can be marked paid'; end if;
  update public.claims set status = 'paid', paid_at = now(),
         payment_reference = nullif(btrim(p_reference), '')
   where id = p_claim_id;
  insert into public.claim_events (claim_id, actor_id, from_status, to_status, comment)
  values (p_claim_id, auth.uid(), 'approved', 'paid', nullif(btrim(p_reference), ''));
end $$;

-- admin: grant/revoke approver or admin; never lets the last admin be removed
create function public.set_user_role(p_user_id uuid, p_role public.app_role, p_enabled boolean)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.has_role(auth.uid(), 'admin') then raise exception 'Not allowed'; end if;
  if p_role = 'employee' then raise exception 'The employee role cannot be changed'; end if;
  if p_enabled then
    insert into public.user_roles (user_id, role) values (p_user_id, p_role) on conflict do nothing;
  else
    if p_role = 'admin' and (select count(*) from public.user_roles where role = 'admin') <= 1 then
      raise exception 'There must be at least one admin';
    end if;
    delete from public.user_roles where user_id = p_user_id and role = p_role;
  end if;
end $$;

-- function privileges: nothing for anon, authenticated only where needed
revoke all on function public.has_role(uuid, public.app_role) from public, anon;
revoke all on function public.is_approver(uuid) from public, anon;
revoke all on function public.can_view_claim(uuid) from public, anon;
revoke all on function public.can_edit_claim(uuid) from public, anon;
revoke all on function public.touch_updated_at() from public, anon, authenticated;
revoke all on function public.recompute_claim_total() from public, anon, authenticated;
revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.submit_claim(uuid) from public, anon;
revoke all on function public.reopen_claim(uuid) from public, anon;
revoke all on function public.review_claim(uuid, text, text) from public, anon;
revoke all on function public.mark_claim_paid(uuid, text) from public, anon;
revoke all on function public.set_user_role(uuid, public.app_role, boolean) from public, anon;
grant execute on function public.has_role(uuid, public.app_role) to authenticated;
grant execute on function public.is_approver(uuid) to authenticated;
grant execute on function public.can_view_claim(uuid) to authenticated;
grant execute on function public.can_edit_claim(uuid) to authenticated;
grant execute on function public.submit_claim(uuid) to authenticated;
grant execute on function public.reopen_claim(uuid) to authenticated;
grant execute on function public.review_claim(uuid, text, text) to authenticated;
grant execute on function public.mark_claim_paid(uuid, text) to authenticated;
grant execute on function public.set_user_role(uuid, public.app_role, boolean) to authenticated;

-- ───────────────────────── row level security ─────────────────────────
alter table public.profiles enable row level security;
alter table public.user_roles enable row level security;
alter table public.expense_categories enable row level security;
alter table public.claims enable row level security;
alter table public.claim_items enable row level security;
alter table public.claim_events enable row level security;

create policy "profiles: read own or as approver" on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_approver(auth.uid()));
create policy "profiles: update own" on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

create policy "roles: read own or as admin" on public.user_roles for select to authenticated
  using (user_id = auth.uid() or public.has_role(auth.uid(), 'admin'));

create policy "categories: read" on public.expense_categories for select to authenticated using (true);
create policy "categories: admin insert" on public.expense_categories for insert to authenticated
  with check (public.has_role(auth.uid(), 'admin'));
create policy "categories: admin update" on public.expense_categories for update to authenticated
  using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));

create policy "claims: read own or as approver" on public.claims for select to authenticated
  using (user_id = auth.uid() or public.is_approver(auth.uid()));
create policy "claims: insert own draft" on public.claims for insert to authenticated
  with check (user_id = auth.uid() and status = 'draft');
create policy "claims: update own draft" on public.claims for update to authenticated
  using (user_id = auth.uid() and status = 'draft')
  with check (user_id = auth.uid() and status = 'draft');
create policy "claims: delete own draft" on public.claims for delete to authenticated
  using (user_id = auth.uid() and status = 'draft');

create policy "items: read" on public.claim_items for select to authenticated
  using (public.can_view_claim(claim_id));
create policy "items: insert on own draft" on public.claim_items for insert to authenticated
  with check (public.can_edit_claim(claim_id));
create policy "items: update on own draft" on public.claim_items for update to authenticated
  using (public.can_edit_claim(claim_id)) with check (public.can_edit_claim(claim_id));
create policy "items: delete on own draft" on public.claim_items for delete to authenticated
  using (public.can_edit_claim(claim_id));

create policy "events: read" on public.claim_events for select to authenticated
  using (public.can_view_claim(claim_id));

-- ───────────────────────── receipts storage ─────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('receipts', 'receipts', false, 5242880,
        array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do nothing;

-- object path: <user_id>/<claim_id>/<file>
create policy "receipts: owner upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'receipts' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "receipts: owner or approver read" on storage.objects for select to authenticated
  using (bucket_id = 'receipts'
         and ((storage.foldername(name))[1] = auth.uid()::text or public.is_approver(auth.uid())));
create policy "receipts: owner delete" on storage.objects for delete to authenticated
  using (bucket_id = 'receipts' and (storage.foldername(name))[1] = auth.uid()::text);

-- ───────────────────────── seed ─────────────────────────
insert into public.expense_categories (name) values
  ('Travel'), ('Accommodation'), ('Meals'), ('Fuel'), ('Local Transport'),
  ('Communication'), ('Office Supplies'), ('Client Entertainment'), ('Other');
