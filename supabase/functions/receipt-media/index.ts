// Receipt storage on Cloudinary. The API secret never leaves this function.
// Actions (POST JSON): sign-upload, sign-url, sign-urls, file, delete. The caller must be signed in and
// allowed to edit (upload, delete) or view (open) the claim.
import { createClient } from "npm:@supabase/supabase-js@2";

import {
  claimPrefix,
  downloadApiUrl,
  parseReceiptPath,
  signParams,
  signedDeliveryUrl,
} from "./sign.ts";

const CLOUD = "lbzypv49";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);

  const secret = Deno.env
    .get("CLOUDINARY_API_SECRET")
    ?.trim()
    .replace(/^["']|["']$/g, "");
  const API_KEY = (Deno.env.get("CLOUDINARY_API_KEY") ?? "721769732557792").trim();
  if (!secret) return reply({ error: "Receipt storage is not configured yet" }, 503);

  const auth = req.headers.get("Authorization") ?? "";
  const caller = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: auth } },
  });
  const { data: u } = await caller.auth.getUser();
  if (!u.user) return reply({ error: "Not signed in" }, 401);

  let body: {
    action?: string;
    claimId?: string;
    itemId?: string;
    paths?: string[];
    path?: string;
    items?: Array<{ id?: string; claimId?: string; path?: string }>;
  };
  try {
    body = await req.json();
  } catch {
    return reply({ error: "Invalid request" }, 400);
  }
  const claimId = body.claimId ?? "";
  if (body.action !== "check" && body.action !== "sign-urls" && !UUID.test(claimId))
    return reply({ error: "Invalid claim" }, 400);

  // Submitting a draft splits it into one claim per expense, so a receipt can sit under the
  // folder of the draft it was uploaded to. It belongs to the claim if it is in the claim's folder
  // or is the saved receipt of one of that claim's own items (read with the caller's rights).
  const ownsReceipt = async (cid: string, path: string, publicId: string) => {
    if (publicId.startsWith(claimPrefix(cid))) return true;
    const { data } = await caller
      .from("claim_items")
      .select("id")
      .eq("claim_id", cid)
      .eq("receipt_path", path)
      .limit(1);
    return (data?.length ?? 0) > 0;
  };

  // Receipts module: many links at once, for an admin with the "Receipts and print" right.
  if (body.action === "sign-urls") {
    const items = (body.items ?? []).slice(0, 100);
    const { data: ok } = await caller.rpc("has_right", { _user_id: u.user.id, _right: "receipts" });
    if (ok !== true) return reply({ error: "You don't have the Receipts and print right" }, 403);
    const canView = new Map<string, boolean>();
    const urls: Record<string, string> = {};
    for (const it of items) {
      const cid = it.claimId ?? "";
      if (!UUID.test(cid) || !UUID.test(it.id ?? "")) continue;
      if (!canView.has(cid)) {
        const { data, error } = await caller.rpc("can_view_claim", { _claim_id: cid });
        canView.set(cid, !error && data === true);
      }
      if (!canView.get(cid)) continue;
      const ref = parseReceiptPath(it.path ?? "");
      if (!ref || !(await ownsReceipt(cid, it.path ?? "", ref.publicId))) continue;
      urls[it.id!] = await signedDeliveryUrl(CLOUD, ref, secret);
    }
    return reply({ urls });
  }

  const allowed = async (fn: "can_edit_claim" | "can_view_claim") => {
    const { data, error } = await caller.rpc(fn, { _claim_id: claimId });
    return !error && data === true;
  };
  if (body.action === "check") {
    // Safe diagnostics: lengths only, never the secret itself.
    const raw = Deno.env.get("CLOUDINARY_API_SECRET") ?? "";
    return reply({
      secretLength: secret.length,
      rawLength: raw.length,
      apiKeyEnding: API_KEY.slice(-4),
    });
  }

  if (body.action === "sign-upload") {
    if (!UUID.test(body.itemId ?? "")) return reply({ error: "Invalid item" }, 400);
    if (!(await allowed("can_edit_claim"))) return reply({ error: "Not allowed" }, 403);
    const params = {
      overwrite: "true",
      public_id: `${claimPrefix(claimId)}${body.itemId}`,
      timestamp: Math.floor(Date.now() / 1000),
      type: "authenticated",
    };
    const signature = await signParams(params, secret);
    return reply({ cloud: CLOUD, apiKey: API_KEY, signature, ...params });
  }

  if (body.action === "sign-url") {
    const ref = parseReceiptPath(body.path ?? "");
    if (!ref || !(await ownsReceipt(claimId, body.path ?? "", ref.publicId))) {
      return reply({ error: "Invalid receipt" }, 400);
    }
    if (!(await allowed("can_view_claim"))) return reply({ error: "Not allowed" }, 403);
    return reply({ url: await signedDeliveryUrl(CLOUD, ref, secret) });
  }

  // The receipt's bytes, fetched here. PDFs come this way because Cloudinary blocks direct PDF
  // delivery on accounts without "Allow delivery of PDF and ZIP files".
  if (body.action === "file") {
    const ref = parseReceiptPath(body.path ?? "");
    if (!ref || !(await ownsReceipt(claimId, body.path ?? "", ref.publicId))) {
      return reply({ error: "Invalid receipt" }, 400);
    }
    if (!(await allowed("can_view_claim"))) return reply({ error: "Not allowed" }, 403);
    const tried: number[] = [];
    for (const url of [
      await signedDeliveryUrl(CLOUD, ref, secret),
      await downloadApiUrl(CLOUD, ref, API_KEY, secret),
    ]) {
      const res = await fetch(url);
      if (res.ok) {
        return new Response(res.body, {
          headers: { ...cors, "Content-Type": "application/octet-stream" },
        });
      }
      tried.push(res.status);
      await res.body?.cancel();
    }
    return reply({ error: `Cloudinary refused the receipt (${tried.join(", ")})` }, 502);
  }

  if (body.action === "delete") {
    if (!(await allowed("can_edit_claim"))) return reply({ error: "Not allowed" }, 403);
    let removed = 0;
    for (const p of body.paths ?? []) {
      const ref = parseReceiptPath(p);
      if (!ref || !(await ownsReceipt(claimId, p, ref.publicId))) continue;
      const params = {
        invalidate: "true",
        public_id: ref.publicId,
        timestamp: Math.floor(Date.now() / 1000),
        type: "authenticated",
      };
      const form = new URLSearchParams({
        ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])),
        api_key: API_KEY,
        signature: await signParams(params, secret),
      });
      const res = await fetch(
        `https://api.cloudinary.com/v1_1/${CLOUD}/${ref.resourceType}/destroy`,
        { method: "POST", body: form },
      );
      if (res.ok) removed += 1;
    }
    return reply({ removed });
  }

  return reply({ error: "Unknown action" }, 400);
});
