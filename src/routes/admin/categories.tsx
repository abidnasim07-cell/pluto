import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import {
  EmptyState,
  FilterTabs,
  FindBox,
  ListPage,
  ListSurface,
  PageHeader,
  PageNote,
  RibbonAction,
  RowAction,
  TextDialog,
} from "@/components/bc/page";
import { ListPageSkeleton, TableSkeleton } from "@/components/skeletons";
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
import { NoAccess } from "@/components/no-access";
import { useAuth } from "@/lib/auth";
import { useCategories } from "@/lib/queries";
import { db, errMsg, formatINR, parseAmount, type Category } from "@/lib/reimbursement";

export const Route = createFileRoute("/admin/categories")({
  head: () => ({ meta: [{ title: "Categories — Pluto" }] }),
  component: Categories,
});

function Categories() {
  const { isAdmin, loading, can, featureOn } = useAuth();
  const qc = useQueryClient();
  const q = useCategories(true, true);
  const [view, setView] = useState<"active" | "archived">("active");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [adding, setAdding] = useState(false);
  const [editingPolicy, setEditingPolicy] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const refresh = () => void qc.invalidateQueries({ queryKey: ["categories"] });

  const add = useMutation({
    mutationFn: async (raw: string): Promise<"created" | "restored"> => {
      const name = raw.trim();
      // A deleted category keeps its name for old claims, so adding the same name brings it back.
      const old = await db
        .from("expense_categories")
        .select("id")
        .eq("name", name)
        .not("deleted_at", "is", null)
        .maybeSingle();
      if (old.error) throw old.error;
      if (old.data) {
        const { error } = await db.rpc("restore_category", {
          p_category: (old.data as { id: string }).id,
        });
        if (error) throw error;
        return "restored";
      }
      const { error } = await db.from("expense_categories").insert({ name });
      if (error) throw error;
      return "created";
    },
    onSuccess: (how) => {
      setAdding(false);
      if (how === "restored")
        toast.success("This name was in Archived, so that category is restored.");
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

  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await db.rpc("remove_category", { p_category: id });
      if (error) throw error;
      return data as "deleted" | "archived";
    },
    onSuccess: (how) => {
      toast.success(
        how === "archived" ? "Category is in use, so it was moved to Archived" : "Category deleted",
      );
      setDeleting(false);
      setSelectedId(null);
      refresh();
    },
    onError: (e) => toast.error(errMsg(e)),
  });

  const restore = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db.rpc("restore_category", { p_category: id });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Category restored");
      setSelectedId(null);
      setView("active");
      refresh();
    },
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

  if (loading) return <ListPageSkeleton />;
  if (!isAdmin) return <PageNote>Only admins can open this page.</PageNote>;
  if (!can("setup")) return <NoAccess right="setup" featureOn={featureOn} />;

  const all = q.data ?? [];
  const archived = all.filter((c) => !!c.deleted_at);
  const inView = view === "archived" ? archived : all.filter((c) => !c.deleted_at);
  const words = filter.trim().toLowerCase();
  const rows = inView.filter((c) => c.name.toLowerCase().includes(words));
  const sel = inView.find((c) => c.id === selectedId);
  const inArchive = view === "archived";

  return (
    <ListPage>
      <PageHeader title="Expense categories">
        {!inArchive && (
          <RibbonAction icon={Plus} tone="primary" onClick={() => setAdding(true)}>
            New
          </RibbonAction>
        )}
      </PageHeader>
      <FilterTabs
        value={view}
        onChange={(v) => {
          setView(v);
          setSelectedId(null);
        }}
        tabs={[
          { id: "active", label: "Categories", count: all.length - archived.length },
          { id: "archived", label: "Archived", count: archived.length },
        ]}
        right={<FindBox label="Find a category" value={filter} onChange={setFilter} />}
      />
      <ListSurface>
        {q.isLoading ? (
          <TableSkeleton />
        ) : rows.length === 0 ? (
          <EmptyState>
            {inView.length > 0
              ? "No category matches."
              : inArchive
                ? "Nothing archived. A category that is in use goes here when you delete it."
                : "No categories yet."}
          </EmptyState>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Receipt from</TableHead>
                <TableHead>Max per expense</TableHead>
                <TableHead>Approval</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((c) => (
                <TableRow key={c.id}>
                  <TableCell
                    className={
                      c.is_active ? "font-medium" : "font-medium text-muted-foreground line-through"
                    }
                  >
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
                  <TableCell>
                    {c.deleted_at ? "Archived" : c.is_active ? "Active" : "Disabled"}
                  </TableCell>
                  <TableCell className="py-1 text-right whitespace-nowrap">
                    {c.deleted_at ? (
                      <RowAction
                        label={`Restore ${c.name}`}
                        disabled={restore.isPending}
                        onClick={() => restore.mutate(c.id)}
                      >
                        Restore
                      </RowAction>
                    ) : (
                      <>
                        <RowAction
                          label={`Edit policy of ${c.name}`}
                          onClick={() => {
                            setSelectedId(c.id);
                            setEditingPolicy(true);
                          }}
                        >
                          Edit policy
                        </RowAction>
                        <RowAction
                          label={`${c.is_active ? "Disable" : "Enable"} ${c.name}`}
                          disabled={setActive.isPending}
                          onClick={() => setActive.mutate({ id: c.id, active: !c.is_active })}
                        >
                          {c.is_active ? "Disable" : "Enable"}
                        </RowAction>
                        <RowAction
                          label={`Delete ${c.name}`}
                          tone="danger"
                          disabled={remove.isPending}
                          onClick={() => {
                            setSelectedId(c.id);
                            setDeleting(true);
                          }}
                        >
                          Delete
                        </RowAction>
                      </>
                    )}
                  </TableCell>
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
        <DeleteCategoryDialog
          key={`del-${sel.id}-${deleting}`}
          category={sel}
          open={deleting}
          onOpenChange={setDeleting}
          busy={remove.isPending}
          onConfirm={() => remove.mutate(sel.id)}
        />
      )}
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
    </ListPage>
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
          <DialogDescription>Leave a box empty to use the default.</DialogDescription>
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
            <span>Always needs manual approval</span>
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

/** Confirms a delete and says how many existing lines use the category (they keep its name). */
function DeleteCategoryDialog({
  category,
  open,
  onOpenChange,
  busy,
  onConfirm,
}: {
  category: Category;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  busy: boolean;
  onConfirm: () => void;
}) {
  const usage = useQuery({
    queryKey: ["category-usage", category.id],
    enabled: open,
    queryFn: async () => {
      const [items, vendor] = await Promise.all([
        db
          .from("claim_items")
          .select("id", { count: "exact", head: true })
          .eq("category_id", category.id),
        db
          .from("vendor_payments")
          .select("id", { count: "exact", head: true })
          .eq("category_id", category.id),
      ]);
      if (items.error) throw items.error;
      if (vendor.error) throw vendor.error;
      return { items: items.count ?? 0, vendor: vendor.count ?? 0 };
    },
  });
  const used = (usage.data?.items ?? 0) + (usage.data?.vendor ?? 0);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Delete {category.name}?</DialogTitle>
          <DialogDescription>
            {used > 0
              ? "It is in use, so it will be moved to Archived instead of being deleted."
              : "It is not used anywhere, so it will be deleted for good."}
          </DialogDescription>
        </DialogHeader>
        <div className="text-sm">
          {usage.isLoading ? (
            <p className="text-muted-foreground">Checking where it is used…</p>
          ) : usage.isError ? (
            <p className="text-muted-foreground">Could not check where it is used.</p>
          ) : used === 0 ? (
            <p>No claim or vendor payment uses it.</p>
          ) : (
            <p>
              It is used on{" "}
              {[
                usage.data!.items > 0 &&
                  `${usage.data!.items} expense line${usage.data!.items === 1 ? "" : "s"}`,
                usage.data!.vendor > 0 &&
                  `${usage.data!.vendor} vendor payment${usage.data!.vendor === 1 ? "" : "s"}`,
              ]
                .filter(Boolean)
                .join(" and ")}
              . Those keep showing &ldquo;{category.name}&rdquo; and the ledger and reports do not
              change. You can restore it from the Archived tab.
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="destructive" disabled={busy || usage.isLoading} onClick={onConfirm}>
            {busy ? "Please wait…" : used > 0 ? "Move to Archived" : "Delete category"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
