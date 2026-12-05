import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/lib/auth";
import {
  checkSubmittable,
  claimRef,
  db,
  formatDate,
  formatINR,
  needsReceipt,
  parseAmount,
  personName,
  safeFileName,
  validateReceiptFile,
  type Category,
  type Claim,
  type ClaimEvent,
  type ClaimItem,
} from "@/lib/reimbursement";

export const Route = createFileRoute("/_app/claims/$id")({
  head: () => ({ meta: [{ title: "Claim — Pluto Reimbursements" }] }),
  component: ClaimPage,
});

function errMsg(e: unknown): string {
  return e instanceof Error
    ? e.message
    : typeof e === "object" && e && "message" in e
      ? String((e as { message: unknown }).message)
      : "Something went wrong";
}

function ClaimPage() {
  const { id } = Route.useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { userId, isApprover, isAdmin } = useAuth();

  const claimQ = useQuery({
    queryKey: ["claim", id],
    queryFn: async () => {
      const { data, error } = await db
        .from("claims")
        .select("*, profiles!claims_user_id_fkey(full_name, email)")
        .eq("id", id)
        .maybeSingle();
      if (error) throw error;
      return data as Claim | null;
    },
  });
  const itemsQ = useQuery({
    queryKey: ["claim-items", id],
    queryFn: async () => {
      const { data, error } = await db
        .from("claim_items")
        .select("*, expense_categories(name)")
        .eq("claim_id", id)
        .order("expense_date", { ascending: true });
      if (error) throw error;
      return (data ?? []) as ClaimItem[];
    },
  });
  const eventsQ = useQuery({
    queryKey: ["claim-events", id],
    queryFn: async () => {
      const { data, error } = await db
        .from("claim_events")
        .select("*, profiles!claim_events_actor_id_fkey(full_name, email)")
        .eq("claim_id", id)
        .order("created_at", { ascending: true });
      if (error) throw error;
      return (data ?? []) as ClaimEvent[];
    },
  });
  const catsQ = useQuery({
    queryKey: ["categories"],
    queryFn: async () => {
      const { data, error } = await db
        .from("expense_categories")
        .select("*")
        .eq("is_active", true)
        .order("name");
      if (error) throw error;
      return (data ?? []) as Category[];
    },
  });

  const claim = claimQ.data;
  const items = itemsQ.data ?? [];

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["claim", id] });
    void qc.invalidateQueries({ queryKey: ["claim-items", id] });
    void qc.invalidateQueries({ queryKey: ["claim-events", id] });
    void qc.invalidateQueries({ queryKey: ["claims"] });
    void qc.invalidateQueries({ queryKey: ["approvals"] });
  };

  const rpc = useMutation({
    mutationFn: async (args: { fn: string; params: Record<string, unknown>; done: string }) => {
      const { error } = await db.rpc(args.fn, args.params);
      if (error) throw error;
      return args.done;
    },
    onSuccess: (done) => {
      toast.success(done);
      refresh();
    },
    onError: (e) => toast.error(errMsg(e)),
  });

  const deleteClaim = useMutation({
    mutationFn: async () => {
      const paths = items.map((i) => i.receipt_path).filter((p): p is string => !!p);
      if (paths.length) await db.storage.from("receipts").remove(paths);
      const { error } = await db.from("claims").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Draft deleted");
      void qc.invalidateQueries({ queryKey: ["claims"] });
      void navigate({ to: "/claims" });
    },
    onError: (e) => toast.error(errMsg(e)),
  });

  if (claimQ.isLoading) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (!claim) {
    return (
      <div className="space-y-2">
        <p>This claim does not exist or you do not have access to it.</p>
        <Link to="/claims" className="text-sm underline">
          Back to my claims
        </Link>
      </div>
    );
  }

  const isOwner = claim.user_id === userId;
  const editable = isOwner && claim.status === "draft";
  const check = checkSubmittable(items);
  const canReview = isApprover && !isOwner && claim.status === "submitted";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-mono text-xs text-muted-foreground">{claimRef(claim.claim_number)}</p>
          <h1 className="text-2xl font-semibold">{claim.title}</h1>
          <p className="text-sm text-muted-foreground">
            {isOwner ? "Your claim" : `Claim by ${personName(claim.profiles)}`} · created{" "}
            {formatDate(claim.created_at)}
          </p>
        </div>
        <div className="text-right">
          <StatusBadge status={claim.status} />
          <p className="mt-2 text-2xl font-semibold">{formatINR(claim.total_amount)}</p>
        </div>
      </div>

      {claim.review_comment && (
        <Card className={claim.status === "rejected" ? "border-red-300" : undefined}>
          <CardContent className="p-4 text-sm">
            <span className="font-medium">Reviewer comment: </span>
            {claim.review_comment}
          </CardContent>
        </Card>
      )}
      {claim.status === "paid" && (
        <Card>
          <CardContent className="p-4 text-sm">
            Paid on {formatDate(claim.paid_at)}
            {claim.payment_reference ? ` · reference ${claim.payment_reference}` : ""}
          </CardContent>
        </Card>
      )}

      {editable && <ClaimDetailsForm claim={claim} onSaved={refresh} />}
      {!editable && claim.description && (
        <p className="whitespace-pre-wrap text-sm text-muted-foreground">{claim.description}</p>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Expenses</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {items.length === 0 ? (
            <p className="px-6 pb-6 text-sm text-muted-foreground">No expenses added yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Category</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead>Receipt</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  {editable && <TableHead className="w-10" />}
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((it) => (
                  <ItemRow key={it.id} item={it} editable={editable} onChanged={refresh} />
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {editable && userId && (
        <AddItemForm
          claimId={claim.id}
          userId={userId}
          categories={catsQ.data ?? []}
          onAdded={refresh}
        />
      )}

      {editable && (
        <Card>
          <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="text-sm">
              {check.ok ? (
                <span className="text-emerald-700">Ready to submit.</span>
              ) : (
                <ul className="list-disc pl-5 text-amber-800">
                  {check.problems.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              )}
            </div>
            <div className="flex gap-2">
              <Button
                variant="outline"
                disabled={deleteClaim.isPending}
                onClick={() => {
                  if (window.confirm("Delete this draft and its receipts?")) deleteClaim.mutate();
                }}
              >
                Delete draft
              </Button>
              <Button
                disabled={!check.ok || rpc.isPending}
                onClick={() =>
                  rpc.mutate({
                    fn: "submit_claim",
                    params: { p_claim_id: id },
                    done: "Claim submitted for approval",
                  })
                }
              >
                Submit for approval
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {isOwner && (claim.status === "submitted" || claim.status === "rejected") && (
        <Button
          variant="outline"
          disabled={rpc.isPending}
          onClick={() =>
            rpc.mutate({
              fn: "reopen_claim",
              params: { p_claim_id: id },
              done:
                claim.status === "submitted"
                  ? "Claim withdrawn to draft"
                  : "Claim reopened as draft",
            })
          }
        >
          {claim.status === "submitted" ? "Withdraw to edit" : "Reopen to fix and resubmit"}
        </Button>
      )}

      {canReview && (
        <ReviewPanel
          busy={rpc.isPending}
          onDecide={(decision, comment) =>
            rpc.mutate({
              fn: "review_claim",
              params: { p_claim_id: id, p_decision: decision, p_comment: comment || null },
              done: decision === "approved" ? "Claim approved" : "Claim rejected",
            })
          }
        />
      )}

      {isAdmin && claim.status === "approved" && (
        <PayPanel
          busy={rpc.isPending}
          onPay={(reference) =>
            rpc.mutate({
              fn: "mark_claim_paid",
              params: { p_claim_id: id, p_reference: reference || null },
              done: "Marked as paid",
            })
          }
        />
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">History</CardTitle>
        </CardHeader>
        <CardContent>
          {(eventsQ.data ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing yet.</p>
          ) : (
            <ol className="space-y-2 text-sm">
              {(eventsQ.data ?? []).map((ev) => (
                <li key={ev.id} className="flex flex-wrap items-center gap-2">
                  <span className="w-28 text-muted-foreground">{formatDate(ev.created_at)}</span>
                  <StatusBadge status={ev.to_status} />
                  <span>by {personName(ev.profiles)}</span>
                  {ev.comment && <span className="text-muted-foreground">— {ev.comment}</span>}
                </li>
              ))}
            </ol>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function ClaimDetailsForm({ claim, onSaved }: { claim: Claim; onSaved: () => void }) {
  const [title, setTitle] = useState(claim.title);
  const [description, setDescription] = useState(claim.description ?? "");
  useEffect(() => {
    setTitle(claim.title);
    setDescription(claim.description ?? "");
  }, [claim.id, claim.title, claim.description]);

  const dirty = title !== claim.title || description !== (claim.description ?? "");
  const save = useMutation({
    mutationFn: async () => {
      const { error } = await db
        .from("claims")
        .update({
          title: title.trim() || "Untitled claim",
          description: description.trim() || null,
        })
        .eq("id", claim.id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Saved");
      onSaved();
    },
    onError: (e) => toast.error(errMsg(e)),
  });

  return (
    <Card>
      <CardContent className="space-y-4 p-4">
        <div className="space-y-2">
          <Label htmlFor="title">Title</Label>
          <Input
            id="title"
            value={title}
            maxLength={200}
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="desc">Purpose / notes</Label>
          <Textarea
            id="desc"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>
        <Button
          variant="secondary"
          disabled={!dirty || save.isPending}
          onClick={() => save.mutate()}
        >
          Save details
        </Button>
      </CardContent>
    </Card>
  );
}

function ItemRow({
  item,
  editable,
  onChanged,
}: {
  item: ClaimItem;
  editable: boolean;
  onChanged: () => void;
}) {
  const remove = useMutation({
    mutationFn: async () => {
      if (item.receipt_path) await db.storage.from("receipts").remove([item.receipt_path]);
      const { error } = await db.from("claim_items").delete().eq("id", item.id);
      if (error) throw error;
    },
    onSuccess: onChanged,
    onError: (e) => toast.error(errMsg(e)),
  });

  async function openReceipt() {
    if (!item.receipt_path) return;
    const { data, error } = await db.storage
      .from("receipts")
      .createSignedUrl(item.receipt_path, 300);
    if (error || !data) {
      toast.error("Could not open the receipt");
      return;
    }
    window.open(data.signedUrl, "_blank", "noopener,noreferrer");
  }

  return (
    <TableRow>
      <TableCell className="whitespace-nowrap">{formatDate(item.expense_date)}</TableCell>
      <TableCell>{item.expense_categories?.name ?? "—"}</TableCell>
      <TableCell>{item.description}</TableCell>
      <TableCell>
        {item.receipt_path ? (
          <button
            className="text-sm underline underline-offset-4"
            onClick={() => void openReceipt()}
          >
            View
          </button>
        ) : needsReceipt(Number(item.amount)) ? (
          <span className="text-sm text-amber-800">Missing</span>
        ) : (
          <span className="text-sm text-muted-foreground">Not needed</span>
        )}
      </TableCell>
      <TableCell className="text-right">{formatINR(item.amount)}</TableCell>
      {editable && (
        <TableCell>
          <Button
            variant="ghost"
            size="sm"
            aria-label="Remove expense"
            disabled={remove.isPending}
            onClick={() => remove.mutate()}
          >
            ✕
          </Button>
        </TableCell>
      )}
    </TableRow>
  );
}

function AddItemForm({
  claimId,
  userId,
  categories,
  onAdded,
}: {
  claimId: string;
  userId: string;
  categories: Category[];
  onAdded: () => void;
}) {
  const today = new Date().toISOString().slice(0, 10);
  const [date, setDate] = useState(today);
  const [categoryId, setCategoryId] = useState("");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [fileKey, setFileKey] = useState(0);

  const add = useMutation({
    mutationFn: async () => {
      const value = parseAmount(amount);
      if (value === null) throw new Error("Enter a valid amount, for example 1250 or 1250.50");
      if (date > today) throw new Error("The expense date cannot be in the future");
      if (!description.trim()) throw new Error("Describe the expense");
      if (needsReceipt(value) && !file) {
        throw new Error("Attach a receipt: it is required for this amount");
      }
      let receiptPath: string | null = null;
      if (file) {
        const problem = validateReceiptFile(file);
        if (problem) throw new Error(problem);
        receiptPath = `${userId}/${claimId}/${crypto.randomUUID()}-${safeFileName(file.name)}`;
        const up = await db.storage
          .from("receipts")
          .upload(receiptPath, file, { contentType: file.type });
        if (up.error) throw up.error;
      }
      const { error } = await db.from("claim_items").insert({
        claim_id: claimId,
        expense_date: date,
        category_id: categoryId || null,
        description: description.trim(),
        amount: value,
        receipt_path: receiptPath,
      });
      if (error) {
        if (receiptPath) await db.storage.from("receipts").remove([receiptPath]);
        throw error;
      }
    },
    onSuccess: () => {
      setDescription("");
      setAmount("");
      setFile(null);
      setFileKey((k) => k + 1);
      onAdded();
    },
    onError: (e) => toast.error(errMsg(e)),
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    add.mutate();
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Add an expense</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="date">Date</Label>
            <Input
              id="date"
              type="date"
              max={today}
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
            />
          </div>
          <div className="space-y-2">
            <Label>Category</Label>
            <Select value={categoryId} onValueChange={setCategoryId}>
              <SelectTrigger>
                <SelectValue placeholder="Choose a category" />
              </SelectTrigger>
              <SelectContent>
                {categories.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="what">What was it for?</Label>
            <Input
              id="what"
              value={description}
              maxLength={500}
              onChange={(e) => setDescription(e.target.value)}
              required
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="amount">Amount (₹)</Label>
            <Input
              id="amount"
              inputMode="decimal"
              placeholder="0.00"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              required
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="receipt">Receipt (JPG, PNG, WebP or PDF, up to 5 MB)</Label>
            <Input
              key={fileKey}
              id="receipt"
              type="file"
              accept="image/jpeg,image/png,image/webp,application/pdf"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
          </div>
          <div className="sm:col-span-2">
            <Button type="submit" disabled={add.isPending}>
              {add.isPending ? "Adding…" : "Add expense"}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

function ReviewPanel({
  busy,
  onDecide,
}: {
  busy: boolean;
  onDecide: (decision: "approved" | "rejected", comment: string) => void;
}) {
  const [comment, setComment] = useState("");
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Review this claim</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <Textarea
          placeholder="Comment (required if you reject)"
          value={comment}
          onChange={(e) => setComment(e.target.value)}
        />
        <div className="flex gap-2">
          <Button disabled={busy} onClick={() => onDecide("approved", comment)}>
            Approve
          </Button>
          <Button
            variant="destructive"
            disabled={busy}
            onClick={() => {
              if (!comment.trim()) {
                toast.error("Add a comment explaining the rejection");
                return;
              }
              onDecide("rejected", comment);
            }}
          >
            Reject
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function PayPanel({ busy, onPay }: { busy: boolean; onPay: (reference: string) => void }) {
  const [reference, setReference] = useState("");
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Record payment</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-wrap items-end gap-3">
        <div className="min-w-60 flex-1 space-y-2">
          <Label htmlFor="ref">Payment reference (UTR / cheque no.)</Label>
          <Input id="ref" value={reference} onChange={(e) => setReference(e.target.value)} />
        </div>
        <Button disabled={busy} onClick={() => onPay(reference)}>
          Mark as paid
        </Button>
      </CardContent>
    </Card>
  );
}
