import { beforeEach, describe, expect, it, vi } from "vitest";

const { invoke, refreshSession, signOut } = vi.hoisted(() => ({
  invoke: vi.fn(),
  refreshSession: vi.fn(),
  signOut: vi.fn(),
}));

vi.mock("@/lib/reimbursement", () => ({
  db: { functions: { invoke }, auth: { refreshSession, signOut } },
}));

import { SESSION_ENDED, invokeReceiptMedia } from "./receipts";

/** What supabase-js hands back when the function answers with a non-2xx status. */
const httpError = (status: number, body: unknown) => ({
  data: null,
  error: Object.assign(new Error("Edge Function returned a non-2xx status code"), {
    context: new Response(JSON.stringify(body), { status }),
  }),
});

beforeEach(() => {
  invoke.mockReset();
  refreshSession.mockReset();
  signOut.mockReset();
  signOut.mockResolvedValue({ error: null });
});

describe("invokeReceiptMedia", () => {
  it("returns the function's data", async () => {
    invoke.mockResolvedValueOnce({ data: { cloud: "c" }, error: null });
    await expect(invokeReceiptMedia({ action: "sign-upload" })).resolves.toEqual({ cloud: "c" });
    expect(invoke).toHaveBeenCalledWith("receipt-media", { body: { action: "sign-upload" } });
  });

  it("hands back a file's bytes untouched", async () => {
    const blob = new Blob(["pdf"]);
    invoke.mockResolvedValueOnce({ data: blob, error: null });
    await expect(invokeReceiptMedia({ action: "file" })).resolves.toBe(blob);
  });

  it("throws an error the function reports inside a 200 reply", async () => {
    invoke.mockResolvedValueOnce({ data: { error: "Invalid item" }, error: null });
    await expect(invokeReceiptMedia({})).rejects.toThrow("Invalid item");
  });

  it("shows the server's own message for other failures, not the generic one", async () => {
    invoke.mockResolvedValueOnce(httpError(403, { error: "Not allowed" }));
    await expect(invokeReceiptMedia({})).rejects.toThrow("Not allowed");
    expect(refreshSession).not.toHaveBeenCalled();
    expect(signOut).not.toHaveBeenCalled();
  });

  it("refreshes the session once on a 401 and retries", async () => {
    invoke
      .mockResolvedValueOnce(httpError(401, { error: "Not signed in" }))
      .mockResolvedValueOnce({ data: { ok: true }, error: null });
    refreshSession.mockResolvedValueOnce({ data: {}, error: null });
    await expect(invokeReceiptMedia({})).resolves.toEqual({ ok: true });
    expect(invoke).toHaveBeenCalledTimes(2);
    expect(signOut).not.toHaveBeenCalled();
  });

  it("clears the sign-in on this device when the session is really gone", async () => {
    invoke.mockResolvedValueOnce(httpError(401, { error: "Not signed in" }));
    refreshSession.mockResolvedValueOnce({ data: {}, error: new Error("Session not found") });
    await expect(invokeReceiptMedia({})).rejects.toThrow(SESSION_ENDED);
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("does not retry forever when a refreshed session is still refused", async () => {
    invoke.mockResolvedValue(httpError(401, { error: "Not signed in" }));
    refreshSession.mockResolvedValue({ data: {}, error: null });
    await expect(invokeReceiptMedia({})).rejects.toThrow(SESSION_ENDED);
    expect(invoke).toHaveBeenCalledTimes(2);
    expect(refreshSession).toHaveBeenCalledTimes(1);
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("falls back to a plain message when the reply has no readable body", async () => {
    invoke.mockResolvedValueOnce({
      data: null,
      error: Object.assign(new Error(""), { context: new Response("not json", { status: 500 }) }),
    });
    await expect(invokeReceiptMedia({})).rejects.toThrow("Receipt storage failed");
  });
});
