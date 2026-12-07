import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Ban, CheckCircle2, Plus, SlidersHorizontal } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import {
  EmptyState,
  ListSurface,
  PageHeader,
  RibbonAction,
  TextDialog,
} from "@/components/bc/page";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/lib/auth";
import { useCategories } from "@/lib/queries";
import { db, errMsg, formatINR, parseAmount, type Category } from "@/lib/reimbursement";

export const Route = createFileRoute("/admin/categories")({
  head: () => ({ meta: [{ title: "Categories — Pluto" }] }),
  component: Categories,
});

function Categories() {
  const { isAdmin, loading } = useAuth();
  const qc = useQueryClient();
  const q = useCategories(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [editingPolicy, setEditingPolicy] = useState(false);

  const refresh = () => void qc.invalidateQueries({ queryKey: ["categories"] });

  const add = useMutation({
    mutationFn: async (name: string) => {
      const { error } = await db.from("expense_categories").insert({ name });
      if (error) throw error;
    },
    onSuccess: () => {
      setAdding(false);
      refresh();
    },
    onError: (e) => toast.error(errMsg(e)),
  });
  const setActive = useMutation({
    mutationFn: async (a: { id: string; active: boolean }) => {
      const { error } = await db
        .from("expense_categories")
        .update({ is_active: a.active })
        .eq("id", a.id);
      if (error) throw error;
    },
    onSuccess: refresh,
    onError: (e) => toast.error(errMsg(e)),
  });

  const savePolicy = useMutation({
    mutationFn: async (a: {
      id: string;
      receipt: number | null;
      max: number | null;
      manual: boolean;
    }) => {
      const { error } = await db.rpc("update_category_policy", {
        p_category: a.id,
        p_receipt_threshold: a.receipt,
        p_max_amount: a.max,
        p_manual_approval: a.manual,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      setEditingPolicy(false);
      toast.success("Category policy saved");
      refresh();
    },
    onError: (e) => toast.error(errMsg(e)),
  });

  if (loading) return null;
  if (!isAdmin) return <p className="p-6 text-sm">Only admins can open this page.</p>;

  const rows = q.data ?? [];
  const sel = rows.find((c) => c.id === selectedId);

  return (
    <>
      <PageHeader
        title="Expense categories"
        subtitle="Disabled categories can no longer be chosen on new expenses"
      >
        <RibbonAction icon={Plus} tone="primary" onClick={() => setAdding(true)}>
          New
        </RibbonAction>
        <RibbonAction
          icon={sel?.is_active === false ? CheckCircle2 : Ban}
          disabled={!sel || setActive.isPending}
          onClick={() => sel && setActive.mutate({ id: sel.id, active: !sel.is_active })}
        >
          {sel?.is_active === false ? "Enable" : "Disable"}
        </RibbonAction>
        <RibbonAction
          icon={SlidersHorizontal}
          disabled={!sel}
          onClick={() => setEditingPolicy(true)}
        >
          Edit policy
        </RibbonAction>
      </PageHeader>
      <ListSurface>
        {rows.length === 0 ? (
          <EmptyState>{q.isLoading ? "Loading…" : "No categories yet."}</EmptyState>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Receipt from</TableHead>
                <TableHead>Max per expense</TableHead>
                <TableHead>Approval</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((c) => (
                <TableRow
                  key={c.id}
                  className="cursor-pointer"
                  data-state={c.id === selectedId ? "selected" : undefined}
                  onClick={() => setSelectedId(c.id)}
                >
                  <TableCell className={c.is_active ? "" : "text-muted-foreground line-through"}>
                    {c.name}
                  </TableCell>
                  <TableCell className="tabular-nums">
                    {c.receipt_threshold == null ? (
                      <span className="text-muted-foreground">Organisation default</span>
                    ) : (
                      formatINR(c.receipt_threshold)
                    )}
                  </TableCell>
                  <TableCell className="tabular-nums">
                    {c.max_amount == null ? (
                      <span className="text-muted-foreground">No limit</span>
                    ) : (
                      formatINR(c.max_amount)
                    )}
                  </TableCell>
                  <TableCell>
                    {c.manual_approval ? (
                      "Always manual"
                    ) : (
                      <span className="text-muted-foreground">Follows auto approval</span>
                    )}
                  </TableCell>
                  <TableCell>{c.is_active ? "Active" : "Disabled"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </ListSurface>
      <TextDialog
        open={adding}
        onOpenChange={setAdding}
        title="New category"
        label="Name"
        required
        confirmLabel="Create"
        busy={add.isPending}
        onConfirm={(name) => add.mutate(name)}
      />
      {sel && (
        <PolicyDialog
          key={`${sel.id}-${editingPolicy}`}
          category={sel}
          open={editingPolicy}
          onOpenChange={setEditingPolicy}
          busy={savePolicy.isPending}
          onSave={(v) => savePolicy.mutate({ id: sel.id, ...v })}
        />
      )}
    </>
  );
}

function PolicyDialog({
  category,
  open,
  onOpenChange,
  busy,
  onSave,
}: {
  category: Category;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  busy: boolean;
  onSave: (v: { receipt: number | null; max: number | null; manual: boolean }) => void;
}) {
  const [receipt, setReceipt] = useState(category.receipt_threshold?.toString() ?? "");
  const [max, setMax] = useState(category.max_amount?.toString() ?? "");
  const [manual, setManual] = useState(!!category.manual_approval);

  function submit() {
    // blank = use the default. A receipt value of 0 means "always needs a receipt".
    const r = receipt.trim() === "" ? null : receipt.trim() === "0" ? 0 : parseAmount(receipt);
    const m = max.trim() === "" ? null : parseAmount(max);
    if (receipt.trim() !== "" && r === null) {
      toast.error("Enter a valid receipt amount");
      return;
    }
    if (max.trim() !== "" && m === null) {
      toast.error("Enter a valid maximum amount");
      return;
    }
    onSave({ receipt: r, max: m, manual });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{category.name} policy</DialogTitle>
          <DialogDescription>
            These rules apply to every expense in this category. Leave a field empty to use the
            organisation default.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="cat-receipt">Receipt required from (₹)</Label>
            <Input
              id="cat-receipt"
              inputMode="decimal"
              placeholder="Organisation default"
              value={receipt}
              onChange={(e) => setReceipt(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">Enter 0 to always ask for a receipt.</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cat-max">Maximum per expense (₹)</Label>
            <Input
              id="cat-max"
              inputMode="decimal"
              placeholder="No limit"
              value={max}
              onChange={(e) => setMax(e.target.value)}
            />
          </div>
          <label className="flex items-start gap-2 text-sm">
            <Checkbox checked={manual} onCheckedChange={(v) => setManual(v === true)} />
            <span>
              Always needs manual approval
              <span className="block text-xs text-muted-foreground">
                Claims with this category are never auto approved.
              </span>
            </span>
          </label>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button disabled={busy} onClick={submit}>
            Save policy
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
