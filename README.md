# Pluto

Internal reimbursement tool. Employees submit expenses with receipts, approvers review them, admins keep the ledger.

**Stack:** TanStack Start + React 19, Supabase (auth, Postgres, edge functions), Cloudinary (receipts), Vercel (hosting).

## Roles
One role per account.

| Role | Signs in with | Can do |
| --- | --- | --- |
| employee | `name@orgcode` + password | Submit and track own expenses |
| admin | email + password | Approve claims, manage employees, ledger |
| super_admin | email + password | Everything an admin can, plus create and remove admins |

Admins and employees use separate panels. Employees can never approve anything.

## Document numbers
- **RC** is given when a claim is first submitted online.
- **PRC** is given on approval.
Both are gapless per organisation (`doc_counters`, `next_doc_number`).

## Environment variables (Vercel)
- `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`: Supabase project keys.
- `VITE_ALLOW_REGISTRATION`: leave unset. Set to `true` only to show "Register a new organisation" on the login page.

## Supabase edge function secrets
- `CLOUDINARY_API_SECRET` (required). `CLOUDINARY_API_KEY` is optional (default is baked in).
- Functions: `receipt-media`, `manage-employee`, `manage-admin`. Source in `supabase/functions`. Redeploy after editing.

## Deploy
`main` auto-deploys to Vercel. Work on a branch, open a PR, merge. SQL changes live in `supabase/*.sql` and must be applied to the database separately.

## Everyday operations
- **Add / reset / deactivate an employee:** Admin panel, Employees page. Deactivated users cannot sign in; their claims stay.
- **Add or remove an admin:** super admin only, Admins page.
- **Create a new organisation:** `update app_settings set value='true' where key='allow_org_creation';` register, then set it back to `'false'`.
- **Receipts:** private on Cloudinary, opened through short-lived signed links. Old Supabase-storage receipts still open.

## Before go-live checklist (dashboard only)
1. Supabase, Auth: disable public sign-ups, set minimum password length to 8, enable leaked-password protection (Pro plan).
2. Supabase, Auth: set up custom SMTP and paste the templates from `supabase/email-templates/` (needed for admin "Forgot password" codes).
3. Backups: Supabase Pro daily backups, or a scheduled `pg_dump`.
4. Vercel: use a Pro/commercial plan for company use.
5. Add error monitoring (e.g. Sentry) and delete test data (empty org, test accounts).

## Development
```sh
bun install
bun run dev      # local
bun run test     # vitest
bun run build
```
