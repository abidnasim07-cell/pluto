import { parseAmount } from "@/lib/reimbursement";

export interface VendorPaymentInput {
  payee: string;
  amount: string;
  /** YYYY-MM-DD */
  paidOn: string;
}

/**
 * Checks the New vendor payment form before it is sent. The database checks the same rules again
 * (record_vendor_payment), this only gives a clear message without a round trip.
 */
export function checkVendorPayment(
  input: VendorPaymentInput,
): { ok: true; payee: string; amount: number } | { ok: false; error: string } {
  const payee = input.payee.trim();
  if (!payee) return { ok: false, error: "Enter who was paid" };
  if (payee.length > 200) return { ok: false, error: "Payee name is too long" };
  const amount = parseAmount(input.amount);
  if (amount === null) return { ok: false, error: "Enter an amount greater than zero" };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.paidOn)) return { ok: false, error: "Enter the date paid" };
  return { ok: true, payee, amount };
}
