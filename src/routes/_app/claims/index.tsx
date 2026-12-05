import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";

import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useAuth } from "@/lib/auth";
import { claimRef, db, formatDate, formatINR, type Claim } from "@/lib/reimbursement";

export const Route = createFileRoute("/_app/claims/")({
  head: () => ({ meta: [{ title: "My claims — Pluto Reimbursements" }] }),
  component: MyClaims,
});

function MyClaims() {
  const navigate = useNavigate();
  const { userId } = useAuth();

  const claims = useQuery({
    queryKey: ["claims", "mine", userId],
    enabled: !!userId,
    queryFn: async () => {
      const { data, error } = await db
        .from("claims")
        .select("*")
        .eq("user_id", userId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as Claim[];
    },
  });

  const create = useMutation({
    mutationFn: async () => {
      const { data, error } = await db
        .from("claims")
        .insert({ title: "New expense claim" })
        .select("id")
        .single();
      if (error) throw error;
      return (data as { id: string }).id;
    },
    onSuccess: (id) => void navigate({ to: "/claims/$id", params: { id } }),
    onError: (e) => toast.error(e instanceof Error ? e.message : "Could not create claim"),
  });

  const list = claims.data ?? [];
  const pending = list
    .filter((c) => c.status === "submitted")
    .reduce((a, c) => a + Number(c.total_amount), 0);
  const approved = list
    .filter((c) => c.status === "approved")
    .reduce((a, c) => a + Number(c.total_amount), 0);
  const paid = list
    .filter((c) => c.status === "paid")
    .reduce((a, c) => a + Number(c.total_amount), 0);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">My claims</h1>
        <Button onClick={() => create.mutate()} disabled={create.isPending}>
          New claim
        </Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        {[
          ["Awaiting approval", pending],
          ["Approved, to be paid", approved],
          ["Paid", paid],
        ].map(([label, value]) => (
          <Card key={label as string}>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">{label}</CardTitle>
            </CardHeader>
            <CardContent className="text-2xl font-semibold">
              {formatINR(value as number)}
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardContent className="p-0">
          {claims.isLoading ? (
            <p className="p-6 text-sm text-muted-foreground">Loading…</p>
          ) : claims.error ? (
            <p className="p-6 text-sm text-destructive">Could not load your claims.</p>
          ) : list.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">
              You have no claims yet. Create one to start adding expenses.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Claim</TableHead>
                  <TableHead>Title</TableHead>
                  <TableHead>Created</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell className="font-mono text-xs">{claimRef(c.claim_number)}</TableCell>
                    <TableCell>
                      <Link
                        to="/claims/$id"
                        params={{ id: c.id }}
                        className="font-medium underline-offset-4 hover:underline"
                      >
                        {c.title}
                      </Link>
                    </TableCell>
                    <TableCell>{formatDate(c.created_at)}</TableCell>
                    <TableCell className="text-right">{formatINR(c.total_amount)}</TableCell>
                    <TableCell>
                      <StatusBadge status={c.status} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
