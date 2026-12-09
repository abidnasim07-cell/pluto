/** What an admin may do. The super admin always has every right; admins start with all of them. */
export type Right =
  | "approve"
  | "partial_approve"
  | "revise"
  | "reverse"
  | "payments"
  | "adjustments"
  | "vendor_payments"
  | "users"
  | "setup"
  | "ledger_reports"
  | "receipts";

/** Optional features the super admin can turn off for the whole organisation. */
export type Feature =
  "partial_approval" | "revisions" | "reversals" | "adjustments" | "vendor_payments";

export const RIGHTS: Array<{ key: Right; label: string; hint: string; feature?: Feature }> = [
  { key: "approve", label: "Approve and reject claims", hint: "Approvals and the claim card" },
  {
    key: "partial_approve",
    label: "Partial approve",
    hint: "Approve a line for less than claimed",
    feature: "partial_approval",
  },
  {
    key: "revise",
    label: "Revise claims",
    hint: "Change the approved amount later",
    feature: "revisions",
  },
  {
    key: "reverse",
    label: "Reverse entries",
    hint: "Post the opposite of a ledger entry",
    feature: "reversals",
  },
  { key: "payments", label: "Record payments", hint: "Pay users and mark claims paid" },
  {
    key: "adjustments",
    label: "Adjustments",
    hint: "Move a balance from one user to another",
    feature: "adjustments",
  },
  {
    key: "vendor_payments",
    label: "Vendor payments",
    hint: "Pay a vendor directly",
    feature: "vendor_payments",
  },
  { key: "users", label: "Manage users", hint: "Add users and reset their passwords" },
  {
    key: "setup",
    label: "Categories and organisation",
    hint: "Categories, policies, name and code",
  },
  { key: "ledger_reports", label: "Ledger and Reports", hint: "Open the Ledger and Reports pages" },
  {
    key: "receipts",
    label: "Receipts and print",
    hint: "See every receipt, print and download them",
  },
];

export const FEATURES: Array<{ key: Feature; label: string; hint: string }> = [
  {
    key: "partial_approval",
    label: "Partial approval",
    hint: "Approvers can approve a line for less than claimed, with a reason.",
  },
  {
    key: "revisions",
    label: "Claim revisions",
    hint: "Admins can change the approved amount of an approved claim later.",
  },
  {
    key: "reversals",
    label: "Reversals",
    hint: "Admins can reverse a ledger entry from its document card.",
  },
  {
    key: "adjustments",
    label: "Adjustments",
    hint: "Admins can move a balance from one user to another.",
  },
  {
    key: "vendor_payments",
    label: "Vendor payments",
    hint: "Admins can record money paid straight to a vendor.",
  },
];

const RIGHT_KEYS = new Set<string>(RIGHTS.map((r) => r.key));

/**
 * Whether someone may use a right: the feature (if any) must be on for the organisation, and the
 * person must hold the right. Mirrors public.has_right / require_right in the database.
 */
export function holdsRight(
  a: { roles: string[]; denied: string[]; disabledFeatures: string[] },
  right: Right,
): boolean {
  const feature = RIGHTS.find((r) => r.key === right)?.feature;
  if (feature && a.disabledFeatures.includes(feature)) return false;
  if (a.roles.includes("super_admin")) return true;
  if (a.roles.includes("admin")) return !a.denied.includes(right);
  if (a.roles.includes("approver")) return right === "approve" || right === "partial_approve";
  return false;
}

/** Keeps only known rights, so an old or odd value never shows as a right. */
export const cleanRights = (xs: string[] | null | undefined): Right[] =>
  (xs ?? []).filter((x): x is Right => RIGHT_KEYS.has(x));
