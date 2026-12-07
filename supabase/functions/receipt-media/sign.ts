// Pure Cloudinary signing helpers (no Deno APIs, so they can be unit tested).

export async function sha1Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(input));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Signature for Upload/Admin API calls: params sorted, joined as k=v&k=v, secret appended. */
export async function signParams(
  params: Record<string, string | number | boolean>,
  secret: string,
): Promise<string> {
  const toSign = Object.keys(params)
    .filter((k) => params[k] !== "" && params[k] !== undefined)
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join("&");
  return sha1Hex(toSign + secret);
}

export interface ReceiptRef {
  resourceType: string;
  publicId: string;
  format: string;
}

/** Parses "cld:<resource_type>:<public_id>.<format>", or null for anything else. */
export function parseReceiptPath(path: string): ReceiptRef | null {
  const m = /^cld:(image|raw|video):(.+)\.([a-z0-9]+)$/i.exec(path);
  if (!m) return null;
  return { resourceType: m[1]!, publicId: m[2]!, format: m[3]!.toLowerCase() };
}

/** Signed delivery URL for an `authenticated` asset. */
export async function signedDeliveryUrl(
  cloud: string,
  ref: ReceiptRef,
  secret: string,
): Promise<string> {
  const file = `${ref.publicId}.${ref.format}`;
  const digest = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(file + secret));
  const b64 = btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
  const sig = `s--${b64.slice(0, 8)}--`;
  return `https://res.cloudinary.com/${cloud}/${ref.resourceType}/authenticated/${sig}/${file}`;
}

/** Every receipt of a claim lives under this prefix; used to stop cross-claim access. */
export function claimPrefix(claimId: string): string {
  return `pluto/receipts/${claimId}/`;
}
