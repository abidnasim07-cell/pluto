import { Link } from "@tanstack/react-router";
import { ChevronRight, Scissors } from "lucide-react";

import { claimAmount, docRef, formatINR, recentlyCut, type Claim } from "@/lib/reimbursement";
import { cn } from "@/lib/utils";

/**
 * Tells the user that some of their claims were approved for less than they claimed, with a link
 * to each claim, where the reason for every cut line is shown.
 */
export function CutNotice({ claims, mobile }: { claims: Claim[]; mobile?: boolean }) {
  const cut = recentlyCut(claims).slice(0, 3);
  if (cut.length === 0) return null;
  return (
    <section
      className={cn(
        "border border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-100",
        mobile ? "rounded-3xl p-4" : "px-4 py-3",
      )}
    >
      <p className="flex items-center gap-2 text-[13px] font-semibold">
        <Scissors className="size-4 shrink-0" />
        {cut.length === 1
          ? cut[0]!.revised_at
            ? "A claim's approved amount was revised"
            : "A claim was part approved"
          : `${cut.length} claims were part approved or revised`}
      </p>
      <ul className="mt-2 divide-y divide-amber-200 dark:divide-amber-900">
        {cut.map((c) => (
          <li key={c.id}>
            <Link
              to="/app/claims/$id"
              params={{ id: c.id }}
              className="flex items-center gap-2 py-1.5 text-[13px] hover:underline"
            >
              <span className="min-w-0 flex-1 truncate">
                <span className="font-mono text-xs">{docRef(c)}</span> · {c.title}
              </span>
              <span className="shrink-0 tabular-nums">
                {c.revised_at ? "Revised to " : ""}
                {formatINR(claimAmount(c))} of {formatINR(c.total_amount)}
              </span>
              <ChevronRight className="size-3.5 shrink-0" />
            </Link>
          </li>
        ))}
      </ul>
      <p className="mt-1 text-[12px] opacity-80">Open a claim to see the reason for each line.</p>
    </section>
  );
}
