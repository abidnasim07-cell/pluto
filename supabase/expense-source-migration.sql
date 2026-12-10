-- Source (vendor / platform the spend was made through) on each expense line.
-- Optional free text. Applied via Supabase MCP (Dec 10 2026).
alter table public.claim_items add column if not exists source text;
alter table public.claim_items add constraint claim_items_source_len check (source is null or char_length(source) <= 120);
