import type { SupabaseClient } from "@supabase/supabase-js";

import { supabase } from "@/integrations/supabase/client";

// The generated Database type has no tables (the schema was added outside Lovable),
// so the app talks to Supabase through an untyped client and the row types below.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const db = supabase as unknown as SupabaseClient<any>;

/** One role per account. Employees are only employees; the rest are admin side accounts. */
export type AppRole = "employee" | "approver" | "admin" | "super_admin";
export type ClaimStatus = "draft" | "submitted" | "approved" | "rejected" | "paid";

export interface Profile {
  id: string;
  full_name: string | null;
  email: string | null;
  department: string | null;
  username?: string | null;
}

export interface Category {
  id: string;
  name: string;
  is_active: boolean;
  /** Overrides the organisation receipt threshold for this category. */
  receipt_threshold?: number | null;
  /** Cap for one expense line in this category. */
  max_amount?: number | null;
  /** Claims with this category are never auto approved. */
  manual_approval?: boolean;
  /** Set when an admin archived it (deleted while in use): hidden from pickers, kept for history. */
  deleted_at?: string | null;
}

export interface Claim {
  id: string;
  /** RC number: given by the server when the claim is submitted, so a draft has none. */
  claim_number: number | null;
  /** PRC number: given when the claim is approved (by hand or automatically). Older claims have none. */
  posted_number?: number | null;
  user_id: string;
  title: string;
  description: string | null;
  status: ClaimStatus;
  total_amount: number;
  /**
   * What was approved: the sum of the lines' approved amounts. Null until the claim is approved.
   * Lower than total_amount when the approver cut some lines (partial approval).
   */
  approved_amount?: number | null;
  /** When an admin last revised the approved amount of this approved claim. */
  revised_at?: string | null;
  /** When an admin reversed this claim's approval in the ledger (the claim itself is unchanged). */
  approval_reversed_at?: string | null;
  currency: string;
  submitted_at: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_comment: string | null;
  auto_approved?: boolean;
  paid_at: string | null;
  payment_reference: string | null;
  created_at: string;
  updated_at: string;
  profiles?: Pick<Profile, "full_name" | "email"> | null;
}

export interface ClaimItem {
  id: string;
  claim_id: string;
  expense_date: string;
  category_id: string | null;
  description: string;
  /** Vendor or platform the spend was made through (optional free text). */
  source?: string | null;
  amount: number;
  /** Approved for this line (null until the claim is approved). Less than amount when cut. */
  approved_amount?: number | null;
  /** Why the line was approved for less than claimed. */
  cut_reason?: string | null;
  receipt_path: string | null;
  expense_categories?: Pick<Category, "name"> | null;
}

/** The amount that counts for a claim: what was approved once approved, otherwise what was claimed. */
export function claimAmount(c: {
  status: ClaimStatus;
  total_amount: number | string;
  approved_amount?: number | string | null;
}): number {
  return (c.status === "approved" || c.status === "paid") && c.approved_amount != null
    ? Number(c.approved_amount)
    : Number(c.total_amount);
}

/** Approved, and its approval was not reversed in the ledger: it counts towards what is due. */
export function countsAsApproved(c: { status: ClaimStatus; approval_reversed_at?: string | null }) {
  return (c.status === "approved" || c.status === "paid") && !c.approval_reversed_at;
}

/**
 * What a claim adds to Approved, the way Reports and the ledger count it: the approved amount
 * after cuts and revisions, and nothing once its approval was reversed. Null for claims that are
 * not approved (awaiting, rejected, draft).
 */
export function netApproved(c: {
  status: ClaimStatus;
  total_amount: number | string;
  approved_amount?: number | string | null;
  approval_reversed_at?: string | null;
}): number | null {
  if (c.status !== "approved" && c.status !== "paid") return null;
  return c.approval_reversed_at ? 0 : claimAmount(c);
}

/**
 * Count and amount of approved (or paid) claims as the ledger holds them: cuts and revisions
 * applied, approvals reversed in the ledger left out.
 */
export function approvedTotals(
  claims: Array<{
    status: ClaimStatus;
    total_amount: number | string;
    approved_amount?: number | string | null;
    approval_reversed_at?: string | null;
  }>,
) {
  const rows = claims.filter(countsAsApproved);
  return {
    count: rows.length,
    amount: sumAmounts(rows.map((c) => ({ amount: netApproved(c) ?? 0 }))),
  };
}

/** True when an approved claim was approved for less than claimed. */
export function isPartlyApproved(c: {
  status: ClaimStatus;
  total_amount: number | string;
  approved_amount?: number | string | null;
}): boolean {
  return (
    (c.status === "approved" || c.status === "paid") &&
    c.approved_amount != null &&
    Math.round(Number(c.approved_amount) * 100) < Math.round(Number(c.total_amount) * 100)
  );
}

/** Approved amount of one line: what was approved, or the claimed amount before approval. */
export function itemApproved(i: {
  amount: number | string;
  approved_amount?: number | string | null;
}) {
  return i.approved_amount != null ? Number(i.approved_amount) : Number(i.amount);
}

/**
 * Claims whose approved amount the user should hear about, newest first: part approved or revised
 * in the last `days` days.
 */
export function recentlyCut<
  T extends {
    status: ClaimStatus;
    total_amount: number | string;
    approved_amount?: number | string | null;
    reviewed_at: string | null;
    revised_at?: string | null;
  },
>(claims: T[], now: Date = new Date(), days = 30): T[] {
  const since = now.getTime() - days * 86_400_000;
  const when = (c: T) =>
    c.revised_at
      ? Date.parse(c.revised_at)
      : isPartlyApproved(c) && c.reviewed_at
        ? Date.parse(c.reviewed_at)
        : NaN;
  return claims
    .filter((c) => (c.status === "approved" || c.status === "paid") && when(c) >= since)
    .sort((a, b) => when(b) - when(a));
}

/** One revision of an approved claim, as stored (append-only). */
export interface ClaimRevision {
  id: string;
  claim_id: string;
  old_total: number;
  new_total: number;
  lines: Array<{
    item_id: string;
    description: string;
    claimed: number;
    old: number;
    new: number;
    reason: string;
  }>;
  comment: string | null;
  created_at: string;
  created_by: string | null;
  /** Set when an admin reversed this revision in the ledger (the lines went back). */
  reversed_at?: string | null;
  profiles?: { full_name: string | null; email: string | null } | null;
}

/**
 * Turns an admin's edits of an approved claim into the changes sent to revise_claim. Each line
 * starts at its current approved amount; a changed line needs a reason and cannot go above what
 * was claimed. ₹0 is allowed, also for the whole claim. The total must change.
 */
export function buildRevision(
  items: Array<{ id: string; amount: number | string; approved_amount?: number | string | null }>,
  edits: Record<string, CutInput | undefined>,
):
  | {
      ok: true;
      changes: Array<{ item_id: string; approved_amount: number; reason: string }>;
      oldTotal: number;
      newTotal: number;
    }
  | { ok: false; error: string; itemId?: string } {
  const changes: Array<{ item_id: string; approved_amount: number; reason: string }> = [];
  let oldP = 0;
  let newP = 0;
  for (const it of items) {
    const claimed = Math.round(Number(it.amount) * 100);
    const cur = Math.round(itemApproved(it) * 100);
    oldP += cur;
    const e = edits[it.id];
    const raw = (e?.approved ?? "").replace(/[₹,\s]/g, "");
    if (raw === "") {
      newP += cur;
      continue;
    }
    if (!/^\d+(\.\d{1,2})?$/.test(raw))
      return { ok: false, error: "Enter a valid approved amount", itemId: it.id };
    const p = Math.round(Number(raw) * 100);
    if (p > claimed)
      return { ok: false, error: "Approved amount cannot be more than claimed", itemId: it.id };
    newP += p;
    if (p === cur) continue;
    const reason = (e?.reason ?? "").trim();
    if (!reason)
      return { ok: false, error: "Give a reason for every line you change", itemId: it.id };
    changes.push({ item_id: it.id, approved_amount: p / 100, reason });
  }
  if (changes.length === 0) return { ok: false, error: "Change at least one line" };
  if (newP === oldP)
    return { ok: false, error: "The changes cancel out: the approved total is the same" };
  return { ok: true, changes, oldTotal: oldP / 100, newTotal: newP / 100 };
}

export interface CutInput {
  /** What the approver typed as the approved amount. Empty means approved in full. */
  approved: string;
  reason: string;
}

/**
 * Turns the approver's per-line edits into the cuts sent to review_claim, checking the same rules
 * as the database: 0 to claimed, a reason for every cut, and something left to approve.
 */
export function buildCuts(
  items: Array<{ id: string; amount: number | string }>,
  edits: Record<string, CutInput | undefined>,
):
  | {
      ok: true;
      cuts: Array<{ item_id: string; approved_amount: number; reason: string }>;
      approvedTotal: number;
      claimedTotal: number;
    }
  | { ok: false; error: string; itemId?: string } {
  const cuts: Array<{ item_id: string; approved_amount: number; reason: string }> = [];
  let approvedP = 0;
  let claimedP = 0;
  for (const it of items) {
    const claimed = Math.round(Number(it.amount) * 100);
    claimedP += claimed;
    const e = edits[it.id];
    const raw = (e?.approved ?? "").replace(/[₹,\s]/g, "");
    if (raw === "") {
      approvedP += claimed;
      continue;
    }
    if (!/^\d+(\.\d{1,2})?$/.test(raw))
      return { ok: false, error: "Enter a valid approved amount", itemId: it.id };
    const p = Math.round(Number(raw) * 100);
    if (p > claimed)
      return { ok: false, error: "Approved amount cannot be more than claimed", itemId: it.id };
    approvedP += p;
    if (p === claimed) continue;
    const reason = (e?.reason ?? "").trim();
    if (!reason)
      return {
        ok: false,
        error: "Give a reason for every line approved for less than claimed",
        itemId: it.id,
      };
    cuts.push({ item_id: it.id, approved_amount: p / 100, reason });
  }
  if (approvedP <= 0)
    return { ok: false, error: "Nothing is left to approve: reject the claim instead" };
  return { ok: true, cuts, approvedTotal: approvedP / 100, claimedTotal: claimedP / 100 };
}

export interface ClaimEvent {
  id: string;
  claim_id: string;
  actor_id: string | null;
  from_status: ClaimStatus | null;
  to_status: ClaimStatus;
  comment: string | null;
  created_at: string;
  profiles?: Pick<Profile, "full_name" | "email"> | null;
}

/** Items at or above this amount must carry a receipt before the claim can be submitted. */
export const RECEIPT_THRESHOLD = 500;
export const MAX_RECEIPT_BYTES = 10 * 1024 * 1024; // Cloudinary accepts up to 10 MB
export const RECEIPT_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"];

export const STATUS_LABEL: Record<ClaimStatus, string> = {
  draft: "Draft",
  submitted: "Awaiting approval",
  approved: "Approved",
  rejected: "Rejected",
  paid: "Paid",
};

/** RC-0001, or "Draft" while the claim has not been submitted yet. */
export function claimRef(claimNumber: number | null | undefined): string {
  return claimNumber ? `RC-${String(claimNumber).padStart(4, "0")}` : "Draft";
}

/** PRC-0001: the posted document, given when a claim is approved. */
export function postedRef(postedNumber: number): string {
  return `PRC-${String(postedNumber).padStart(4, "0")}`;
}

/** The number to show for a claim: PRC once posted, otherwise its RC, otherwise "Draft". */
export function docRef(c: {
  claim_number: number | null | undefined;
  posted_number?: number | null | undefined;
}): string {
  return c.posted_number ? postedRef(c.posted_number) : claimRef(c.claim_number);
}

/** Text to search a claim by: both numbers. */
export function docSearchText(c: {
  claim_number: number | null | undefined;
  posted_number?: number | null | undefined;
}): string {
  return `${claimRef(c.claim_number)} ${c.posted_number ? postedRef(c.posted_number) : ""}`.toLowerCase();
}

const inr = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 2,
});

export function formatINR(amount: number | string | null | undefined): string {
  const n = Number(amount ?? 0);
  return inr.format(Number.isFinite(n) ? n : 0);
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  const d = new Date(value.length === 10 ? `${value}T00:00:00` : value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

/** Date with the time, for audit columns such as submission and approval. */
export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

export function sumAmounts(items: Array<{ amount: number | string }>): number {
  const paise = items.reduce((acc, it) => acc + Math.round(Number(it.amount) * 100), 0);
  return paise / 100;
}

export function needsReceipt(amount: number, threshold: number = RECEIPT_THRESHOLD): boolean {
  return amount >= threshold;
}

export interface SubmitCheck {
  ok: boolean;
  problems: string[];
}

/** Receipt threshold that applies to a category: its own value, else the organisation's. */
export function effectiveThreshold(
  categoryId: string | null | undefined,
  categories: Category[] | undefined,
  orgThreshold: number = RECEIPT_THRESHOLD,
): number {
  const own = categories?.find((c) => c.id === categoryId)?.receipt_threshold;
  return own === null || own === undefined ? orgThreshold : Number(own);
}

/** Cap for one expense in a category, or null when there is none. */
export function categoryCap(
  categoryId: string | null | undefined,
  categories: Category[] | undefined,
): number | null {
  const cap = categories?.find((c) => c.id === categoryId)?.max_amount;
  return cap === null || cap === undefined ? null : Number(cap);
}

/** Fields an organisation can make mandatory (Organisation, Mandatory fields). */
export const REQUIRABLE_FIELDS = ["category", "description", "source"] as const;
export type RequiredField = (typeof REQUIRABLE_FIELDS)[number];

/**
 * The first mandatory field an expense misses, or null. An empty description is saved as the
 * category name (or "Expense"), so a description that only repeats that counts as missing, exactly
 * as missing_required_field() in the database does.
 */
export function missingField(
  item: {
    categoryId?: string | null | undefined;
    description?: string | null | undefined;
    source?: string | null | undefined;
  },
  required: readonly RequiredField[],
  categories?: Category[],
): RequiredField | null {
  const words = (item.description ?? "").trim().toLowerCase();
  const category = categories
    ?.find((c) => c.id === item.categoryId)
    ?.name.trim()
    .toLowerCase();
  if (required.includes("category") && !item.categoryId) return "category";
  if (
    required.includes("description") &&
    (words === "" || words === "expense" || words === category)
  )
    return "description";
  if (required.includes("source") && !(item.source ?? "").trim()) return "source";
  return null;
}

export const MISSING_FIELD_TEXT: Record<RequiredField, string> = {
  category: "Choose a category",
  description: "Add a description",
  source: "Add a source",
};

/** Mirrors the checks in the submit_claim() database function so users see problems early. */
export function checkSubmittable(
  items: ClaimItem[],
  threshold: number = RECEIPT_THRESHOLD,
  categories?: Category[],
  required: readonly RequiredField[] = [],
): SubmitCheck {
  const problems: string[] = [];
  if (items.length === 0) problems.push("Add at least one expense.");
  const missing = items.filter(
    (i) =>
      needsReceipt(Number(i.amount), effectiveThreshold(i.category_id, categories, threshold)) &&
      !i.receipt_path,
  );
  if (missing.length > 0) {
    problems.push(
      `${missing.length} expense${missing.length === 1 ? "" : "s"} need${missing.length === 1 ? "s" : ""} a receipt.`,
    );
  }
  for (const i of items) {
    const cap = categoryCap(i.category_id, categories);
    if (cap !== null && Number(i.amount) > cap) {
      const name = categories?.find((c) => c.id === i.category_id)?.name ?? "This";
      problems.push(`A ${name} expense cannot be more than ${formatINR(cap)}.`);
    }
  }
  for (const i of items) {
    const field = missingField(
      { categoryId: i.category_id, description: i.description, source: i.source },
      required,
      categories,
    );
    if (field) {
      problems.push(
        `${MISSING_FIELD_TEXT[field]} ${field === "category" ? "for" : "to"} every expense.`,
      );
      break;
    }
  }
  return { ok: problems.length === 0, problems };
}

export function validateReceiptFile(file: { size: number; type: string }): string | null {
  if (!RECEIPT_TYPES.includes(file.type))
    return "Receipts must be a JPG, PNG, WebP, HEIC or PDF file.";
  if (file.size > MAX_RECEIPT_BYTES) return "Receipts must be 10 MB or smaller.";
  return null;
}

export function safeFileName(name: string): string {
  const cleaned = name.replace(/[^a-zA-Z0-9._-]+/g, "_").replace(/^_+|_+$/g, "");
  return cleaned.slice(-80) || "receipt";
}

export function personName(
  p: { full_name?: string | null; email?: string | null } | null | undefined,
): string {
  return p?.full_name || p?.email || "Unknown";
}

/** Normalise "1,250.5" / "₹ 1250" style input to a positive number with at most 2 decimals, or null. */
export function parseAmount(input: string): number | null {
  const cleaned = input.replace(/[₹,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return n > 0 && n < 10_000_000 ? n : null;
}

/** Plain words for database rules that can be broken from a form. */
const FRIENDLY_DB_ERRORS: Array<[RegExp, string]> = [
  [/expense_date_check/, "The expense date can't be in the future (dates follow India time)."],
  [
    /violates check constraint/,
    "Some details aren't allowed. Check the dates and amounts and try again.",
  ],
  [
    /violates (foreign key|not-null) constraint/,
    "Something this needs is missing. Refresh and try again.",
  ],
  [/duplicate key value/, "This already exists."],
];

export function errMsg(e: unknown): string {
  const raw =
    e instanceof Error
      ? e.message
      : typeof e === "object" && e && "message" in e
        ? String((e as { message: unknown }).message)
        : "";
  if (!raw) return "Something went wrong";
  return FRIENDLY_DB_ERRORS.find(([re]) => re.test(raw))?.[1] ?? raw;
}

export const APP_NAME = "Pluto";

export type Panel = "employee" | "admin";

/** Where a signed-in person lands: the organisation panel for admins and approvers, otherwise the employee panel. */
export function homePathFor(opts: {
  hasOrg: boolean;
  isApprover: boolean;
}): "/onboarding" | "/admin" | "/app" {
  if (!opts.hasOrg) return "/onboarding";
  return opts.isApprover ? "/admin" : "/app";
}

/** Organisation codes are lower case letters and digits. */
export function normalizeOrgCode(input: string): string {
  return input.replace(/[^a-zA-Z0-9]/g, "").toLowerCase();
}

/** True for an employee login id (name@orgcode): an @ with no dot in the part after it. */
export function isLoginId(input: string): boolean {
  const v = input.trim();
  const at = v.indexOf("@");
  return at > 0 && at < v.length - 1 && !v.slice(at + 1).includes(".");
}

export type LoginKind = "user" | "admin";

/**
 * Which side a login belongs to, or null if it is neither form. Users only ever have a login ID
 * (name@orgcode) and admins only ever an email; manage-employee and manage-admin enforce it. So
 * this needs no lookup, and cannot tell a stranger which accounts exist.
 */
export function loginKind(input: string): LoginKind | null {
  const v = input.trim();
  if (/\s/.test(v)) return null;
  // The stored address behind a login ID is still a user's.
  if (/^[^@]+@[^@]+\.pluto-login\.app$/i.test(v)) return "user";
  if (isLoginId(v)) return "user";
  return /^[^@]+@[^@]+\.[^@.]+$/.test(v) ? "admin" : null;
}
