import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const uploadReceipt = vi.fn();
const deleteReceipts = vi.fn().mockResolvedValue(undefined);
vi.mock("@/lib/receipts", () => ({
  uploadReceipt: (...a: unknown[]) => uploadReceipt(...a),
  deleteReceipts: (...a: unknown[]) => deleteReceipts(...a),
}));

import { useReceiptUpload } from "./use-receipt-upload";
import { clearPendingReceipt, loadPendingReceipt, savePendingReceipt } from "./pending-receipt";

describe("receipt upload", () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    uploadReceipt.mockReset();
  });
  afterEach(() => vi.useRealTimers());

  it("retries a dropped upload and reports it done", async () => {
    uploadReceipt
      .mockRejectedValueOnce(new Error("Upload failed"))
      .mockResolvedValueOnce("cld:image:abc.jpg");
    const done = vi.fn();
    const { result } = renderHook(() => useReceiptUpload());
    act(() => result.current.setOnDone(done));
    await act(async () => {
      void result.current.start(new Blob(["x"]), async () => "claim1");
      await vi.advanceTimersByTimeAsync(2000);
    });
    await waitFor(() => expect(result.current.state.status).toBe("done"));
    expect(uploadReceipt).toHaveBeenCalledTimes(2);
    expect(done).toHaveBeenCalledWith(
      expect.objectContaining({ claimId: "claim1", path: "cld:image:abc.jpg" }),
    );
  });

  it("gives up after three tries and shows the error", async () => {
    uploadReceipt.mockRejectedValue(new Error("Upload failed"));
    const { result } = renderHook(() => useReceiptUpload());
    await act(async () => {
      void result.current.start(new Blob(["x"]), async () => "claim1");
      await vi.advanceTimersByTimeAsync(6000);
    });
    await waitFor(() => expect(result.current.state.status).toBe("error"));
    expect(uploadReceipt).toHaveBeenCalledTimes(3);
  });

  it("takes over an upload finished before a restart", () => {
    const { result } = renderHook(() => useReceiptUpload());
    act(() => result.current.adopt({ claimId: "c", itemId: "i", path: "cld:image:p.jpg" }));
    expect(result.current.state).toEqual({
      status: "done",
      claimId: "c",
      itemId: "i",
      path: "cld:image:p.jpg",
    });
  });
});

describe("pending receipt storage", () => {
  it("works without IndexedDB (never throws, nothing comes back)", async () => {
    await savePendingReceipt({
      blob: new Blob(["x"]),
      name: "a.jpg",
      type: "image/jpeg",
      savedAt: 1,
    });
    expect(await loadPendingReceipt()).toBeNull();
    await clearPendingReceipt();
  });
});
