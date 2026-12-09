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
  const onDone = useRef<((u: { claimId: string; itemId: string; path: string }) => void) | null>(
    null,
  );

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
        // Mobile networks drop: try up to 3 times, waiting a little longer each time.
        let path = "";
        for (let attempt = 1; ; attempt++) {
          try {
            path = await uploadReceipt(claimId, itemId, file, {
              signal: ctl.signal,
              onProgress: (percent) => {
                if (run.current === id) setState({ status: "uploading", percent });
              },
            });
            break;
          } catch (e) {
            const aborted = e instanceof DOMException && e.name === "AbortError";
            if (aborted || attempt >= 3 || run.current !== id) throw e;
            await new Promise((r) => setTimeout(r, attempt * 1500));
            if (run.current !== id) return;
          }
        }
        if (run.current !== id) {
          void deleteReceipts(claimId, [path]).catch(() => undefined);
          return;
        }
        kept.current = { claimId, path };
        setState({ status: "done", path, claimId, itemId });
        onDone.current?.({ claimId, itemId, path });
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

  /**
   * A receipt that already went up before the app was restarted: take it over as done, so the
   * expense can be saved without uploading again.
   */
  const adopt = useCallback((u: { claimId: string; itemId: string; path: string }) => {
    run.current += 1;
    kept.current = { claimId: u.claimId, path: u.path };
    setState({ status: "done", ...u });
  }, []);

  /** Called once each upload finishes (used to remember it across restarts). */
  const setOnDone = useCallback(
    (fn: ((u: { claimId: string; itemId: string; path: string }) => void) | null) => {
      onDone.current = fn;
    },
    [],
  );

  // Back online after a failed upload: try again without waiting for a tap.
  useEffect(() => {
    const on = () => {
      if (stateRef.current.status === "error" && last.current) retryRef.current();
    };
    window.addEventListener("online", on);
    return () => window.removeEventListener("online", on);
  }, []);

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

  const stateRef = useRef(state);
  stateRef.current = state;
  const retryRef = useRef(retry);
  retryRef.current = retry;

  return { state, start, retry, clear, release, adopt, setOnDone };
}
