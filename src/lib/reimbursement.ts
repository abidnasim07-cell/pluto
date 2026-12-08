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
  amount: number;
  receipt_path: string | null;
  expense_categories?: Pick<Category, "name"> | null;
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

/** Mirrors the checks in the submit_claim() database function so users see problems early. */
export function checkSubmittable(
  items: ClaimItem[],
  threshold: number = RECEIPT_THRESHOLD,
  categories?: Category[],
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

export function errMsg(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (typeof e === "object" && e && "message" in e)
    return String((e as { message: unknown }).message);
  return "Something went wrong";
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
