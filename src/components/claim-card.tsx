import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  Check,
  History,
  PencilLine,
  Printer,
  RotateCcw,
  Scissors,
  Send,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";

import {
  FactBox,
  FactRow,
  FastTab,
  Field,
  FieldGrid,
  PageHeader,
  RibbonAction,
  RibbonSeparator,
  TextDialog,
} from "@/components/bc/page";
import { ApproveDialog } from "@/components/approve-dialog";
import { ReviseDialog } from "@/components/revise-dialog";
import { ReverseDialog, type ReverseTarget } from "@/components/reverse-dialog";
import { CardPageSkeleton } from "@/components/skeletons";
import { PartBadge, ReversedBadge, RevisedBadge, StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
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
import { cn } from "@/lib/utils";
import { useCategories, useClaimRevisions } from "@/lib/queries";
import { deleteReceipts, openReceipt as openReceiptFile } from "@/lib/receipts";
import { prepareReceipt } from "@/lib/receipt-file";
import { useReceiptUpload } from "@/lib/use-receipt-upload";
import { claimReceiptLines } from "@/lib/receipt-lines";
import { UploadBar } from "@/components/upload-bar";
import {
  categoryCap,
  checkSubmittable,
  claimAmount,
  isPartlyApproved,
  itemApproved,
  effectiveThreshold,
  claimRef,
  docRef,
  postedRef,
  db,
  errMsg,
  formatDate,
  formatINR,
  MISSING_FIELD_TEXT,
  missingField,
  needsReceipt,
  parseAmount,
  personName,
  validateReceiptFile,
  type Category,
  type Claim,
  type ClaimEvent,
  type ClaimItem,
  type Panel,
} from "@/lib/reimbursement";
import { orgDay } from "@/lib/dates";

type Dialogs = "approve" | "reject" | "revise" | null;

export function ClaimCard({ id, panel }: { id: string; panel: Panel }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { userId, isApprover, isAdmin, receiptThreshold, requiredFields, can } = useAuth();
  const [dialog, setDialog] = useState<Dialogs>(null);
  const [reversing, setReversing] = useState<ReverseTarget | null>(null);
  const [printing, setPrinting] = useState(false);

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
        .order("expense_date", { ascending: false });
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
  const catsQ = useCategories();
  const revisionsQ = useClaimRevisions(id);

  const claim = claimQ.data;
  const items = itemsQ.data ?? [];

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["claim", id] });
    void qc.invalidateQueries({ queryKey: ["claim-items", id] });
    void qc.invalidateQueries({ queryKey: ["claim-events", id] });
    void qc.invalidateQueries({ queryKey: ["claims"] });
    void qc.invalidateQueries({ queryKey: ["approvals"] });
    void qc.invalidateQueries({ queryKey: ["claim-revisions", id] });
    void qc.invalidateQueries({ queryKey: ["admin"] });
  };

  const rpc = useMutation({
    mutationFn: async (args: { fn: string; params: Record<string, unknown>; done: string }) => {
      const { error } = await db.rpc(args.fn, args.params);
      if (error) throw error;
      return args.done;
    },
    onSuccess: (done) => {
      toast.success(done);
      setDialog(null);
      refresh();
    },
    onError: (e) => toast.error(errMsg(e)),
  });

  const deleteClaim = useMutation({
    mutationFn: async () => {
      const paths = items.map((i) => i.receipt_path).filter((p): p is string => !!p);
      if (paths.length) await deleteReceipts(id, paths);
      const { error } = await db.from("claims").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Draft deleted");
      void qc.invalidateQueries({ queryKey: ["claims"] });
      void navigate({ to: panel === "admin" ? "/admin/claims" : "/app/claims" });
    },
    onError: (e) => toast.error(errMsg(e)),
  });

  if (claimQ.isLoading) return <CardPageSkeleton />;
  if (!claim) {
    return (
      <div className="space-y-2 p-6 text-sm">
        <p>This claim does not exist or you do not have access to it.</p>
        {panel === "admin" ? (
          <Link to="/admin/claims" className="text-primary underline">
            Back to claims
          </Link>
        ) : (
          <Link to="/app/claims" className="text-primary underline">
            Back to claims
          </Link>
        )}
      </div>
    );
  }

  const isOwner = claim.user_id === userId;
  const editable = isOwner && claim.status === "draft";
  const check = checkSubmittable(items, receiptThreshold, catsQ.data, requiredFields);
  const canReview = isApprover && can("approve") && !isOwner && claim.status === "submitted";
  const needsOne = (i: ClaimItem) =>
    needsReceipt(Number(i.amount), effectiveThreshold(i.category_id, catsQ.data, receiptThreshold));
  const receiptsNeeded = items.filter(needsOne).length;
  const receiptsAttached = items.filter((i) => needsOne(i) && i.receipt_path).length;
  const partial = isPartlyApproved(claim);
  const revisions = revisionsQ.data ?? [];
  const lastRevision = revisions.filter((r) => !r.reversed_at).at(-1);
  const approvalReversed = !!claim.approval_reversed_at;
  // Show claimed next to approved once anything differs, or once the claim was revised.
  const showApproved = partial || revisions.length > 0;
  const standingApproval =
    isAdmin &&
    !isOwner &&
    !approvalReversed &&
    (claim.status === "approved" || claim.status === "paid");
  const canRevise = standingApproval && can("revise");
  const canReverse = standingApproval && can("reverse");
  const approvedTotal = claimAmount(claim);
  // Reversals happen here, from the claim's own card, with a warning first.
  const userName = personName(claim.profiles);
  const expenseDate =
    items
      .map((i) => i.expense_date)
      .sort()
      .at(-1) ?? claim.created_at;
  const approvalEvent = (eventsQ.data ?? []).filter((e) => e.to_status === "approved").at(-1);
  const canReverseApproval = canReverse && !!approvalEvent;
  const reverseApproval = () => {
    if (!approvalEvent) return;
    if (lastRevision) {
      toast.error("Reverse this claim's revisions first, newest first (see Revisions below).");
      return;
    }
    const x = revisions[0]?.old_total ?? approvedTotal;
    setReversing({
      type: "approval",
      id: approvalEvent.id,
      documentNo: docRef(claim),
      date: expenseDate,
      amount: x,
      effects: [
        `${userName}'s Due goes down by ${formatINR(x)}.`,
        "The claim keeps its status and amounts, but no longer counts as due and can no longer be revised.",
      ],
    });
  };
  const reverseRevision = (rv: (typeof revisions)[number]) => {
    const diff = rv.new_total - rv.old_total;
    setReversing({
      type: "revision",
      id: rv.id,
      documentNo: docRef(claim),
      date: expenseDate,
      amount: Math.abs(diff),
      effects: [
        diff >= 0
          ? `${userName}'s Due goes down by ${formatINR(Math.abs(diff))}.`
          : `${userName}'s Due goes up by ${formatINR(Math.abs(diff))}.`,
        `The approved amount goes back from ${formatINR(rv.new_total)} to ${formatINR(rv.old_total)}, and each line returns to its amount before this revision.`,
      ],
    });
  };
  const cutLines = items.filter(
    (i) => i.approved_amount != null && Number(i.approved_amount) < Number(i.amount),
  );

  return (
    <>
      <PageHeader
        title={`${docRef(claim)} · ${claim.title}`}
        right={
          <span className="flex items-center gap-1.5">
            {approvalReversed ? (
              <ReversedBadge />
            ) : revisions.length > 0 ? (
              <RevisedBadge />
            ) : (
              partial && <PartBadge />
            )}
            <StatusBadge status={claim.status} />
          </span>
        }
      >
        {editable && (
          <>
            <RibbonAction
              icon={Send}
              tone="primary"
              disabled={!check.ok || rpc.isPending}
              title={check.ok ? undefined : check.problems.join(" ")}
              onClick={() =>
                rpc.mutate({
                  fn: "submit_claim",
                  params: { p_claim_id: id },
                  done:
                    items.length > 1
                      ? `${items.length} claims submitted for approval, one for each expense`
                      : "Claim submitted for approval",
                })
              }
            >
              Submit for approval
            </RibbonAction>
            <RibbonSeparator />
            <RibbonAction
              icon={Trash2}
              tone="danger"
              disabled={deleteClaim.isPending}
              onClick={() => {
                if (window.confirm("Delete this draft and its receipts?")) deleteClaim.mutate();
              }}
            >
              Delete
            </RibbonAction>
          </>
        )}
        {isOwner && (claim.status === "submitted" || claim.status === "rejected") && (
          <RibbonAction
            icon={Undo2}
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
          </RibbonAction>
        )}
        {canRevise && (
          <RibbonAction icon={PencilLine} onClick={() => setDialog("revise")}>
            Revise approved amount
          </RibbonAction>
        )}
        {can("receipts") && claim.status !== "draft" && items.some((i) => i.receipt_path) && (
          <RibbonAction
            icon={Printer}
            disabled={printing}
            onClick={async () => {
              setPrinting(true);
              try {
                // Loaded on demand: the PDF library is large.
                const pack = await import("@/lib/receipt-pack");
                const res = await pack.buildReceiptPdf(claimReceiptLines(claim, items));
                pack.printPdf(res.bytes);
                if (res.missing.length)
                  toast.warning(`${res.missing.length} receipt(s) could not be added`);
              } catch (e) {
                toast.error(errMsg(e));
              } finally {
                setPrinting(false);
              }
            }}
          >
            {printing ? "Preparing…" : "Print receipts"}
          </RibbonAction>
        )}
        {canReverseApproval && (
          <RibbonAction icon={RotateCcw} tone="danger" onClick={reverseApproval}>
            Reverse approval
          </RibbonAction>
        )}
        {canReview && (
          <>
            <RibbonAction icon={Check} tone="primary" onClick={() => setDialog("approve")}>
              Approve
            </RibbonAction>
            <RibbonAction icon={X} tone="danger" onClick={() => setDialog("reject")}>
              Reject
            </RibbonAction>
          </>
        )}
      </PageHeader>

      <div className="grid items-start gap-4 p-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="space-y-4">
          {approvalReversed && (
            <div className="flex gap-3 border border-red-300 bg-red-50 px-4 py-3 text-[13px] text-red-950 dark:border-red-900 dark:bg-red-950/30 dark:text-red-100">
              <Undo2 className="mt-0.5 size-4 shrink-0" />
              <div className="space-y-0.5">
                <p className="font-semibold">
                  Approval reversed in the ledger on {formatDate(claim.approval_reversed_at)}
                </p>
                <p>
                  The claim is shown as it was approved, but its approval no longer counts: the
                  ledger has a reversal entry under {docRef(claim)}, and nothing is due for it.
                </p>
              </div>
            </div>
          )}
          {lastRevision && (
            <div className="flex gap-3 border border-sky-300 bg-sky-50 px-4 py-3 text-[13px] text-sky-950 dark:border-sky-800 dark:bg-sky-950/30 dark:text-sky-100">
              <History className="mt-0.5 size-4 shrink-0" />
              <div className="space-y-0.5">
                <p className="font-semibold">
                  Revised: approved {formatINR(lastRevision.old_total)} →{" "}
                  {formatINR(lastRevision.new_total)} on {formatDate(lastRevision.created_at)}
                </p>
                <p>
                  {revisions.length > 1 ? `Revised ${revisions.length} times. ` : ""}
                  The original approval stays in the ledger; each revision adds a claim revision
                  entry under {docRef(claim)}. See Revisions below for the reasons.
                </p>
              </div>
            </div>
          )}
          {partial && (
            <div className="flex gap-3 border border-amber-300 bg-amber-50 px-4 py-3 text-[13px] text-amber-950 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-100">
              <Scissors className="mt-0.5 size-4 shrink-0" />
              <div className="space-y-0.5">
                <p className="font-semibold">
                  Part approved: {formatINR(approvedTotal)} of {formatINR(claim.total_amount)}
                </p>
                <p>
                  {formatINR(Number(claim.total_amount) - approvedTotal)} was not approved on{" "}
                  {cutLines.length} {cutLines.length === 1 ? "line" : "lines"}. The reason is shown
                  on each line below. Only the approved amount is posted to the ledger.
                </p>
              </div>
            </div>
          )}
          <FastTab title="General" summary={claim.title}>
            {editable ? (
              <div className="space-y-4">
                <FieldGrid>
                  <Field label="Claim no.">
                    {claim.claim_number ? claimRef(claim.claim_number) : "Given on submit"}
                  </Field>
                  <Field label="Created">{formatDate(claim.created_at)}</Field>
                </FieldGrid>
                <ClaimDetailsForm claim={claim} onSaved={refresh} />
              </div>
            ) : (
              <FieldGrid>
                <Field label="Claim no.">
                  <span className="font-mono text-xs">{claimRef(claim.claim_number)}</span>
                </Field>
                <Field label="Posted no.">
                  {claim.posted_number ? (
                    <span className="font-mono text-xs">{postedRef(claim.posted_number)}</span>
                  ) : (
                    "—"
                  )}
                </Field>
                <Field label="User">{personName(claim.profiles)}</Field>
                <Field label="Status">
                  <StatusBadge status={claim.status} />
                </Field>
                <Field label="Created">{formatDate(claim.created_at)}</Field>
                <Field label="Submitted">{formatDate(claim.submitted_at)}</Field>
                <Field label={claim.status === "rejected" ? "Rejected" : "Reviewed"}>
                  {claim.reviewed_at
                    ? formatDate(claim.reviewed_at)
                    : claim.status === "submitted"
                      ? "Awaiting review"
                      : "—"}
                </Field>
                <Field label="Approval">
                  {claim.auto_approved ? "Automatic" : claim.reviewed_at ? "By approver" : "—"}
                </Field>
                <Field label="Description" wide>
                  {claim.description || "—"}
                </Field>
                {claim.review_comment && (
                  <Field label="Reviewer comment" wide>
                    {claim.review_comment}
                  </Field>
                )}
              </FieldGrid>
            )}
          </FastTab>

          <FastTab
            title="Lines"
            summary={`${items.length} · ${formatINR(showApproved && !approvalReversed ? approvedTotal : claim.total_amount)}`}
          >
            <div className="-m-4">
              {items.length === 0 ? (
                <p className="px-4 py-6 text-center text-[13px] text-muted-foreground">
                  No expenses added yet.
                </p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead>Category</TableHead>
                      <TableHead>Description</TableHead>
                      <TableHead>Source</TableHead>
                      <TableHead>Receipt</TableHead>
                      <TableHead className="text-right">
                        {showApproved ? "Claimed" : "Amount"}
                      </TableHead>
                      {showApproved && <TableHead className="text-right">Approved</TableHead>}
                      {editable && <TableHead className="w-10" />}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {items.map((it) => (
                      <ItemRow
                        key={it.id}
                        item={it}
                        editable={editable}
                        onChanged={refresh}
                        threshold={receiptThreshold}
                        categories={catsQ.data ?? []}
                        showApproved={showApproved}
                      />
                    ))}
                  </TableBody>
                  <tfoot className="border-t bg-muted/40 text-[13px] font-semibold">
                    <tr>
                      <td className="px-3 py-1.5" colSpan={5}>
                        Total
                      </td>
                      <td className="px-3 py-1.5 text-right tabular-nums">
                        {formatINR(claim.total_amount)}
                      </td>
                      {showApproved && (
                        <td className="px-3 py-1.5 text-right tabular-nums">
                          {formatINR(approvedTotal)}
                        </td>
                      )}
                      {editable && <td />}
                    </tr>
                  </tfoot>
                </Table>
              )}
              {editable && userId && (
                <div className="border-t bg-muted/20 p-4">
                  <AddItemForm
                    claimId={claim.id}
                    userId={userId}
                    categories={catsQ.data ?? []}
                    onAdded={refresh}
                    threshold={receiptThreshold}
                  />
                </div>
              )}
            </div>
          </FastTab>

          {revisions.length > 0 && (
            <FastTab title="Revisions" summary={`${revisions.length}`}>
              <ol className="space-y-4 text-[13px]">
                {[...revisions].reverse().map((rv) => {
                  const up = rv.new_total > rv.old_total;
                  return (
                    <li key={rv.id} className="space-y-1.5">
                      <div className="flex flex-wrap items-baseline gap-x-2">
                        <span className="w-28 text-muted-foreground">
                          {formatDate(rv.created_at)}
                        </span>
                        <span className="font-semibold tabular-nums">
                          {formatINR(rv.old_total)} → {formatINR(rv.new_total)}
                        </span>
                        <span
                          className={cn(
                            "tabular-nums",
                            up
                              ? "text-emerald-700 dark:text-emerald-300"
                              : "text-amber-800 dark:text-amber-300",
                          )}
                        >
                          ({up ? "+" : "−"}
                          {formatINR(Math.abs(rv.new_total - rv.old_total))})
                        </span>
                        <span className="text-muted-foreground">by {personName(rv.profiles)}</span>
                        {rv.reversed_at && (
                          <span className="rounded-sm bg-muted px-1 py-px text-[11px] font-medium text-muted-foreground">
                            Reversed {formatDate(rv.reversed_at)}
                          </span>
                        )}
                        {canReverse && rv.id === lastRevision?.id && (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-6 gap-1 px-1.5 text-[12px] text-destructive"
                            onClick={() => reverseRevision(rv)}
                          >
                            <RotateCcw className="size-3.5" /> Reverse
                          </Button>
                        )}
                        {rv.comment && (
                          <span className="text-muted-foreground">— {rv.comment}</span>
                        )}
                      </div>
                      <ul className="ml-28 space-y-0.5">
                        {rv.lines.map((ln) => (
                          <li key={ln.item_id}>
                            <span className="font-medium">{ln.description}</span>:{" "}
                            <span className="tabular-nums">
                              {formatINR(ln.old)} → {formatINR(ln.new)}
                            </span>{" "}
                            <span className="text-muted-foreground">· {ln.reason}</span>
                          </li>
                        ))}
                      </ul>
                    </li>
                  );
                })}
              </ol>
            </FastTab>
          )}

          <FastTab
            title="History"
            defaultOpen={false}
            summary={`${(eventsQ.data ?? []).length} entries`}
          >
            {(eventsQ.data ?? []).length === 0 ? (
              <p className="text-[13px] text-muted-foreground">Nothing yet.</p>
            ) : (
              <ol className="space-y-2 text-[13px]">
                {(eventsQ.data ?? []).map((ev) => (
                  <li key={ev.id} className="flex flex-wrap items-center gap-2">
                    <span className="w-28 text-muted-foreground">{formatDate(ev.created_at)}</span>
                    <StatusBadge status={ev.to_status} />
                    <span>by {ev.actor_id ? personName(ev.profiles) : "automatic approval"}</span>
                    {ev.comment && <span className="text-muted-foreground">— {ev.comment}</span>}
                  </li>
                ))}
              </ol>
            )}
          </FastTab>
        </div>

        <div className="space-y-4">
          <FactBox title="Claim summary">
            <FactRow label="Status">
              <StatusBadge status={claim.status} />
            </FactRow>
            {showApproved || approvalReversed ? (
              <>
                <FactRow label="Claimed">{formatINR(claim.total_amount)}</FactRow>
                {revisions[0] && (
                  <FactRow label="First approved">{formatINR(revisions[0].old_total)}</FactRow>
                )}
                <FactRow label="Approved">
                  {approvalReversed ? (
                    <span>
                      {formatINR(0)}{" "}
                      <span className="text-xs text-muted-foreground">
                        (was {formatINR(approvedTotal)}, reversed)
                      </span>
                    </span>
                  ) : (
                    formatINR(approvedTotal)
                  )}
                </FactRow>
                {partial && (
                  <FactRow label="Not approved">
                    <span className="text-amber-800 dark:text-amber-300">
                      {formatINR(Number(claim.total_amount) - approvedTotal)}
                    </span>
                  </FactRow>
                )}
              </>
            ) : (
              <FactRow label="Total">{formatINR(claim.total_amount)}</FactRow>
            )}
            <FactRow label="Lines">{items.length}</FactRow>
            <FactRow label="Receipts">
              {receiptsNeeded === 0
                ? "None required"
                : `${receiptsAttached} of ${receiptsNeeded} attached`}
            </FactRow>
          </FactBox>
          {!isOwner && (
            <FactBox title="User">
              <FactRow label="Name">{personName(claim.profiles)}</FactRow>
              <FactRow label="Email">{claim.profiles?.email ?? "—"}</FactRow>
            </FactBox>
          )}
          {editable && (
            <FactBox title="Before you submit">
              {check.ok ? (
                <p className="text-emerald-700">Everything looks good. Use Submit for approval.</p>
              ) : (
                <ul className="list-disc space-y-1 pl-4 text-amber-800">
                  {check.problems.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              )}
            </FactBox>
          )}
        </div>
      </div>

      <ApproveDialog
        open={dialog === "approve"}
        onOpenChange={(o) => !o && setDialog(null)}
        title={`Approve ${claimRef(claim.claim_number)} · ${claim.title}`}
        items={items}
        allowCuts={can("partial_approve")}
        busy={rpc.isPending}
        onConfirm={(p) =>
          rpc.mutate({
            fn: "review_claim_lines",
            params: {
              p_claim_id: id,
              p_decision: "approved",
              p_comment: p.comment,
              p_cuts: p.cuts.length ? p.cuts : null,
            },
            done:
              p.approvedTotal < p.claimedTotal
                ? `Approved ${formatINR(p.approvedTotal)} of ${formatINR(p.claimedTotal)}`
                : "Claim approved",
          })
        }
      />
      <ReverseDialog target={reversing} onClose={() => setReversing(null)} onDone={refresh} />
      <ReviseDialog
        open={dialog === "revise"}
        onOpenChange={(o) => !o && setDialog(null)}
        title={`Revise ${docRef(claim)} · ${claim.title}`}
        items={items}
        busy={rpc.isPending}
        onConfirm={(p) =>
          rpc.mutate({
            fn: "revise_claim",
            params: { p_claim_id: id, p_changes: p.changes, p_comment: p.comment },
            done: `Revised: approved ${formatINR(p.oldTotal)} → ${formatINR(p.newTotal)}`,
          })
        }
      />
      <TextDialog
        open={dialog === "reject"}
        onOpenChange={(o) => !o && setDialog(null)}
        title={`Reject ${claimRef(claim.claim_number)}`}
        description="The user will see your comment and can fix and resubmit."
        label="Reason"
        required
        danger
        confirmLabel="Reject"
        busy={rpc.isPending}
        onConfirm={(comment) =>
          rpc.mutate({
            fn: "review_claim",
            params: { p_claim_id: id, p_decision: "rejected", p_comment: comment },
            done: "Claim rejected",
          })
        }
      />
    </>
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
    <div className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="title">Title</Label>
        <Input
          id="title"
          value={title}
          maxLength={200}
          onChange={(e) => setTitle(e.target.value)}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="desc">Purpose and notes</Label>
        <Textarea id="desc" value={description} onChange={(e) => setDescription(e.target.value)} />
      </div>
      <Button
        size="sm"
        variant="secondary"
        disabled={!dirty || save.isPending}
        onClick={() => save.mutate()}
      >
        Save changes
      </Button>
    </div>
  );
}

function ItemRow({
  item,
  editable,
  onChanged,
  threshold,
  categories,
  showApproved,
}: {
  item: ClaimItem;
  editable: boolean;
  onChanged: () => void;
  threshold: number;
  categories: Category[];
  showApproved?: boolean;
}) {
  const remove = useMutation({
    mutationFn: async () => {
      if (item.receipt_path) await deleteReceipts(item.claim_id, [item.receipt_path]);
      const { error } = await db.from("claim_items").delete().eq("id", item.id);
      if (error) throw error;
    },
    onSuccess: onChanged,
    onError: (e) => toast.error(errMsg(e)),
  });

  async function openReceipt() {
    if (!item.receipt_path) return;
    try {
      await openReceiptFile(item.claim_id, item.receipt_path);
    } catch {
      toast.error("Could not open the receipt");
    }
  }

  return (
    <TableRow>
      <TableCell className="whitespace-nowrap">{formatDate(item.expense_date)}</TableCell>
      <TableCell>{item.expense_categories?.name ?? "—"}</TableCell>
      <TableCell>
        {item.description}
        {showApproved && item.cut_reason && (
          <span className="mt-0.5 block text-[12px] text-amber-800 dark:text-amber-300">
            Cut: {item.cut_reason}
          </span>
        )}
      </TableCell>
      <TableCell>{item.source || "—"}</TableCell>
      <TableCell>
        {item.receipt_path ? (
          <button
            className="text-primary underline underline-offset-2"
            onClick={() => void openReceipt()}
          >
            View
          </button>
        ) : needsReceipt(
            Number(item.amount),
            effectiveThreshold(item.category_id, categories, threshold),
          ) ? (
          <span className="text-amber-800">Missing</span>
        ) : (
          <span className="text-muted-foreground">Not needed</span>
        )}
      </TableCell>
      <TableCell className="text-right tabular-nums">{formatINR(item.amount)}</TableCell>
      {showApproved && (
        <TableCell
          className={cn(
            "text-right tabular-nums",
            itemApproved(item) < Number(item.amount) &&
              "font-medium text-amber-800 dark:text-amber-300",
          )}
        >
          {formatINR(itemApproved(item))}
        </TableCell>
      )}
      {editable && (
        <TableCell>
          <Button
            variant="ghost"
            size="sm"
            aria-label="Remove expense"
            disabled={remove.isPending}
            onClick={() => remove.mutate()}
          >
            <Trash2 className="size-4" />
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
  threshold,
}: {
  claimId: string;
  userId: string;
  categories: Category[];
  onAdded: () => void;
  threshold: number;
}) {
  const today = orgDay();
  const { allowFutureDates, requiredFields } = useAuth();
  const [date, setDate] = useState(today);
  const [categoryId, setCategoryId] = useState("");
  const [description, setDescription] = useState("");
  const [source, setSource] = useState("");
  const [amount, setAmount] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [fileKey, setFileKey] = useState(0);
  const upload = useReceiptUpload();
  const uploadBusy = upload.state.status === "uploading";

  async function chooseFile(picked: File | null) {
    if (!picked) {
      setFile(null);
      upload.clear();
      return;
    }
    let f: File;
    try {
      f = await prepareReceipt(picked); // HEIC to JPEG, big photos shrunk
    } catch (e) {
      toast.error(errMsg(e));
      setFile(null);
      setFileKey((k) => k + 1);
      upload.clear();
      return;
    }
    const problem = validateReceiptFile(f);
    if (problem) {
      toast.error(problem);
      setFile(null);
      setFileKey((k) => k + 1);
      upload.clear();
      return;
    }
    setFile(f);
    // goes up right away; Add line waits until it has finished
    void upload.start(f, async () => claimId);
  }

  const add = useMutation({
    mutationFn: async () => {
      const value = parseAmount(amount);
      if (value === null) throw new Error("Enter a valid amount");
      if (date > today && !allowFutureDates)
        throw new Error("The expense date cannot be in the future");
      if (!description.trim()) throw new Error("Describe the expense");
      const missing = missingField({ categoryId, description, source }, requiredFields, categories);
      if (missing) throw new Error(MISSING_FIELD_TEXT[missing]);
      const cap = categoryCap(categoryId, categories);
      if (cap !== null && value > cap) {
        throw new Error(`This category allows at most ${formatINR(cap)} per expense`);
      }
      if (needsReceipt(value, effectiveThreshold(categoryId, categories, threshold)) && !file) {
        throw new Error("Attach a receipt: it is required for this amount");
      }
      let receiptPath: string | null = null;
      let itemId: string = crypto.randomUUID();
      if (file) {
        if (upload.state.status !== "done")
          throw new Error("Wait for the receipt to finish uploading");
        receiptPath = upload.state.path;
        itemId = upload.state.itemId;
      }
      const { error } = await db.from("claim_items").insert({
        id: itemId,
        claim_id: claimId,
        expense_date: date,
        category_id: categoryId || null,
        description: description.trim(),
        source: source.trim() || null,
        amount: value,
        receipt_path: receiptPath,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      upload.release();
      setDescription("");
      setSource("");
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
    <form onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-6">
      <p className="text-[13px] font-semibold sm:col-span-6">New line</p>
      <div className="space-y-1 sm:col-span-2">
        <Label htmlFor="date">Date</Label>
        <Input
          id="date"
          type="date"
          max={allowFutureDates ? undefined : today}
          value={date}
          onChange={(e) => setDate(e.target.value)}
          required
        />
      </div>
      <div className="space-y-1 sm:col-span-2">
        <Label>Category</Label>
        <Select value={categoryId} onValueChange={setCategoryId}>
          <SelectTrigger>
            <SelectValue placeholder="Choose" />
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
      <div className="space-y-1 sm:col-span-2">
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
      <div className="space-y-1 sm:col-span-4">
        <Label htmlFor="what">Description</Label>
        <Input
          id="what"
          value={description}
          maxLength={500}
          onChange={(e) => setDescription(e.target.value)}
          required
        />
      </div>
      <div className="space-y-1 sm:col-span-2">
        <Label htmlFor="source">Source</Label>
        <Input
          id="source"
          value={source}
          maxLength={120}
          onChange={(e) => setSource(e.target.value)}
          required={requiredFields.includes("source")}
        />
      </div>
      <div className="space-y-1 sm:col-span-4">
        <Label htmlFor="receipt">Receipt (JPG, PNG, WebP, HEIC or PDF, up to 10 MB)</Label>
        <Input
          key={fileKey}
          id="receipt"
          type="file"
          accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif,application/pdf"
          onChange={(e) => void chooseFile(e.target.files?.[0] ?? null)}
        />
        {upload.state.status === "uploading" && <UploadBar percent={upload.state.percent} />}
        {upload.state.status === "done" && (
          <p className="text-[12px] font-medium text-emerald-700">Receipt uploaded</p>
        )}
        {upload.state.status === "error" && (
          <p className="text-[12px] font-medium text-red-600">
            {upload.state.message}{" "}
            <button type="button" className="underline" onClick={() => upload.retry()}>
              Try again
            </button>
          </p>
        )}
      </div>
      <div className="flex items-end sm:col-span-2">
        <Button
          type="submit"
          disabled={add.isPending || (!!file && upload.state.status !== "done")}
          className="w-full"
        >
          {add.isPending
            ? "Adding…"
            : uploadBusy && upload.state.status === "uploading"
              ? `Uploading ${upload.state.percent}%`
              : "Add line"}
        </Button>
      </div>
    </form>
  );
}
