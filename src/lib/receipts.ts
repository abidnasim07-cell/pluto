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

export interface UploadOptions {
  /** Called with 0 to 100 while the file is going up. */
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
}

interface CloudinaryResult {
  resource_type?: string;
  public_id?: string;
  format?: string;
  error?: { message?: string };
}

/** Uploads a receipt for an expense and returns the path to store in claim_items.receipt_path. */
export async function uploadReceipt(
  claimId: string,
  itemId: string,
  file: Blob,
  opts: UploadOptions = {},
): Promise<string> {
  const sig = await call<UploadSig>({ action: "sign-upload", claimId, itemId });
  const form = new FormData();
  form.append("file", file);
  form.append("api_key", sig.apiKey);
  form.append("timestamp", String(sig.timestamp));
  form.append("signature", sig.signature);
  form.append("public_id", sig.public_id);
  form.append("type", sig.type);
  form.append("overwrite", sig.overwrite);

  // XMLHttpRequest, not fetch: it is the one that reports how much of the file has gone up.
  const json = await new Promise<CloudinaryResult>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `https://api.cloudinary.com/v1_1/${sig.cloud}/auto/upload`);
    xhr.upload.onprogress = (e) => {
      // held at 99 until Cloudinary confirms, so 100 always means finished
      if (e.lengthComputable)
        opts.onProgress?.(Math.min(99, Math.round((e.loaded / e.total) * 100)));
    };
    xhr.onload = () => {
      let body: CloudinaryResult = {};
      try {
        body = JSON.parse(xhr.responseText) as CloudinaryResult;
      } catch {
        /* not JSON */
      }
      if (xhr.status >= 200 && xhr.status < 300 && body.public_id) resolve(body);
      else reject(new Error(body.error?.message ?? "Could not upload the receipt"));
    };
    xhr.onerror = () =>
      reject(new Error("Upload failed. Check your internet connection and try again."));
    xhr.onabort = () => reject(new DOMException("Upload cancelled", "AbortError"));
    if (opts.signal) {
      if (opts.signal.aborted) return reject(new DOMException("Upload cancelled", "AbortError"));
      opts.signal.addEventListener("abort", () => xhr.abort(), { once: true });
    }
    xhr.send(form);
  });
  opts.onProgress?.(100);
  const format = json.format ?? (file.type === "application/pdf" ? "pdf" : "jpg");
  return `${CLD}${json.resource_type}:${json.public_id}.${format}`;
}

/** PDF receipts on Cloudinary can't be linked to directly (the account blocks PDF delivery),
 * so their bytes come through the receipt-media function instead. */
export const isCloudinaryPdf = (p: string) => isCloudinaryPath(p) && /\.pdf$/i.test(p);

const MIME: Record<string, string> = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  heic: "image/heic",
};
export const mimeOf = (path: string) =>
  MIME[(/\.([a-z0-9]+)$/i.exec(path)?.[1] ?? "").toLowerCase()] ?? "application/octet-stream";

/** Downloads one Cloudinary receipt through the receipt-media function. */
export async function fetchReceiptFile(claimId: string, path: string): Promise<Blob> {
  const { data, error } = await db.functions.invoke("receipt-media", {
    body: { action: "file", claimId, path },
  });
  if (error) {
    let msg = error.message;
    try {
      const ctx = (error as { context?: Response }).context;
      const j = ctx ? ((await ctx.json()) as { error?: string }) : null;
      if (j?.error) msg = j.error;
    } catch {
      /* keep the generic message */
    }
    throw new Error(msg || "Could not open the receipt");
  }
  if (!(data instanceof Blob)) throw new Error("Could not open the receipt");
  return new Blob([data], { type: mimeOf(path) });
}

/** Opens a receipt in a new tab. Older receipts saved in Supabase storage still open. */
export async function openReceipt(claimId: string, path: string): Promise<void> {
  // Open the tab now, while the click still counts, so popup blockers leave it alone.
  const win = window.open("", "_blank");
  try {
    let url: string;
    if (isCloudinaryPdf(path)) {
      url = URL.createObjectURL(await fetchReceiptFile(claimId, path));
      setTimeout(() => URL.revokeObjectURL(url), 5 * 60_000);
    } else if (isCloudinaryPath(path)) {
      url = (await call<{ url: string }>({ action: "sign-url", claimId, path })).url;
    } else {
      const { data, error } = await db.storage.from("receipts").createSignedUrl(path, 300);
      if (error || !data) throw new Error("Could not open the receipt");
      url = data.signedUrl;
    }
    if (win) {
      win.opener = null;
      win.location.href = url;
    } else {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  } catch (e) {
    win?.close();
    throw e;
  }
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
