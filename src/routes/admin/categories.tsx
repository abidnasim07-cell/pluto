import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Ban, CheckCircle2, Plus } from "lucide-react";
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
import { useAuth } from "@/lib/auth";
import { useCategories } from "@/lib/queries";
import { db, errMsg } from "@/lib/reimbursement";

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
      </PageHeader>
      <ListSurface>
        {rows.length === 0 ? (
          <EmptyState>{q.isLoading ? "Loading…" : "No categories yet."}</EmptyState>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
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
    </>
  );
}
