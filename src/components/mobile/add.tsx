import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { Camera, Check, Image as ImageIcon, Loader2, Send, X } from "lucide-react";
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
import {
  db,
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
  }

  const value = parseAmount(amount);
  const receiptNeeded = value !== null && needsReceipt(value, receiptThreshold);
  const date = day === "today" ? isoDay() : day === "yesterday" ? isoDay(-1) : otherDate;
  const categoryName = ordered.find((c) => c.id === categoryId)?.name;
  const blocked = value === null || compressing || (receiptNeeded && !file);

  const save = useMutation({
    mutationFn: async (): Promise<Saved> => {
      if (!userId || value === null) throw new Error("Enter an amount");
      if (date > isoDay()) throw new Error("The expense date cannot be in the future");

      const existing = await db
        .from("claims")
        .select("id")
        .eq("user_id", userId)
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
        receiptPath = `${userId}/${claimId}/${crypto.randomUUID()}-${safeFileName(file.name)}`;
        const up = await db.storage
          .from("receipts")
          .upload(receiptPath, file, { contentType: file.type });
        if (up.error) throw up.error;
      }
      const ins = await db.from("claim_items").insert({
        claim_id: claimId,
        expense_date: date,
        category_id: categoryId || null,
        description: note.trim() || categoryName || "Expense",
        amount: value,
        receipt_path: receiptPath,
      });
      if (ins.error) {
        if (receiptPath) await db.storage.from("receipts").remove([receiptPath]);
        throw ins.error;
      }
      return { claimId, amount: value };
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
    <div className="flex min-h-dvh flex-col bg-white">
      <header className="flex items-center justify-between px-3 pb-1 pt-[calc(env(safe-area-inset-top)+0.75rem)]">
        <Link
          to="/app"
          aria-label="Close"
          className="grid size-10 place-items-center rounded-full text-slate-700 active:bg-slate-100"
        >
          <X className="size-6" />
        </Link>
        <h1 className="text-[17px] font-bold text-slate-900">New expense</h1>
        <span className="size-10" />
      </header>

      <div className="flex-1 space-y-6 overflow-y-auto px-5 pb-6 pt-2">
        <div className="flex items-baseline justify-center gap-1 pt-3">
          <span className="text-[34px] font-semibold text-slate-400">₹</span>
          <input
            value={amount}
            onChange={(e) => setAmount(e.target.value.replace(/[^\d.,]/g, ""))}
            inputMode="decimal"
            autoFocus
            placeholder="0"
            aria-label="Amount"
            style={{ width: `${Math.min(Math.max(amount.length, 1), 11) + 0.4}ch` }}
            className="bg-transparent text-center text-[56px] font-bold leading-none tracking-tight text-slate-900 tabular-nums placeholder:text-slate-300 focus:outline-hidden"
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
            <div className="flex items-center gap-3 rounded-2xl bg-slate-50 p-3 ring-1 ring-slate-200">
              {preview ? (
                <img src={preview} alt="Receipt" className="size-16 rounded-xl object-cover" />
              ) : (
                <span className="grid size-16 place-items-center rounded-xl bg-slate-200 text-[11px] font-bold text-slate-600">
                  PDF
                </span>
              )}
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1 text-[14px] font-semibold text-emerald-700">
                  <Check className="size-4" /> Receipt attached
                </span>
                <span className="block truncate text-[12px] text-slate-500">
                  {file.name} · {(file.size / 1024).toFixed(0)} KB
                </span>
              </span>
              <button
                type="button"
                aria-label="Remove receipt"
                onClick={() => setFile(null)}
                className="grid size-9 place-items-center rounded-full text-slate-500 active:bg-slate-200"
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
                    : "bg-slate-100 text-slate-700 active:bg-slate-200",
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
                className="flex h-[72px] flex-col items-center justify-center gap-1 rounded-2xl bg-slate-100 text-[14px] font-semibold text-slate-700 transition active:scale-[0.97] active:bg-slate-200"
              >
                <ImageIcon className="size-6" />
                Photo or PDF
              </button>
            </div>
          )}
          {receiptNeeded && !file && (
            <p className="mt-2 text-center text-[13px] font-medium text-amber-700">
              A receipt is needed for {formatINR(receiptThreshold)} and above.
            </p>
          )}
        </div>

        <div>
          <p className="mb-2 text-[13px] font-semibold uppercase tracking-wide text-slate-400">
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
                    : "bg-slate-100 text-slate-700",
                )}
              >
                {c.name}
              </button>
            ))}
          </div>
        </div>

        <div>
          <p className="mb-2 text-[13px] font-semibold uppercase tracking-wide text-slate-400">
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
                onClick={() => setDay(id)}
                className={cn(
                  "rounded-full px-4 py-2.5 text-[14px] font-medium transition active:scale-95",
                  day === id
                    ? "bg-[#FDB813] text-neutral-950 font-semibold"
                    : "bg-slate-100 text-slate-700",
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
                onChange={(e) => setOtherDate(e.target.value)}
                className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-[16px]"
              />
            )}
          </div>
        </div>

        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Add a note (optional)"
          maxLength={200}
          className="h-12 w-full rounded-xl bg-slate-50 px-4 text-[16px] text-slate-900 ring-1 ring-slate-200 placeholder:text-slate-400 focus:outline-hidden focus:ring-2 focus:ring-[#FDB813]"
        />
      </div>

      <div className="sticky bottom-0 border-t border-slate-100 bg-white/95 px-5 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] pt-3 backdrop-blur">
        <button
          type="button"
          disabled={blocked || save.isPending}
          onClick={() => save.mutate()}
          className="flex h-14 w-full items-center justify-center gap-2 rounded-full bg-neutral-950 text-[17px] font-bold text-white shadow-[0_6px_16px_rgba(0,0,0,0.22)] transition active:scale-[0.98] disabled:opacity-40 disabled:shadow-none"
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
    <div className="flex min-h-dvh flex-col items-center justify-center bg-white px-6 text-center">
      <span className="grid size-24 place-items-center rounded-full bg-[#FDB813] text-neutral-950">
        <Check className="size-12" strokeWidth={3} />
      </span>
      <h1 className="mt-6 text-[26px] font-bold text-slate-900">{formatINR(saved.amount)} added</h1>
      <p className="mt-1 text-[15px] text-slate-500">
        {items.isLoading
          ? "Updating your claim…"
          : `Your draft has ${count} ${count === 1 ? "expense" : "expenses"} · ${formatINR(total)}`}
      </p>
      <div className="mt-10 w-full max-w-sm space-y-3">
        <button
          type="button"
          disabled={actions.busy || items.isLoading}
          onClick={submit}
          className="flex h-14 w-full items-center justify-center gap-2 rounded-full bg-neutral-950 text-[16px] font-bold text-white shadow-[0_6px_16px_rgba(0,0,0,0.22)] transition active:scale-[0.98] disabled:opacity-50"
        >
          <Send className="size-5" /> Submit for approval
        </button>
        <button
          type="button"
          onClick={onAnother}
          className="h-14 w-full rounded-2xl bg-slate-100 text-[16px] font-semibold text-slate-800 active:bg-slate-200"
        >
          Add another expense
        </button>
        <button
          type="button"
          onClick={onOpen}
          className="h-10 w-full text-[14px] font-semibold text-neutral-950 underline decoration-[#FDB813] decoration-2 underline-offset-4"
        >
          Review claim
        </button>
      </div>
    </div>
  );
}
