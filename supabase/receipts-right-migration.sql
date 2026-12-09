-- "Receipts and print" right (Dec 2026), applied as "receipts_right". Admins without an
-- admin_rights row (or without it denied) hold it; the receipt-media function's sign-urls action
-- checks has_right(uid, 'receipts') and can_view_claim for every claim.
create or replace function public.all_rights()
returns text[] language sql immutable set search_path to '' as $$
  select array['approve', 'partial_approve', 'revise', 'reverse', 'payments', 'adjustments',
               'vendor_payments', 'users', 'setup', 'ledger_reports', 'receipts']
$$;
