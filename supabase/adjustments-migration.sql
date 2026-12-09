-- User to user adjustment (adjustment). Applied as migrations `user_adjustments_jv` and `doc_counters_allow_jv`.
-- "from_user paid to_user amount". Ledger: from_user is debited, to_user is credited. Reports never read it.
-- Append-only (no edit or delete). Numbered ADJ-0001... per organisation via next_doc_number(org, 'jv').
alter table public.doc_counters drop constraint doc_counters_doc_check;
alter table public.doc_counters add constraint doc_counters_doc_check
  check (doc = any (array['rc'::text, 'prc'::text, 'jv'::text]));
-- table user_adjustments + policy "adjustments: read own or org admin" + function
-- record_user_adjustment(p_from, p_to, p_amount, p_on, p_note): see the migration in Supabase for the full text.
