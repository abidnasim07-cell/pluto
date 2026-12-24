import { Link, useNavigate } from "@tanstack/react-router";

import { PartBadge, ReversedBadge, RevisedBadge, StatusBadge } from "@/components/status-badge";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useGradualRows } from "@/lib/use-gradual-rows";
import {
  netApproved,
  claimRef,
  docRef,
  formatDate,
  formatINR,
  isPartlyApproved,
  personName,
  sumAmounts,
  type Claim,
  type Panel,
} from "@/lib/reimbursement";

type DateKey = "created_at" | "submitted_at" | "reviewed_at";

export function ClaimsTable({
  claims,
  showEmployee,
  dateKey = "created_at",
  dateLabel = "Created",
  selectedId,
  onSelect,
  currentUserId,
  panel = "employee",
  checkedIds,
  onToggle,
  onToggleAll,
  canCheck,
}: {
  claims: Claim[];
  showEmployee?: boolean;
  dateKey?: DateKey;
  dateLabel?: string;
  selectedId?: string | null;
  onSelect?: (claim: Claim) => void;
  currentUserId?: string | null;
  panel?: Panel;
  /** Turns on the checkbox column used for bulk actions. */
  checkedIds?: ReadonlySet<string>;
  onToggle?: (id: string) => void;
  onToggleAll?: (ids: string[], checked: boolean) => void;
  canCheck?: (claim: Claim) => boolean;
}) {
  const navigate = useNavigate();
  const open = (id: string) =>
    void navigate(
      panel === "admin"
        ? { to: "/admin/claims/$id", params: { id } }
        : { to: "/app/claims/$id", params: { id } },
    );
  const rows = useGradualRows(claims);
  const selectable = !!onToggle && !!checkedIds;
  const checkable = claims.filter((c) => (canCheck ? canCheck(c) : true));
  const allChecked = checkable.length > 0 && checkable.every((c) => checkedIds?.has(c.id));
  const someChecked = checkable.some((c) => checkedIds?.has(c.id));
  const claimedTotal = sumAmounts(claims.map((c) => ({ amount: c.total_amount })));
  // Same as the Reports "Approved" figure: after cuts and revisions, nothing for a reversed approval.
  const approvedTotal = sumAmounts(claims.map((c) => ({ amount: netApproved(c) ?? 0 })));
  return (
    <Table>
      <TableHeader>
        <TableRow>
          {selectable && (
            <TableHead className="w-10">
              <Checkbox
                aria-label="Select all"
                checked={allChecked ? true : someChecked ? "indeterminate" : false}
                disabled={checkable.length === 0}
                onCheckedChange={(v) =>
                  onToggleAll?.(
                    checkable.map((c) => c.id),
                    v === true,
                  )
                }
              />
            </TableHead>
          )}
          <TableHead className="w-32">No.</TableHead>
          {showEmployee && <TableHead>User</TableHead>}
          <TableHead>Description</TableHead>
          <TableHead>{dateLabel}</TableHead>
          <TableHead className="text-right">Claimed</TableHead>
          <TableHead className="text-right">Approved</TableHead>
          <TableHead>Status</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((c) => (
          <TableRow
            key={c.id}
            data-state={selectedId === c.id ? "selected" : undefined}
            className="cursor-pointer"
            onClick={() => (onSelect ? onSelect(c) : open(c.id))}
            onDoubleClick={() => open(c.id)}
          >
            {selectable && (
              <TableCell onClick={(e) => e.stopPropagation()}>
                <Checkbox
                  aria-label={`Select ${claimRef(c.claim_number)}`}
                  checked={checkedIds?.has(c.id) ?? false}
                  disabled={canCheck ? !canCheck(c) : false}
                  onCheckedChange={() => onToggle?.(c.id)}
                />
              </TableCell>
            )}
            <TableCell>
              <Link
                to={panel === "admin" ? "/admin/claims/$id" : "/app/claims/$id"}
                params={{ id: c.id }}
                onClick={(e) => e.stopPropagation()}
                className="whitespace-nowrap font-mono text-[13px] text-primary underline-offset-2 hover:underline"
              >
                {docRef(c)}
              </Link>
              {c.posted_number ? (
                <div className="font-mono text-[11px] text-muted-foreground">
                  {claimRef(c.claim_number)}
                </div>
              ) : null}
            </TableCell>
            {showEmployee && (
              <TableCell className="whitespace-nowrap">
                {personName(c.profiles)}
                {c.user_id === currentUserId && (
                  <span className="ml-1 text-xs text-muted-foreground">(you)</span>
                )}
              </TableCell>
            )}
            <TableCell className="max-w-72 truncate" title={c.title}>
              {c.title}
            </TableCell>
            <TableCell className="whitespace-nowrap">{formatDate(c[dateKey])}</TableCell>
            <TableCell className="text-right tabular-nums">{formatINR(c.total_amount)}</TableCell>
            <TableCell className="text-right tabular-nums">
              {(() => {
                const net = netApproved(c);
                if (net === null) return <span className="text-muted-foreground">—</span>;
                return (
                  <>
                    {formatINR(net)}
                    {c.approval_reversed_at ? (
                      <div className="text-[11px] text-muted-foreground">approval reversed</div>
                    ) : net < Number(c.total_amount) ? (
                      <div className="text-[11px] text-muted-foreground">
                        {formatINR(Number(c.total_amount) - net)} not approved
                      </div>
                    ) : null}
                  </>
                );
              })()}
            </TableCell>
            <TableCell>
              <span className="flex flex-wrap items-center gap-1">
                <StatusBadge status={c.status} />
                {c.approval_reversed_at ? (
                  <ReversedBadge />
                ) : c.revised_at ? (
                  <RevisedBadge />
                ) : (
                  isPartlyApproved(c) && <PartBadge />
                )}
              </span>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
      {claims.length > 0 && (
        <tfoot className="border-t bg-muted text-sm font-semibold">
          <tr>
            <td className="px-4 py-3" colSpan={(showEmployee ? 4 : 3) + (selectable ? 1 : 0)}>
              Total · {claims.length} {claims.length === 1 ? "claim" : "claims"}
            </td>
            <td className="px-4 py-3 text-right tabular-nums">{formatINR(claimedTotal)}</td>
            <td className="px-4 py-3 text-right tabular-nums">{formatINR(approvedTotal)}</td>
            <td />
          </tr>
        </tfoot>
      )}
    </Table>
  );
}
