import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  Camera,
  Check,
  CloudOff,
  Image as ImageIcon,
  Loader2,
  Send,
  Sparkles,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { useAuth } from "@/lib/auth";
import {
  compressImage,
  haptic,
  recentCategories,
  rememberCategory,
  useClaimActions,
  useClaimItems,
} from "@/lib/mobile";
import { useCategories } from "@/lib/queries";
import { isNetworkError, postExpense, queueExpense } from "@/lib/expense-queue";
import { readReceipt } from "@/lib/receipt-ocr";
import {
  categoryCap,
  db,
  effectiveThreshold,
  errMsg,
  formatINR,
  needsReceipt,
  parseAmount,
  safeFileName,
  validateReceiptFile,
} from "@/lib/reimbursement";
import { cn } from "@/lib/utils";

function isoDay(offset = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

type DayChoice = "today" | "yesterday" | "other";

interface Saved {
  /** True when the phone had no connection and the expense is waiting to upload. */
  queued?: boolean;
  claimId: string;
  amount: number;
}

/**
 * Quick capture. Every expense goes into the employee's open draft claim (one is created when there
 * is none), so adding an expense is: snap receipt, type amount, tap a category, save. Category and
 * date default to what they used last / today, and the receipt is shrunk while they type.
 */
export function MobileAdd() {
  const { userId, receiptThreshold } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const cats = useCategories();
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);

  const [amount, setAmount] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [note, setNote] = useState("");
  const [day, setDay] = useState<DayChoice>("today");
  const [otherDate, setOtherDate] = useState(isoDay());
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [compressing, setCompressing] = useState(false);
  const [saved, setSaved] = useState<Saved | null>(null);
  const [reading, setReading] = useState(false);
  const [autoFilled, setAutoFilled] = useState(false);
  // what the user has typed themselves: OCR never overwrites it
  const touched = useRef({ amount: false, note: false, day: false });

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
    if (!f) return;
    haptic(8);
    setCompressing(true);
    const small = await compressImage(f);
    setCompressing(false);
    const problem = validateReceiptFile(small);
    if (problem) {
      toast.error(problem);
      return;
    }
    setFile(small);
    if (small.type.startsWith("image/")) void readIn(small);
  }

  /** Reads the receipt in the background and fills only the fields the user has not touched. */
  async function readIn(image: File) {
    setReading(true);
    try {
      const guess = await readReceipt(image);
      let filled = false;
      if (guess.amount !== null && !touched.current.amount) {
        setAmount(String(guess.amount));
        filled = true;
      }
      if (guess.vendor && !touched.current.note) {
        setNote(guess.vendor);
        filled = true;
      }
      if (guess.date && !touched.current.day) {
        if (guess.date === isoDay()) setDay("today");
        else if (guess.date === isoDay(-1)) setDay("yesterday");
        else {
          setDay("other");
          setOtherDate(guess.date);
        }
        filled = true;
      }
      if (filled) {
        setAutoFilled(true);
        haptic(10);
      }
    } catch {
      // OCR is a convenience: if it cannot run (offline, old browser) the form still works by hand
    } finally {
      setReading(false);
    }
  }

  const value = parseAmount(amount);
  const threshold = effectiveThreshold(categoryId, cats.data, receiptThreshold);
  const cap = categoryCap(categoryId, cats.data);
  const overCap = value !== null && cap !== null && value > cap;
  const receiptNeeded = value !== null && needsReceipt(value, threshold);
  const date = day === "today" ? isoDay() : day === "yesterday" ? isoDay(-1) : otherDate;
  const categoryName = ordered.find((c) => c.id === categoryId)?.name;
  const blocked = value === null || compressing || overCap || (receiptNeeded && !file);

  const save = useMutation({
    mutationFn: async (): Promise<Saved> => {
      if (!userId || value === null) throw new Error("Enter an amount");
      if (date > isoDay()) throw new Error("The expense date cannot be in the future");
      const input = {
        id: crypto.randomUUID(),
        userId,
        amount: value,
        date,
        categoryId: categoryId || null,
        description: note.trim() || categoryName || "Expense",
      };
      const keepOnPhone = async (): Promise<Saved> => {
        await queueExpense(input, file, file?.name);
        return { claimId: "", amount: value, queued: true };
      };
      if (!navigator.onLine) return keepOnPhone();
      try {
        const { claimId } = await postExpense(input, file, file?.name);
        return { claimId, amount: value };
      } catch (e) {
        // a dropped connection must never lose an expense: keep it here and upload it later
        if (isNetworkError(e)) return keepOnPhone();
        throw e;
      }
    },
    onSuccess: (res) => {
      haptic(20);
      if (categoryId) rememberCategory(categoryId);
      void qc.invalidateQueries({ queryKey: ["claims"] });
      void qc.invalidateQueries({ queryKey: ["claim-items", res.claimId] });
      void qc.invalidateQueries({ queryKey: ["claim", res.claimId] });
      setSaved(res);
    },
    onError: (e) => toast.error(errMsg(e)),
  });

  function reset() {
    setAmount("");
    setNote("");
    setFile(null);
    setDay("today");
    setSaved(null);
    setAutoFilled(false);
    setReading(false);
    touched.current = { amount: false, note: false, day: false };
  }

  if (saved?.queued) {
    return (
      <QueuedDone
        amount={saved.amount}
        onAnother={reset}
        onHome={() => void navigate({ to: "/app" })}
      />
    );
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
              touched.current.amount = true;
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
            accept="image/*,application/pdf"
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
                <span className="flex items-center gap-1 text-[14px] font-semibold text-emerald-700">
                  <Check className="size-4" /> Receipt attached
                </span>
                <span className="block truncate text-[12px] text-muted-foreground">
                  {file.name} · {(file.size / 1024).toFixed(0)} KB
                </span>
                {reading && (
                  <span className="mt-0.5 flex items-center gap-1 text-[12px] font-medium text-muted-foreground">
                    <Loader2 className="size-3 animate-spin" /> Reading receipt…
                  </span>
                )}
                {!reading && autoFilled && (
                  <span className="mt-0.5 flex items-center gap-1 text-[12px] font-medium text-amber-700 dark:text-amber-300">
                    <Sparkles className="size-3" /> Filled from receipt. Please check.
                  </span>
                )}
              </span>
              <button
                type="button"
                aria-label="Remove receipt"
                onClick={() => {
                  setFile(null);
                  setAutoFilled(false);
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
                onClick={() => camera.current?.click()}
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
                  touched.current.day = true;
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
                max={isoDay()}
                value={otherDate}
                onChange={(e) => {
                  touched.current.day = true;
                  setOtherDate(e.target.value);
                }}
                className="h-10 rounded-xl border border-border bg-card px-3 text-[16px]"
              />
            )}
          </div>
        </div>

        <input
          value={note}
          onChange={(e) => {
            touched.current.note = true;
            setNote(e.target.value);
          }}
          placeholder="Add a note (optional)"
          maxLength={200}
          className="h-12 w-full rounded-xl bg-muted px-4 text-[16px] text-foreground ring-1 ring-border placeholder:text-muted-foreground focus:outline-hidden focus:ring-2 focus:ring-[#FDB813]"
        />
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
          ) : (
            `Save ${formatINR(value)}`
          )}
        </button>
      </div>
    </div>
  );
}

function QueuedDone({
  amount,
  onAnother,
  onHome,
}: {
  amount: number;
  onAnother: () => void;
  onHome: () => void;
}) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-card px-6 text-center">
      <span className="grid size-24 place-items-center rounded-full bg-[#FDB813] text-neutral-950">
        <CloudOff className="size-11" strokeWidth={2.5} />
      </span>
      <h1 className="mt-6 text-[26px] font-bold text-foreground">{formatINR(amount)} saved</h1>
      <p className="mt-1 max-w-xs text-[15px] text-muted-foreground">
        No connection right now. It is safe on this phone and uploads by itself when you are back
        online.
      </p>
      <div className="mt-10 w-full max-w-sm space-y-3">
        <button
          type="button"
          onClick={onAnother}
          className="flex h-14 w-full items-center justify-center rounded-full bg-primary text-[16px] font-bold text-primary-foreground transition active:scale-[0.98]"
        >
          Add another
        </button>
        <button
          type="button"
          onClick={onHome}
          className="h-12 w-full rounded-full text-[15px] font-semibold text-muted-foreground active:bg-muted"
        >
          Done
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
