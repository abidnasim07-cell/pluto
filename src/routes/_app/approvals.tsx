import { useQuery } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";

import { StatusBadge } from "@/components/status-badge";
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
import { claimRef, db, formatDate, formatINR, personName, type Claim } from "@/lib/reimbursement";

export const Route = createFileRoute("/_app/approvals")({
  head: () => ({ meta: [{ title: "Approvals — Pluto Reimbursements" }] }),
  component: Approvals,
});

function Approvals() {
  const { isApprover, userId, loading } = useAuth();

  const pending = useQuery({
    queryKey: ["approvals", "pending"],
    enabled: isApprover,
    queryFn: async () => {
      const { data, error } = await db
        .from("claims")
        .select("*, profiles!claims_user_id_fkey(full_name, email)")
        .eq("status", "submitted")
        .order("submitted_at", { ascending: true });
      if (error) throw error;
      return (data ?? []) as Claim[];
    },
  });

  const recent = useQuery({
    queryKey: ["approvals", "recent"],
    enabled: isApprover,
    queryFn: async () => {
      const { data, error } = await db
        .from("claims")
        .select("*, profiles!claims_user_id_fkey(full_name, email)")
        .in("status", ["approved", "rejected", "paid"])
        .order("reviewed_at", { ascending: false })
        .limit(15);
      if (error) throw error;
      return (data ?? []) as Claim[];
    },
  });

  if (loading) return null;
  if (!isApprover) return <p className="text-sm">You do not have access to approvals.</p>;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Approvals</h1>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Waiting for your review</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {pending.isLoading ? (
            <p className="px-6 pb-6 text-sm text-muted-foreground">Loading…</p>
          ) : (pending.data ?? []).length === 0 ? (
            <p className="px-6 pb-6 text-sm text-muted-foreground">
              Nothing is waiting. You are all caught up.
            </p>
          ) : (
            <ClaimTable
              claims={pending.data ?? []}
              userId={userId}
              dateKey="submitted_at"
              dateLabel="Submitted"
            />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Recently reviewed</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {(recent.data ?? []).length === 0 ? (
            <p className="px-6 pb-6 text-sm text-muted-foreground">No reviewed claims yet.</p>
          ) : (
            <ClaimTable
              claims={recent.data ?? []}
              userId={userId}
              dateKey="reviewed_at"
              dateLabel="Reviewed"
            />
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function ClaimTable({
  claims,
  userId,
  dateKey,
  dateLabel,
}: {
  claims: Claim[];
  userId: string | null;
  dateKey: "submitted_at" | "reviewed_at";
  dateLabel: string;
}) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Claim</TableHead>
          <TableHead>Employee</TableHead>
          <TableHead>Title</TableHead>
          <TableHead>{dateLabel}</TableHead>
          <TableHead className="text-right">Total</TableHead>
          <TableHead>Status</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {claims.map((c) => (
          <TableRow key={c.id}>
            <TableCell className="font-mono text-xs">{claimRef(c.claim_number)}</TableCell>
            <TableCell>
              {personName(c.profiles)}
              {c.user_id === userId && (
                <span className="ml-1 text-xs text-muted-foreground">(you)</span>
              )}
            </TableCell>
            <TableCell>
              <Link
                to="/claims/$id"
                params={{ id: c.id }}
                className="font-medium underline-offset-4 hover:underline"
              >
                {c.title}
              </Link>
            </TableCell>
            <TableCell>{formatDate(c[dateKey])}</TableCell>
            <TableCell className="text-right">{formatINR(c.total_amount)}</TableCell>
            <TableCell>
              <StatusBadge status={c.status} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
