import type { SupabaseClient } from "@supabase/supabase-js";

import { supabase } from "@/integrations/supabase/client";

// The generated Database type has no tables (the schema was added outside Lovable),
// so the app talks to Supabase through an untyped client and the row types below.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const db = supabase as unknown as SupabaseClient<any>;

export type AppRole = "employee" | "approver" | "admin";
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
}

export interface Claim {
  id: string;
  claim_number: number;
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
export const MAX_RECEIPT_BYTES = 5 * 1024 * 1024;
export const RECEIPT_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"];

export const STATUS_LABEL: Record<ClaimStatus, string> = {
  draft: "Draft",
  submitted: "Awaiting approval",
  approved: "Approved",
  rejected: "Rejected",
  paid: "Paid",
};

export function claimRef(claimNumber: number): string {
  return `RC-${String(claimNumber).padStart(4, "0")}`;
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

export function sumAmounts(items: Array<{ amount: number | string }>): number {
  const paise = items.reduce((acc, it) => acc + Math.round(Number(it.amount) * 100), 0);
  return paise / 100;
}

export function needsReceipt(amount: number): boolean {
  return amount >= RECEIPT_THRESHOLD;
}

export interface SubmitCheck {
  ok: boolean;
  problems: string[];
}

/** Mirrors the checks in the submit_claim() database function so users see problems early. */
export function checkSubmittable(items: ClaimItem[]): SubmitCheck {
  const problems: string[] = [];
  if (items.length === 0) problems.push("Add at least one expense.");
  const missing = items.filter((i) => needsReceipt(Number(i.amount)) && !i.receipt_path);
  if (missing.length > 0) {
    problems.push(
      `${missing.length} expense${missing.length === 1 ? "" : "s"} of ${formatINR(RECEIPT_THRESHOLD)} or more need a receipt.`,
    );
  }
  return { ok: problems.length === 0, problems };
}

export function validateReceiptFile(file: { size: number; type: string }): string | null {
  if (!RECEIPT_TYPES.includes(file.type)) return "Receipts must be a JPG, PNG, WebP or PDF file.";
  if (file.size > MAX_RECEIPT_BYTES) return "Receipts must be 5 MB or smaller.";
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

/** Organisation codes are lower case letters and digits, for example "dpsv". */
export function normalizeOrgCode(input: string): string {
  return input.replace(/[^a-zA-Z0-9]/g, "").toLowerCase();
}

/** Domain used for the hidden sign-in email of employees whose accounts an admin creates. */
export const LOGIN_DOMAIN = "pluto-login.app";

/**
 * Employees sign in with "name@orgcode" (for example abid@dpsv). Supabase needs an email, so that
 * becomes "abid@dpsv.pluto-login.app". Anything that already looks like an email is left alone.
 */
export function loginIdToEmail(input: string): string {
  const v = input.trim().toLowerCase();
  const at = v.indexOf("@");
  if (at < 1) return v;
  const domain = v.slice(at + 1);
  if (domain.includes(".")) return v;
  return `${v.slice(0, at)}@${domain}.${LOGIN_DOMAIN}`;
}
