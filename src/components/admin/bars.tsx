import type { ReactNode } from "react";

import { EmptyState } from "@/components/bc/page";
import { formatINR } from "@/lib/reimbursement";
import { cn } from "@/lib/utils";

/** One bar. `key` is what a click hands back; `name` replaces the plain label where it is shown. */
export interface BarDatum {
  key: string;
  label: string;
  amount: number;
  name?: ReactNode;
}

/** ₹12.5k / ₹3.2L style labels so the scale stays short. */
function compact(n: number): string {
  const a = Math.abs(n);
  if (a >= 1e7) return `₹${(n / 1e7).toFixed(1)}Cr`;
  if (a >= 1e5) return `₹${(n / 1e5).toFixed(1)}L`;
  if (a >= 1e3) return `₹${(n / 1e3).toFixed(1)}k`;
  return `₹${Math.round(n)}`;
}

/** The next round number (such as 2, 3 or 8 times a power of ten), so the scale reads easily. */
function niceTop(max: number): number {
  if (max <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(max));
  return ([1, 1.5, 2, 3, 4, 5, 6, 8, 10].find((k) => k * p >= max) ?? 10) * p;
}

const largest = (data: BarDatum[]) => Math.max(0, ...data.map((d) => d.amount));
const share = (n: number, of: number) => `${of > 0 ? Math.max(0, (n / of) * 100) : 0}%`;
const fill = "bg-chart-1 transition-opacity [print-color-adjust:exact]";

/**
 * Rows with a bar and the amount written at its end. With `onPick` each row is a button that
 * filters the page; press it again to take the filter off.
 */
export function BarList({
  data,
  selected,
  onPick,
}: {
  data: BarDatum[];
  selected?: string | undefined;
  onPick?: (key: string) => void;
}) {
  if (data.length === 0) return <EmptyState>No spend in this view.</EmptyState>;
  const top = largest(data);
  return (
    <ul className="space-y-0.5">
      {data.map((d) => {
        const row = (
          <>
            <span className="w-32 shrink-0 truncate text-left text-[13px] sm:w-40" title={d.label}>
              {d.name ?? d.label}
            </span>
            <span className="flex min-w-0 flex-1 items-center gap-2 pr-24">
              <span
                className={cn(
                  "h-4 min-w-0.5 rounded-r",
                  fill,
                  selected && selected !== d.key && "opacity-30",
                )}
                style={{ width: share(d.amount, top) }}
              />
              <span className="-mr-24 w-22 shrink-0 text-left text-[13px] font-medium tabular-nums">
                {formatINR(d.amount)}
              </span>
            </span>
          </>
        );
        const line = "flex h-9 w-full items-center gap-3 rounded-lg px-2";
        return (
          <li key={d.key}>
            {onPick ? (
              <button
                type="button"
                aria-pressed={selected === d.key}
                onClick={() => onPick(d.key)}
                className={cn(
                  line,
                  "cursor-pointer transition-colors hover:bg-accent",
                  selected === d.key && "bg-accent",
                )}
              >
                {row}
              </button>
            ) : (
              <div className={line}>{row}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Months side by side on one scale. Point at a month for its amount, press it to filter. */
export function Columns({
  data,
  selected,
  onPick,
}: {
  data: BarDatum[];
  selected?: string | undefined;
  onPick: (key: string) => void;
}) {
  if (data.length === 0) return <EmptyState>No spend in this view.</EmptyState>;
  const top = niceTop(largest(data));
  return (
    <div className="flex gap-2">
      <div
        aria-hidden
        className="flex h-52 w-12 shrink-0 flex-col justify-between pt-6 text-right text-[11px] leading-none text-muted-foreground tabular-nums"
      >
        {[top, top / 2, 0].map((v) => (
          <span key={v}>{compact(v)}</span>
        ))}
      </div>
      <div className="min-w-0 flex-1 overflow-x-auto overflow-y-hidden">
        <div className="relative min-w-full" style={{ width: data.length * 52 }}>
          <div aria-hidden className="absolute inset-x-0 top-0 h-52 pt-6">
            <div className="flex h-full flex-col justify-between">
              <span className="border-t" />
              <span className="border-t" />
              <span className="border-t border-input" />
            </div>
          </div>
          <ul className="relative flex">
            {data.map((d) => (
              <li key={d.key} className="min-w-0 flex-1">
                <button
                  type="button"
                  aria-pressed={selected === d.key}
                  aria-label={`${d.label}: ${formatINR(d.amount)}`}
                  onClick={() => onPick(d.key)}
                  className="group block w-full cursor-pointer rounded-lg -outline-offset-2!"
                >
                  <span className="flex h-52 flex-col items-center justify-end pt-6">
                    <span
                      className="relative flex w-full items-end justify-center"
                      style={{ height: share(d.amount, top) }}
                    >
                      <span
                        className={cn(
                          "absolute -top-5 whitespace-nowrap text-[11px] font-medium tabular-nums transition-opacity",
                          data.length > 8 &&
                            selected !== d.key &&
                            "opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100",
                        )}
                      >
                        {compact(d.amount)}
                      </span>
                      <span
                        className={cn(
                          "h-full min-h-0.5 w-6 rounded-t group-hover:opacity-80",
                          fill,
                          selected && selected !== d.key && "opacity-30",
                        )}
                      />
                    </span>
                  </span>
                  <span
                    className={cn(
                      "block truncate pt-2 pb-1 text-[11px] text-muted-foreground",
                      selected === d.key && "font-semibold text-foreground",
                    )}
                  >
                    {d.label}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
