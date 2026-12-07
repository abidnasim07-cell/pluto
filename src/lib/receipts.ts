import { db } from "@/lib/reimbursement";

/** Receipts live on Cloudinary. A stored path looks like "cld:<resource_type>:<public_id>.<format>". */
const CLD = "cld:";

export const isCloudinaryPath = (p: string) => p.startsWith(CLD);

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await db.functions.invoke("receipt-media", { body });
  if (error) throw new Error(error.message || "Receipt storage failed");
  if (data && typeof data === "object" && "error" in data) {
    throw new Error(String((data as { error: unknown }).error));
  }
  return data as T;
}

interface UploadSig {
  cloud: string;
  apiKey: string;
  signature: string;
  timestamp: number;
  public_id: string;
  type: string;
  overwrite: string;
}

/** Uploads a receipt for an expense and returns the path to store in claim_items.receipt_path. */
export async function uploadReceipt(claimId: string, itemId: string, file: Blob): Promise<string> {
  const sig = await call<UploadSig>({ action: "sign-upload", claimId, itemId });
  const form = new FormData();
  form.append("file", file);
  form.append("api_key", sig.apiKey);
  form.append("timestamp", String(sig.timestamp));
  form.append("signature", sig.signature);
  form.append("public_id", sig.public_id);
  form.append("type", sig.type);
  form.append("overwrite", sig.overwrite);
  const res = await fetch(`https://api.cloudinary.com/v1_1/${sig.cloud}/auto/upload`, {
    method: "POST",
    body: form,
  });
  const json = (await res.json().catch(() => ({}))) as {
    resource_type?: string;
    public_id?: string;
    format?: string;
    error?: { message?: string };
  };
  if (!res.ok || !json.public_id || !json.resource_type) {
    throw new Error(json.error?.message ?? "Could not upload the receipt");
  }
  const format = json.format ?? (file.type === "application/pdf" ? "pdf" : "jpg");
  return `${CLD}${json.resource_type}:${json.public_id}.${format}`;
}

/** Opens a receipt in a new tab. Older receipts saved in Supabase storage still open. */
export async function openReceipt(claimId: string, path: string): Promise<void> {
  let url: string;
  if (isCloudinaryPath(path)) {
    url = (await call<{ url: string }>({ action: "sign-url", claimId, path })).url;
  } else {
    const { data, error } = await db.storage.from("receipts").createSignedUrl(path, 300);
    if (error || !data) throw new Error("Could not open the receipt");
    url = data.signedUrl;
  }
  window.open(url, "_blank", "noopener,noreferrer");
}

/** Removes receipts. Best effort: a failure here must never block deleting the expense. */
export async function deleteReceipts(claimId: string, paths: string[]): Promise<void> {
  const cloud = paths.filter(isCloudinaryPath);
  const legacy = paths.filter((p) => !isCloudinaryPath(p));
  if (cloud.length) {
    await call({ action: "delete", claimId, paths: cloud }).catch(() => undefined);
  }
  if (legacy.length) await db.storage.from("receipts").remove(legacy);
}
