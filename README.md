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

Admins and employees use separate panels. Users (employees) can never approve anything.

## Money: claimed, approved, paid, due
- A payment never changes a claim. Claims stay `approved`.
- **Reports** are built from the ledger lines (plus claim items for categories and months). They show Claimed, Approved, Paid and Due/Advance overall and per user (Due = approved minus paid; negative is an advance).
- The ledger lists raw entries only (approvals as debits, payments as credits) with no running balance.

## Adjustments
Admin, Adjustments page: "A paid B ₹X" for money passed between users (for example one person was reimbursed for the whole team and shares it out).
It is a real transfer: the payer's Paid goes down and the receiver's Paid goes up by the amount (company total unchanged). It posts two ledger lines (document ADJ-0001...), shows in each user's Payments list and balances, and flows into Reports. Entries cannot be edited or deleted.

## Vendor payments
Admin, search "Vendor payment": money the office pays straight to a vendor (payee, date, amount, category, reference, note), numbered VP-0001... Append-only. It shows in the Ledger as "Vendor payment" (a credit, with its category, no user) and in Reports as a separate **Direct spend** section (total and by category). It never changes any user's Claimed, Approved, Paid or Due. SQL: `supabase/vendor-payments-migration.sql`.

## One expense, one claim
An employee can add many expenses to one draft. On Submit the draft is split: the first expense (oldest expense date) stays in the draft's claim and each other expense moves to a new claim of its own, so every expense is its own card for the approver, with its own RC number, its own auto approval check and its own PRC. The Ledger therefore has one line per expense, with one category. When a draft has more than one expense each claim title gets the expense description added. Claims already submitted are not changed. Receipts stay where they were uploaded; the `receipt-media` function accepts a receipt that is saved on one of the claim's own items. SQL: `supabase/split-claims-migration.sql`.

## Partial approval
An approver can approve a claim waiting for approval for less than claimed, line by line (claim card, Approve). Each line starts approved in full; a lowered line (down to ₹0) needs a reason. If every line is ₹0 the claim must be rejected instead. The cut is final, and the claim stays a normal PRC. The ledger, the user's due and Reports use the approved amount; Claimed keeps what was claimed, and Reports show the difference as **Not approved**. The user sees the claimed and approved amounts and the reason on each line, plus a notice on Home for 30 days. Bulk approve on Approvals always approves in full. Approved claims from before this change have no approved amount, and the app counts them in full. RPC `review_claim_lines(claim, decision, comment, cuts)`; SQL: `supabase/partial-approval-migration.sql`.

## Revising an approved claim
Admins (not on their own claim) can revise an approved claim from its card: "Revise approved amount" changes any line, up to what was claimed or down to ₹0 (also for the whole claim), with a reason for every change. Revisions are append-only (`claim_revisions`). The original approval line in the ledger stays as it was, and each revision adds a **Claim revision** line under the claim's same PRC number: a debit when raised, a credit when lowered. Its posting date is the claim's expense date, its submission date is the claim's, and its approval date is the revision date. Approved and Due in Reports follow these lines, so lowering a claim that has already been paid shows an advance. The user sees a "Revised" badge, the history with reasons, and the Home notice. RPC `revise_claim(claim, changes, comment)`; SQL: `supabase/claim-revisions-migration.sql`.

## Feature switches and admin rights
**Organisation → Developer** (super admin only) turns optional features on or off for the organisation: Partial approval, Claim revisions, Reversals, Adjustments, Vendor payments. All start on (`organizations.disabled_features`). When one is off its buttons are hidden and the database refuses it; posted entries stay in the Ledger and Reports.

**Admins → click an admin** opens their setup, where the super admin ticks their rights: approve, partial approve, revise, reverse, payments (incl. mark paid), adjustments, vendor payments, manage users, categories and organisation, Ledger and Reports. Stored as the rights taken away (`admin_rights.denied`), so admins without a row have every right. The super admin always has all; approvers can approve (and partial approve). Every admin RPC starts with `require_right(right, feature)`, category writes check `has_right`, and the `manage-employee` edge function checks "users". Pages an admin can't use are left out of the menu and search and show why. SQL: `supabase/admin-rights-migration.sql`.

## Receipts and print
**Receipts** (admin menu, needs the "Receipts and print" right) lists every receipt on a non-draft claim with its document no. (PRC/RC), claim no., expense date, user, description, category, claimed and approved amounts and status, with tabs per status, search, user, category and date filters. Per receipt: open, download the original, print. "Whole claim" prints all receipts of that claim. Tick receipts (up to 150) to print them or download one combined PDF or a ZIP. The PDF has a cover sheet per claim (can be turned off) and every page stamped with the document no., line, user, date, amount and description; the ZIP has one folder per document and an index.csv. The claim card has "Print receipts" too. Links come from the `receipt-media` function's `sign-urls` action, which checks the right and that the caller can view each claim; files are built in the browser (pdf-lib, fflate).

## Access codes
Two secret 16-digit codes live in Supabase Vault (`pluto_registration_code`, `pluto_developer_code`), encrypted and readable only by the project owner in the Supabase dashboard. Creating a new organisation needs the registration code (onboarding form); saving the Organisation → Developer switches needs the developer code. Five wrong tries in 15 minutes lock that code for the user for 15 minutes. New organisations start with Partial approval, Claim revisions and Reversals off. SQL: `supabase/access-codes-migration.sql`.

## Reversing a ledger entry
Admins reverse an entry from its document card, never from a ledger row: a PRC number opens the claim card (Reverse approval in the ribbon, Reverse on the newest revision), and PAY, ADJ and VP numbers open a document card with its lines and a Reverse button. Every reversal first shows a warning with what will be posted, the effect on Due (or direct spend), and that it can't be undone; it needs a reason and an "I understand" tick. A reversal posts the exact opposite of the entry (both lines of an adjustment) with the **same posting date, document number and type**. Its Created By, Submission Date and Approval Date are the admin and the time of the reversal. An entry can only be reversed once, and a reversal can't be reversed. Reversing a claim **approval** changes only the ledger: the claim keeps its status and amounts, shows "Approval reversed", no longer counts towards Due, and can't be revised (its revisions must be reversed first). Reversing a **revision** (newest first) also puts the claim's line amounts back. Reversed payments, adjustments and vendor payments stop counting everywhere except the ledger. The Ledger column "Approved by" is now **Created by** (the approver for claims, otherwise who posted it). A guard trigger lets users change only the title and description of their own draft claims. SQL: `supabase/ledger-reversals-migration.sql`.

## Document numbers
- **RC** is given when a claim is first submitted online.
- **PRC** is given on approval.
Both are gapless per organisation (`doc_counters`, `next_doc_number`).

## Environment variables (Vercel)
- `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`: Supabase project keys.

## Supabase edge function secrets
- `CLOUDINARY_API_SECRET` (required). `CLOUDINARY_API_KEY` is optional (default is baked in).
- Functions: `receipt-media`, `manage-employee`, `manage-admin`. Source in `supabase/functions`. Redeploy after editing.

## Deploy
`main` auto-deploys to Vercel. Work on a branch, open a PR, merge. SQL changes live in `supabase/*.sql` and must be applied to the database separately.

## Everyday operations
- **Add / reset / deactivate an employee:** Admin panel, Employees page. Deactivated users cannot sign in; their claims stay.
- **Add or remove an admin:** super admin only, Admins page.
- **Create a new organisation:** `update app_settings set value='true' where key='allow_org_creation';` use "Create new organisation" (top right of the login page), then set it back to `'false'`.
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

## Installed app (PWA) and receipt capture
- Launch: the manifest uses the brand yellow as background, plus maskable icons and shortcuts (New expense, My claims), so Android shows a native-looking launch screen. The app continues it with an inline animated launch screen (installed app only), which fades out as soon as sign-in is known (`BOOT_CSS` in `src/routes/__root.tsx`). Page changes cross-fade (view transitions), and pull-to-refresh is off in the installed app.
- Receipts on phones: "Snap receipt" opens an in-app camera (`src/components/mobile/camera.tsx`) instead of the phone's camera app, because Android often kills the browser behind the camera app, which loses the photo and restarts the app. If camera permission is refused, it falls back to the phone's camera. The chosen receipt and its finished upload are kept in IndexedDB until the expense is saved (`src/lib/pending-receipt.ts`), and the typed form is kept for a day, so a restart picks up where the user left off. Uploads retry up to 3 times, and again when the phone comes back online.
