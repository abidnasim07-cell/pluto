import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { Camera, Check, Image as ImageIcon, Loader2, Send, Sparkles, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { useAuth } from "@/lib/auth";
import {
  haptic,
  recentCategories,
  rememberCategory,
  useClaimActions,
  useClaimItems,
} from "@/lib/mobile";
import { useCategories } from "@/lib/queries";
import { ensureDraftClaim } from "@/lib/expenses";
import { prepareReceipt } from "@/lib/receipt-file";
import {
  clearPendingReceipt,
  loadPendingReceipt,
  markPendingUploaded,
  savePendingReceipt,
} from "@/lib/pending-receipt";
import { ReceiptCamera, canUseInAppCamera } from "@/components/mobile/camera";
import { useReceiptUpload } from "@/lib/use-receipt-upload";
import { UploadBar } from "@/components/upload-bar";
import {
  categoryCap,
  db,
  effectiveThreshold,
  errMsg,
  formatINR,
  MISSING_FIELD_TEXT,
  missingField,
  needsReceipt,
  parseAmount,
  safeFileName,
  validateReceiptFile,
} from "@/lib/reimbursement";
import { cn } from "@/lib/utils";
import { orgDay } from "@/lib/dates";

/** Today (or a day before) in India, the same "today" the database checks against. */
const isoDay = (offset = 0) => orgDay(offset);

type DayChoice = "today" | "yesterday" | "other";

// Some phones kill the app while the camera or gallery is open. What was typed is kept (for a day,
// also across a full app restart) and the receipt is kept in IndexedDB, so nothing has to be redone.
const DRAFT_KEY = "pluto.addDraft";
const DRAFT_MAX_AGE = 24 * 60 * 60 * 1000;
// After the in-app camera failed once (no permission), use the phone's camera straight away.
const NATIVE_CAMERA_KEY = "pluto.nativeCamera";
interface FormDraft {
  amount: string;
  categoryId: string;
  note: string;
  source: string;
  day: DayChoice;
  otherDate: string;
}
function readDraft(): Partial<FormDraft> {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? "{}") as Partial<FormDraft> & {
      savedAt?: number;
    };
    if (!d.savedAt || Date.now() - d.savedAt > DRAFT_MAX_AGE) return {};
    return d;
  } catch {
    return {};
  }
}
function writeDraft(d: FormDraft | null) {
  try {
    if (d) localStorage.setItem(DRAFT_KEY, JSON.stringify({ ...d, savedAt: Date.now() }));
    else localStorage.removeItem(DRAFT_KEY);
  } catch {
    /* storage unavailable */
  }
}
function nativeCameraPreferred(): boolean {
  try {
    return sessionStorage.getItem(NATIVE_CAMERA_KEY) === "1";
  } catch {
    return false;
  }
}

interface Saved {
  claimId: string;
  amount: number;
}

/**
 * Quick capture. Every expense goes into the employee's open draft claim (one is created when there
 * is none), so adding an expense is: snap receipt, type amount, tap a category, save. Category and
 * date default to what they used last / today, and the receipt is shrunk while they type.
 */
export function MobileAdd() {
  const { userId, receiptThreshold, allowFutureDates, requiredFields } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const cats = useCategories();
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);

  const [amount, setAmount] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [note, setNote] = useState("");
  const [source, setSource] = useState("");
  const [day, setDay] = useState<DayChoice>("today");
  const [otherDate, setOtherDate] = useState(isoDay());
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [compressing, setCompressing] = useState(false);
  const [saved, setSaved] = useState<Saved | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const upload = useReceiptUpload();
  const { setOnDone, adopt, start: startUpload } = upload;

  // Remember a finished upload, so a restart does not have to send the receipt again.
  useEffect(() => {
    setOnDone((u) => void markPendingUploaded(u));
    return () => setOnDone(null);
  }, [setOnDone]);

  // A receipt from before the app was closed or killed comes back, with its upload.
  const resumed = useRef(false);
  useEffect(() => {
    if (!userId || resumed.current) return;
    resumed.current = true;
    void loadPendingReceipt().then(async (r) => {
      if (!r) return;
      let f = new File([r.blob], r.name, { type: r.type });
      if (r.shared) {
        // Shared from another app: prepare and check it like a file picked here.
        try {
          f = await prepareReceipt(f);
        } catch (e) {
          toast.error(errMsg(e));
          void clearPendingReceipt();
          return;
        }
        const problem = validateReceiptFile(f);
        if (problem) {
          toast.error(problem);
          void clearPendingReceipt();
          return;
        }
        setFile(f);
        void savePendingReceipt({ blob: f, name: f.name, type: f.type, savedAt: Date.now() });
        void startUpload(f, () => ensureDraftClaim(userId));
        toast.success("Receipt attached. Add the amount and category, then save.");
        return;
      }
      setFile(f);
      if (r.upload) adopt(r.upload);
      else void startUpload(f, () => ensureDraftClaim(userId));
      toast.success("Your receipt is back. Carry on where you left off.");
    });
  }, [userId, adopt, startUpload]);

  // Leaving the screen on purpose drops the unsaved receipt (the upload hook deletes the file).
  useEffect(() => () => void clearPendingReceipt(), []);

  const restored = useRef(false);
  useEffect(() => {
    const d = readDraft();
    if (d.amount) setAmount(d.amount);
    if (d.categoryId) setCategoryId(d.categoryId);
    if (d.note) setNote(d.note);
    if (d.source) setSource(d.source);
    if (d.day) setDay(d.day);
    if (d.otherDate) setOtherDate(d.otherDate);
    restored.current = true;
  }, []);
  useEffect(() => {
    if (!restored.current || saved) return;
    writeDraft({ amount, categoryId, note, source, day, otherDate });
  }, [amount, categoryId, note, source, day, otherDate, saved]);

  const ordered = useMemo(() => {
    const list = cats.data ?? [];
    const recent = recentCategories();
    const rank = (id: string) => {
      const i = recent.indexOf(id);
      return i === -1 ? 99 : i;
    };
    return [...list].sort((a, b) => rank(a.id) - rank(b.id) || a.name.localeCompare(b.name));
  }, [cats.data]);

  // Preselect the category used last time: one tap fewer on the usual expense.
  useEffect(() => {
    if (!categoryId && ordered[0] && recentCategories().includes(ordered[0].id)) {
      setCategoryId(ordered[0].id);
    }
  }, [ordered, categoryId]);

  useEffect(() => {
    if (!file || !file.type.startsWith("image/")) {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  async function pick(f: File | undefined) {
    if (!f || !userId) return;
    haptic(8);
    setCompressing(true);
    let ready: File;
    try {
      ready = await prepareReceipt(f); // HEIC to JPEG, big photos shrunk
    } catch (e) {
      toast.error(errMsg(e));
      return;
    } finally {
      setCompressing(false);
    }
    const problem = validateReceiptFile(ready);
    if (problem) {
      toast.error(problem);
      return;
    }
    setFile(ready);
    void savePendingReceipt({
      blob: ready,
      name: ready.name,
      type: ready.type,
      savedAt: Date.now(),
    });
    // starts going up right away; saving waits until it has finished
    void upload.start(ready, () => ensureDraftClaim(userId));
  }

  const value = parseAmount(amount);
  const threshold = effectiveThreshold(categoryId, cats.data, receiptThreshold);
  const cap = categoryCap(categoryId, cats.data);
  const overCap = value !== null && cap !== null && value > cap;
  const receiptNeeded = value !== null && needsReceipt(value, threshold);
  const date = day === "today" ? isoDay() : day === "yesterday" ? isoDay(-1) : otherDate;
  const categoryName = ordered.find((c) => c.id === categoryId)?.name;
  const uploading = upload.state.status === "uploading";
  const receiptReady = !file || upload.state.status === "done";
  const missing = missingField(
    { categoryId, description: note, source },
    requiredFields,
    cats.data,
  );
  const blocked =
    value === null ||
    missing !== null ||
    compressing ||
    overCap ||
    (receiptNeeded && !file) ||
    !receiptReady;

  const save = useMutation({
    mutationFn: async (): Promise<Saved> => {
      if (!userId || value === null) throw new Error("Enter an amount");
      if (date > isoDay() && !allowFutureDates)
        throw new Error("The expense date cannot be in the future");
      let claimId: string;
      let itemId: string;
      let receiptPath: string | null = null;
      if (file) {
        if (upload.state.status !== "done")
          throw new Error("Wait for the receipt to finish uploading");
        ({ claimId, itemId, path: receiptPath } = upload.state);
      } else {
        claimId = await ensureDraftClaim(userId);
        itemId = crypto.randomUUID();
      }
      const { error } = await db.from("claim_items").insert({
        id: itemId,
        claim_id: claimId,
        expense_date: date,
        category_id: categoryId || null,
        description: note.trim() || categoryName || "Expense",
        source: source.trim() || null,
        amount: value,
        receipt_path: receiptPath,
      });
      // 23505: this expense is already saved (a double tap), so it counts as done
      if (error && error.code !== "23505") throw error;
      return { claimId, amount: value };
    },
    onSuccess: (res) => {
      haptic(20);
      if (categoryId) rememberCategory(categoryId);
      upload.release();
      writeDraft(null);
      void clearPendingReceipt();
      void qc.invalidateQueries({ queryKey: ["claims"] });
      void qc.invalidateQueries({ queryKey: ["claim-items", res.claimId] });
      void qc.invalidateQueries({ queryKey: ["claim", res.claimId] });
      setSaved(res);
    },
    onError: (e) => toast.error(errMsg(e)),
  });

  function reset() {
    writeDraft(null);
    void clearPendingReceipt();
    setAmount("");
    setNote("");
    setSource("");
    setFile(null);
    upload.clear();
    setDay("today");
    setSaved(null);
  }

  if (saved) {
    return (
      <Done
        saved={saved}
        onAnother={reset}
        onOpen={() => void navigate({ to: "/app/claims/$id", params: { id: saved.claimId } })}
        onSubmitted={() => void navigate({ to: "/app" })}
      />
    );
  }

  return (
    <div className="flex min-h-dvh flex-col bg-card">
      {cameraOpen && (
        <ReceiptCamera
          onClose={() => setCameraOpen(false)}
          onCapture={(f) => {
            setCameraOpen(false);
            void pick(f);
          }}
          onGallery={() => {
            setCameraOpen(false);
            gallery.current?.click();
          }}
          onFailed={(why) => {
            setCameraOpen(false);
            try {
              sessionStorage.setItem(NATIVE_CAMERA_KEY, "1");
            } catch {
              /* storage unavailable */
            }
            if (why) toast.message(why);
            camera.current?.click();
          }}
        />
      )}
      <header className="flex items-center justify-between px-3 pb-1 pt-[calc(env(safe-area-inset-top)+0.75rem)]">
        <Link
          to="/app"
          aria-label="Close"
          className="grid size-10 place-items-center rounded-full text-foreground/80 active:bg-muted"
        >
          <X className="size-6" />
        </Link>
        <h1 className="text-[17px] font-bold text-foreground">New expense</h1>
        <span className="size-10" />
      </header>

      <div className="flex-1 space-y-6 overflow-y-auto px-5 pb-6 pt-2">
        <div className="flex items-baseline justify-center gap-1 pt-3">
          <span className="text-[34px] font-semibold text-muted-foreground">₹</span>
          <input
            value={amount}
            onChange={(e) => {
              setAmount(e.target.value.replace(/[^\d.,]/g, ""));
            }}
            inputMode="decimal"
            autoFocus
            placeholder="0"
            aria-label="Amount"
            style={{ width: `${Math.min(Math.max(amount.length, 1), 11) + 0.4}ch` }}
            className="bg-transparent text-center text-[56px] font-bold leading-none tracking-tight text-foreground tabular-nums placeholder:text-foreground/80 focus:outline-hidden"
          />
        </div>

        <div>
          <input
            ref={camera}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => {
              void pick(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <input
            ref={gallery}
            type="file"
            accept="image/*,image/heic,image/heif,.heic,.heif,application/pdf"
            className="hidden"
            onChange={(e) => {
              void pick(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          {file ? (
            <div className="flex items-center gap-3 rounded-2xl bg-muted p-3 ring-1 ring-border">
              {preview ? (
                <img src={preview} alt="Receipt" className="size-16 rounded-xl object-cover" />
              ) : (
                <span className="grid size-16 place-items-center rounded-xl bg-border text-[11px] font-bold text-muted-foreground">
                  PDF
                </span>
              )}
              <span className="min-w-0 flex-1">
                {upload.state.status === "uploading" ? (
                  <UploadBar percent={upload.state.percent} />
                ) : upload.state.status === "error" ? (
                  <>
                    <span className="block text-[13px] font-semibold text-red-600">
                      {upload.state.message}
                    </span>
                    <button
                      type="button"
                      onClick={() => upload.retry()}
                      className="mt-0.5 text-[13px] font-semibold text-foreground underline"
                    >
                      Try again
                    </button>
                  </>
                ) : (
                  <>
                    <span className="flex items-center gap-1 text-[14px] font-semibold text-emerald-700">
                      <Check className="size-4" /> Receipt uploaded
                    </span>
                    <span className="block truncate text-[12px] text-muted-foreground">
                      {file.name} · {(file.size / 1024).toFixed(0)} KB
                    </span>
                  </>
                )}
              </span>
              <button
                type="button"
                aria-label="Remove receipt"
                onClick={() => {
                  setFile(null);
                  upload.clear();
                  void clearPendingReceipt();
                }}
                className="grid size-9 place-items-center rounded-full text-muted-foreground active:bg-border"
              >
                <X className="size-5" />
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => {
                  if (canUseInAppCamera() && !nativeCameraPreferred()) setCameraOpen(true);
                  else camera.current?.click();
                }}
                className={cn(
                  "flex h-[72px] flex-col items-center justify-center gap-1 rounded-2xl text-[14px] font-semibold transition active:scale-[0.97]",
                  receiptNeeded
                    ? "bg-[#FDB813] text-neutral-950 font-semibold"
                    : "bg-muted text-foreground/80 active:bg-border",
                )}
              >
                {compressing ? (
                  <Loader2 className="size-6 animate-spin" />
                ) : (
                  <Camera className="size-6" />
                )}
                Snap receipt
              </button>
              <button
                type="button"
                onClick={() => gallery.current?.click()}
                className="flex h-[72px] flex-col items-center justify-center gap-1 rounded-2xl bg-muted text-[14px] font-semibold text-foreground/80 transition active:scale-[0.97] active:bg-border"
              >
                <ImageIcon className="size-6" />
                Photo or PDF
              </button>
            </div>
          )}
          {overCap && cap !== null && (
            <p className="mt-2 text-center text-[13px] font-medium text-red-600">
              {categoryName ?? "This category"} allows at most {formatINR(cap)} per expense.
            </p>
          )}
          {receiptNeeded && !file && (
            <p className="mt-2 text-center text-[13px] font-medium text-amber-700">
              A receipt is needed for {formatINR(threshold)} and above.
            </p>
          )}
        </div>

        <div>
          <p className="mb-2 text-[13px] font-semibold uppercase tracking-wide text-muted-foreground">
            Category
          </p>
          <div className="flex flex-wrap gap-2">
            {ordered.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => {
                  haptic(6);
                  setCategoryId(c.id === categoryId ? "" : c.id);
                }}
                className={cn(
                  "rounded-full px-4 py-2.5 text-[14px] font-medium transition active:scale-95",
                  c.id === categoryId
                    ? "bg-[#FDB813] text-neutral-950 font-semibold shadow-sm"
                    : "bg-muted text-foreground/80",
                )}
              >
                {c.name}
              </button>
            ))}
          </div>
        </div>

        <div>
          <p className="mb-2 text-[13px] font-semibold uppercase tracking-wide text-muted-foreground">
            Date
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                ["today", "Today"],
                ["yesterday", "Yesterday"],
                ["other", "Pick date"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setDay(id);
                }}
                className={cn(
                  "rounded-full px-4 py-2.5 text-[14px] font-medium transition active:scale-95",
                  day === id
                    ? "bg-[#FDB813] text-neutral-950 font-semibold"
                    : "bg-muted text-foreground/80",
                )}
              >
                {label}
              </button>
            ))}
            {day === "other" && (
              <input
                type="date"
                max={allowFutureDates ? undefined : isoDay()}
                value={otherDate}
                onChange={(e) => {
                  setOtherDate(e.target.value);
                }}
                className="h-10 rounded-xl border border-border bg-card px-3 text-[16px]"
              />
            )}
          </div>
        </div>

        <div className="grid grid-cols-[3fr_2fr] gap-2">
          <input
            value={note}
            onChange={(e) => {
              setNote(e.target.value);
            }}
            placeholder={
              requiredFields.includes("description") ? "Description" : "Add a note (optional)"
            }
            aria-label="Description"
            maxLength={200}
            className="h-12 w-full min-w-0 rounded-xl bg-muted px-4 text-[16px] text-foreground ring-1 ring-border placeholder:text-muted-foreground focus:outline-hidden focus:ring-2 focus:ring-[#FDB813]"
          />
          <input
            value={source}
            onChange={(e) => {
              setSource(e.target.value);
            }}
            placeholder={requiredFields.includes("source") ? "Source" : "Source (optional)"}
            aria-label="Source"
            maxLength={120}
            className="h-12 w-full min-w-0 rounded-xl bg-muted px-4 text-[16px] text-foreground ring-1 ring-border placeholder:text-muted-foreground focus:outline-hidden focus:ring-2 focus:ring-[#FDB813]"
          />
        </div>
      </div>

      <div className="sticky bottom-0 border-t border-border bg-card/95 px-5 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] pt-3 backdrop-blur">
        <button
          type="button"
          disabled={blocked || save.isPending}
          onClick={() => save.mutate()}
          className="flex h-14 w-full items-center justify-center gap-2 rounded-full bg-primary text-[17px] font-bold text-primary-foreground shadow-[0_6px_16px_rgba(0,0,0,0.22)] transition active:scale-[0.98] disabled:opacity-40 disabled:shadow-none"
        >
          {save.isPending ? (
            <Loader2 className="size-5 animate-spin" />
          ) : value === null ? (
            "Enter an amount"
          ) : receiptNeeded && !file ? (
            "Add a receipt to continue"
          ) : uploading && upload.state.status === "uploading" ? (
            `Uploading receipt… ${upload.state.percent}%`
          ) : file && !receiptReady ? (
            "Fix the receipt to continue"
          ) : missing ? (
            MISSING_FIELD_TEXT[missing]
          ) : (
            `Save ${formatINR(value)}`
          )}
        </button>
      </div>
    </div>
  );
}

function Done({
  saved,
  onAnother,
  onOpen,
  onSubmitted,
}: {
  saved: Saved;
  onAnother: () => void;
  onOpen: () => void;
  onSubmitted: () => void;
}) {
  const items = useClaimItems(saved.claimId);
  const actions = useClaimActions(saved.claimId, items.data);
  const total = (items.data ?? []).reduce((s, i) => s + Number(i.amount), 0);
  const count = items.data?.length ?? 0;
  const submit = () => {
    if (!actions.check.ok) {
      toast.error(actions.check.problems[0] ?? "Cannot submit yet");
      return;
    }
    actions.submit();
    onSubmitted();
  };

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-card px-6 text-center">
      <span className="grid size-24 place-items-center rounded-full bg-[#FDB813] text-neutral-950">
        <Check className="size-12" strokeWidth={3} />
      </span>
      <h1 className="mt-6 text-[26px] font-bold text-foreground">
        {formatINR(saved.amount)} added
      </h1>
      <p className="mt-1 text-[15px] text-muted-foreground">
        {items.isLoading
          ? "Updating your claim…"
          : `Your draft has ${count} ${count === 1 ? "expense" : "expenses"} · ${formatINR(total)}`}
      </p>
      <div className="mt-10 w-full max-w-sm space-y-3">
        <button
          type="button"
          disabled={actions.busy || items.isLoading}
          onClick={submit}
          className="flex h-14 w-full items-center justify-center gap-2 rounded-full bg-primary text-[16px] font-bold text-primary-foreground shadow-[0_6px_16px_rgba(0,0,0,0.22)] transition active:scale-[0.98] disabled:opacity-50"
        >
          <Send className="size-5" /> Submit for approval
        </button>
        <button
          type="button"
          onClick={onAnother}
          className="h-14 w-full rounded-2xl bg-muted text-[16px] font-semibold text-foreground/80 active:bg-border"
        >
          Add another expense
        </button>
        <button
          type="button"
          onClick={onOpen}
          className="h-10 w-full text-[14px] font-semibold text-foreground underline decoration-[#FDB813] decoration-2 underline-offset-4"
        >
          Review claim
        </button>
      </div>
    </div>
  );
}
