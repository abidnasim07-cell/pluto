-- Live Excel connection to the Pluto Ledger.
--
-- Excel (Power Query) cannot sign in the way the app does, so it gets its own read-only key: a long
-- random token that opens ONE thing, the Pluto Ledger of ONE organisation, through the
-- `ledger-export` function. Only a hash of the token is stored here; the token itself is shown once,
-- when it is made. Switch a token off at any time by setting revoked_at.
--
-- To make a token (run it yourself in the Supabase SQL editor, so the token never passes through chat):
--   select public.create_ledger_export_token('<organisation id>', 'Excel on my laptop');
-- To switch one off:
--   update public.ledger_export_tokens set revoked_at = now() where name = 'Excel on my laptop';

create table if not exists public.ledger_export_tokens (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id),
  name text not null,
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);

-- Nobody signed in to the app can read or change tokens; only the export function (service role).
alter table public.ledger_export_tokens enable row level security;
revoke all on public.ledger_export_tokens from anon, authenticated;

create or replace function public.create_ledger_export_token(p_org uuid, p_name text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_token text := 'plx_' || encode(extensions.gen_random_bytes(24), 'hex');
begin
  insert into public.ledger_export_tokens (org_id, name, token_hash)
  values (p_org, p_name, encode(extensions.digest(v_token, 'sha256'), 'hex'));
  return v_token;
end $$;
revoke all on function public.create_ledger_export_token(uuid, text) from public, anon, authenticated, service_role;
