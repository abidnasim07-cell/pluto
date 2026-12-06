import { Link, useNavigate } from "@tanstack/react-router";

import { StatusBadge } from "@/components/status-badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  claimRef,
  formatDate,
  formatINR,
  personName,
  sumAmounts,
  type Claim,
  type Panel,
} from "@/lib/reimbursement";

type DateKey = "created_at" | "submitted_at" | "reviewed_at" | "paid_at";

export function ClaimsTable({
  claims,
  showEmployee,
  dateKey = "created_at",
  dateLabel = "Created",
  selectedId,
  onSelect,
  currentUserId,
  panel = "employee",
}: {
  claims: Claim[];
  showEmployee?: boolean;
  dateKey?: DateKey;
  dateLabel?: string;
  selectedId?: string | null;
  onSelect?: (claim: Claim) => void;
  currentUserId?: string | null;
  panel?: Panel;
}) {
  const navigate = useNavigate();
  const open = (id: string) =>
    void navigate(
      panel === "admin"
        ? { to: "/admin/claims/$id", params: { id } }
        : { to: "/app/claims/$id", params: { id } },
    );
  const total = sumAmounts(claims.map((c) => ({ amount: c.total_amount })));
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="w-28">No.</TableHead>
          {showEmployee && <TableHead>Employee</TableHead>}
          <TableHead>Description</TableHead>
          <TableHead>{dateLabel}</TableHead>
          <TableHead className="text-right">Amount</TableHead>
          <TableHead>Status</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {claims.map((c) => (
          <TableRow
            key={c.id}
            data-state={selectedId === c.id ? "selected" : undefined}
            className="cursor-pointer"
            onClick={() => (onSelect ? onSelect(c) : open(c.id))}
            onDoubleClick={() => open(c.id)}
          >
            <TableCell>
              <Link
                to={panel === "admin" ? "/admin/claims/$id" : "/app/claims/$id"}
                params={{ id: c.id }}
                onClick={(e) => e.stopPropagation()}
                className="font-mono text-xs text-primary underline-offset-2 hover:underline"
              >
                {claimRef(c.claim_number)}
              </Link>
            </TableCell>
            {showEmployee && (
              <TableCell>
                {personName(c.profiles)}
                {c.user_id === currentUserId && (
                  <span className="ml-1 text-xs text-muted-foreground">(you)</span>
                )}
              </TableCell>
            )}
            <TableCell className="max-w-72 truncate">{c.title}</TableCell>
            <TableCell className="whitespace-nowrap">{formatDate(c[dateKey])}</TableCell>
            <TableCell className="text-right tabular-nums">{formatINR(c.total_amount)}</TableCell>
            <TableCell>
              <StatusBadge status={c.status} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
      {claims.length > 0 && (
        <tfoot className="border-t bg-muted/40 text-[13px] font-semibold">
          <tr>
            <td className="px-3 py-1.5" colSpan={showEmployee ? 4 : 3}>
              Total · {claims.length} {claims.length === 1 ? "claim" : "claims"}
            </td>
            <td className="px-3 py-1.5 text-right tabular-nums">{formatINR(total)}</td>
            <td />
          </tr>
        </tfoot>
      )}
    </Table>
  );
}
