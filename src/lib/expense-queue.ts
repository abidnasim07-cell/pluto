import { useEffect, useState, useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { db, safeFileName } from "@/lib/reimbursement";

/** An expense captured on a phone. `id` doubles as the claim item id so a retry can never duplicate it. */
export interface ExpenseInput {
  id: string;
  userId: string;
  amount: number;
  /** YYYY-MM-DD */
  date: string;
  categoryId: string | null;
  description: string;
}

interface QueuedExpense extends ExpenseInput {
  receipt: Blob | null;
  receiptName: string;
  queuedAt: number;
  attempts: number;
}

const DB_NAME = "pluto-offline";
const STORE = "expenses";
const CHANGED = "pluto-queue-changed";
const MAX_ATTEMPTS = 5;

/* ---- tiny IndexedDB wrapper (one object store) ---------------------------------------------- */

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "id" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(
  mode: IDBTransactionMode,
  fn: (s: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const idb = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = fn(idb.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } finally {
    idb.close();
  }
}

const notify = () => window.dispatchEvent(new Event(CHANGED));

async function all(userId: string): Promise<QueuedExpense[]> {
  const rows = await run("readonly", (s) => s.getAll() as IDBRequest<QueuedExpense[]>);
  return rows.filter((r) => r.userId === userId).sort((a, b) => a.queuedAt - b.queuedAt);
}

export async function queueExpense(input: ExpenseInput, file: Blob | null, fileName = "receipt") {
  const row: QueuedExpense = {
    ...input,
    receipt: file,
    receiptName: fileName,
    queuedAt: Date.now(),
    attempts: 0,
  };
  await run("readwrite", (s) => s.put(row));
  notify();
}

export async function queuedCount(userId: string): Promise<number> {
  try {
    return (await all(userId)).length;
  } catch {
    return 0; // IndexedDB unavailable (private mode): nothing can be queued either
  }
}

/** True for "the request never reached the server" errors, which are worth retrying later. */
export function isNetworkError(e: unknown): boolean {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
  const msg =
    e instanceof Error
      ? e.message
      : typeof e === "object" && e && "message" in e
        ? String((e as { message: unknown }).message)
        : "";
  return e instanceof TypeError || /failed to fetch|network|load failed|timed? ?out/i.test(msg);
}

/**
 * Adds an expense to the employee's open draft claim (creating the draft when there is none) and
 * uploads its receipt. Safe to call twice with the same input: the second call is a no-op.
 */
export async function postExpense(
  input: ExpenseInput,
  file: Blob | null,
  fileName = "receipt",
): Promise<{ claimId: string }> {
  const existing = await db
    .from("claims")
    .select("id")
    .eq("user_id", input.userId)
    .eq("status", "draft")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (existing.error) throw existing.error;
  let claimId = (existing.data as { id: string } | null)?.id;
  if (!claimId) {
    const title = `Expenses – ${new Date().toLocaleDateString("en-IN", { month: "short", year: "numeric" })}`;
    const created = await db.from("claims").insert({ title }).select("id").single();
    if (created.error) throw created.error;
    claimId = (created.data as { id: string }).id;
  }

  let receiptPath: string | null = null;
  if (file) {
    receiptPath = `${input.userId}/${claimId}/${input.id}-${safeFileName(fileName)}`;
    const up = await db.storage
      .from("receipts")
      .upload(receiptPath, file, { contentType: file.type, upsert: true });
    if (up.error) throw up.error;
  }
  const ins = await db.from("claim_items").insert({
    id: input.id,
    claim_id: claimId,
    expense_date: input.date,
    category_id: input.categoryId,
    description: input.description,
    amount: input.amount,
    receipt_path: receiptPath,
  });
  // 23505 = this expense was already saved by an earlier attempt
  if (ins.error && ins.error.code !== "23505") {
    if (receiptPath) await db.storage.from("receipts").remove([receiptPath]);
    throw ins.error;
  }
  return { claimId };
}

/** Uploads everything waiting on this phone, oldest first. Returns how many went up. */
export async function flushQueue(userId: string): Promise<number> {
  let sent = 0;
  for (const row of await all(userId)) {
    if (row.attempts >= MAX_ATTEMPTS) continue;
    try {
      const { receipt, receiptName, queuedAt: _q, attempts: _a, ...input } = row;
      await postExpense(input, receipt, receiptName);
      await run("readwrite", (s) => s.delete(row.id));
      sent += 1;
    } catch (e) {
      if (isNetworkError(e)) break; // still offline: try again on the next signal
      await run("readwrite", (s) => s.put({ ...row, attempts: row.attempts + 1 }));
    }
  }
  notify();
  return sent;
}

/** Gives every queued expense another chance (after the attempt limit was reached). */
export async function retryQueue(userId: string): Promise<number> {
  for (const row of await all(userId)) {
    if (row.attempts > 0) await run("readwrite", (s) => s.put({ ...row, attempts: 0 }));
  }
  return flushQueue(userId);
}

/* ---- React hooks ---------------------------------------------------------------------------- */

export function useOnline(): boolean {
  return useSyncExternalStore(
    (cb) => {
      window.addEventListener("online", cb);
      window.addEventListener("offline", cb);
      return () => {
        window.removeEventListener("online", cb);
        window.removeEventListener("offline", cb);
      };
    },
    () => navigator.onLine,
    () => true,
  );
}

export function useQueuedCount(userId: string | null): number {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!userId) return;
    let live = true;
    const refresh = () => void queuedCount(userId).then((c) => live && setN(c));
    refresh();
    window.addEventListener(CHANGED, refresh);
    return () => {
      live = false;
      window.removeEventListener(CHANGED, refresh);
    };
  }, [userId]);
  return n;
}

/** Sends queued expenses whenever the phone comes back online, and re-checks every 30 seconds. */
export function useOfflineSync(userId: string | null) {
  const qc = useQueryClient();
  const online = useOnline();
  useEffect(() => {
    if (!userId || !online) return;
    let busy = false;
    const sync = async () => {
      if (busy) return;
      busy = true;
      try {
        const sent = await flushQueue(userId);
        if (sent > 0) {
          toast.success(`${sent} offline ${sent === 1 ? "expense" : "expenses"} uploaded`);
          void qc.invalidateQueries({ queryKey: ["claims"] });
          void qc.invalidateQueries({ queryKey: ["claim"] });
          void qc.invalidateQueries({ queryKey: ["claim-items"] });
        }
      } finally {
        busy = false;
      }
    };
    void sync();
    const t = window.setInterval(() => void sync(), 30_000);
    return () => window.clearInterval(t);
  }, [userId, online, qc]);
}
