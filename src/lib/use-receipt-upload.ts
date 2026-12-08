import { useCallback, useEffect, useRef, useState } from "react";

import { deleteReceipts, uploadReceipt } from "@/lib/receipts";
import { errMsg } from "@/lib/reimbursement";

export type UploadState =
  | { status: "idle" }
  | { status: "uploading"; percent: number }
  | { status: "done"; path: string; claimId: string; itemId: string }
  | { status: "error"; message: string };

/**
 * Uploads a receipt as soon as it is chosen and reports live progress. The expense can only be saved
 * once the state is "done". Choosing another file, or removing it, throws the earlier upload away.
 */
export function useReceiptUpload() {
  const [state, setState] = useState<UploadState>({ status: "idle" });
  const run = useRef(0); // which upload is current; older ones are ignored
  const abort = useRef<AbortController | null>(null);
  const kept = useRef<{ claimId: string; path: string } | null>(null);
  const last = useRef<{ file: Blob; getClaimId: () => Promise<string> } | null>(null);

  const discard = useCallback(() => {
    abort.current?.abort();
    abort.current = null;
    const k = kept.current;
    kept.current = null;
    if (k) void deleteReceipts(k.claimId, [k.path]).catch(() => undefined);
  }, []);

  const start = useCallback(
    async (file: Blob, getClaimId: () => Promise<string>) => {
      discard();
      last.current = { file, getClaimId };
      const id = ++run.current;
      const ctl = new AbortController();
      abort.current = ctl;
      setState({ status: "uploading", percent: 0 });
      try {
        const claimId = await getClaimId();
        const itemId = crypto.randomUUID();
        const path = await uploadReceipt(claimId, itemId, file, {
          signal: ctl.signal,
          onProgress: (percent) => {
            if (run.current === id) setState({ status: "uploading", percent });
          },
        });
        if (run.current !== id) {
          void deleteReceipts(claimId, [path]).catch(() => undefined);
          return;
        }
        kept.current = { claimId, path };
        setState({ status: "done", path, claimId, itemId });
      } catch (e) {
        if (run.current !== id || (e instanceof DOMException && e.name === "AbortError")) return;
        setState({ status: "error", message: errMsg(e) });
      }
    },
    [discard],
  );

  const retry = useCallback(() => {
    const l = last.current;
    if (l) void start(l.file, l.getClaimId);
  }, [start]);

  /** The receipt was removed: stop the upload and delete what already went up. */
  const clear = useCallback(() => {
    run.current += 1;
    discard();
    last.current = null;
    setState({ status: "idle" });
  }, [discard]);

  /** The expense was saved with this receipt: keep it and start over. */
  const release = useCallback(() => {
    run.current += 1;
    abort.current = null;
    kept.current = null;
    last.current = null;
    setState({ status: "idle" });
  }, []);

  // leaving the screen with a receipt that was never saved: stop the upload and delete what went up
  useEffect(() => {
    return () => {
      run.current += 1;
      discard();
    };
  }, [discard]);

  return { state, start, retry, clear, release };
}
