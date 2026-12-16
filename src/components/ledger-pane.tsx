import { Plus, X } from "lucide-react";
import { useState } from "react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  TEXT_FILTERS,
  type LedgerFilters,
  type LedgerView,
  type ReversedFilter,
} from "@/lib/ledger-filter";
import { cn } from "@/lib/utils";

type Extra = (typeof TEXT_FILTERS)[number]["key"] | "amount";

const FIELD_LABEL: Record<Extra, string> = {
  ...Object.fromEntries(TEXT_FILTERS.map((t) => [t.key, t.label])),
  amount: "Amount",
} as Record<Extra, string>;

const inputCls = "h-7 px-2 text-[13px]";

/**
 * The left side of the ledger, like a Business Central list page: the Views, then "Filter list by"
 * with the fields that are in use and a "+ Filter…" button to add another one.
 */
export function LedgerPane({
  views,
  filters,
  onChange,
  people,
  employee,
  onEmployee,
}: {
  views: Array<{ id: LedgerView; label: string; count: number }>;
  filters: LedgerFilters;
  onChange: (next: LedgerFilters) => void;
  people: Array<[string, string]>;
  employee: string;
  onEmployee: (id: string) => void;
}) {
  // A field stays on the pane once added, even while its box is empty. One that has a value always shows.
  const [added, setAdded] = useState<Extra[]>([]);
  const withValue: Extra[] = [
    ...TEXT_FILTERS.map((t) => t.key).filter((k) => (filters.text[k] ?? "").trim()),
    ...(filters.amountMin.trim() || filters.amountMax.trim() ? (["amount"] as Extra[]) : []),
  ];
  const shown = [...new Set<Extra>([...added, ...withValue])];
  const available = (Object.keys(FIELD_LABEL) as Extra[]).filter((k) => !shown.includes(k));

  const setText = (k: Extra, v: string) =>
    onChange({ ...filters, text: { ...filters.text, [k]: v } });
  const remove = (k: Extra) => {
    setAdded((a) => a.filter((x) => x !== k));
    if (k === "amount") onChange({ ...filters, amountMin: "", amountMax: "" });
    else {
      const text = { ...filters.text };
      delete text[k];
      onChange({ ...filters, text });
    }
  };

  return (
    <aside
      aria-label="Views and filters"
      className="flex max-h-72 w-full shrink-0 flex-col gap-3 overflow-y-auto border-b bg-background p-3 text-[13px] lg:max-h-none lg:w-60 lg:border-r lg:border-b-0 print:hidden"
    >
      <section>
        <h2 className="mb-1 text-sm font-semibold">Views</h2>
        <ul>
          {views.map((v) => (
            <li key={v.id}>
              <button
                type="button"
                aria-current={filters.view === v.id ? "true" : undefined}
                onClick={() =>
                  // The Reversals view is made of reversed entries, so it must not be hidden by the default.
                  onChange({
                    ...filters,
                    view: v.id,
                    reversed:
                      v.id === "reversal" && filters.reversed === "no" ? "" : filters.reversed,
                  })
                }
                className={cn(
                  "flex w-full items-center justify-between border-l-2 px-2 py-1 text-left transition-colors hover:bg-accent",
                  filters.view === v.id
                    ? "border-primary bg-accent/60 font-semibold text-primary"
                    : "border-transparent",
                )}
              >
                <span>{v.label}</span>
                <span className="text-xs tabular-nums text-muted-foreground">{v.count}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="space-y-2 border-t pt-3">
        <h2 className="text-sm font-semibold">Filter list by:</h2>

        <label className="block space-y-0.5">
          <span className="text-xs text-muted-foreground">User</span>
          <select
            value={employee}
            onChange={(e) => onEmployee(e.target.value)}
            className={cn(inputCls, "w-full rounded-md border border-input bg-transparent")}
          >
            <option value="">All users</option>
            {people.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>

        <div className="space-y-0.5">
          <span className="text-xs text-muted-foreground">Posting date</span>
          <div className="flex items-center gap-1">
            <Input
              type="date"
              aria-label="Posting date from"
              className={cn(inputCls, "min-w-0 flex-1")}
              value={filters.from}
              onChange={(e) => onChange({ ...filters, from: e.target.value })}
            />
            <span className="text-muted-foreground">–</span>
            <Input
              type="date"
              aria-label="Posting date to"
              className={cn(inputCls, "min-w-0 flex-1")}
              value={filters.to}
              onChange={(e) => onChange({ ...filters, to: e.target.value })}
            />
          </div>
        </div>

        <label className="block space-y-0.5">
          <span className="text-xs text-muted-foreground">Reversed</span>
          <select
            value={filters.reversed}
            onChange={(e) => onChange({ ...filters, reversed: e.target.value as ReversedFilter })}
            className={cn(inputCls, "w-full rounded-md border border-input bg-transparent")}
          >
            <option value="">(blank: all entries)</option>
            <option value="no">No (hide reversed and reversal entries)</option>
            <option value="yes">Yes (only reversed and reversal entries)</option>
          </select>
        </label>

        {shown.map((k) => (
          <div key={k} className="space-y-0.5">
            <div className="flex items-center justify-between">
              <span className="text-xs text-muted-foreground">{FIELD_LABEL[k]}</span>
              <button
                type="button"
                aria-label={`Remove the ${FIELD_LABEL[k]} filter`}
                onClick={() => remove(k)}
                className="rounded-sm p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <X className="size-3" />
              </button>
            </div>
            {k === "amount" ? (
              <div className="flex items-center gap-1">
                <Input
                  inputMode="decimal"
                  aria-label="Amount from"
                  placeholder="From"
                  className={cn(inputCls, "min-w-0 flex-1")}
                  value={filters.amountMin}
                  onChange={(e) => onChange({ ...filters, amountMin: e.target.value })}
                />
                <span className="text-muted-foreground">–</span>
                <Input
                  inputMode="decimal"
                  aria-label="Amount to"
                  placeholder="To"
                  className={cn(inputCls, "min-w-0 flex-1")}
                  value={filters.amountMax}
                  onChange={(e) => onChange({ ...filters, amountMax: e.target.value })}
                />
              </div>
            ) : (
              <Input
                aria-label={FIELD_LABEL[k]}
                autoFocus={added.includes(k) && !(filters.text[k] ?? "")}
                className={inputCls}
                value={filters.text[k] ?? ""}
                onChange={(e) => setText(k, e.target.value)}
              />
            )}
          </div>
        ))}

        {available.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="inline-flex items-center gap-1.5 rounded-sm border border-dashed px-2 py-1 text-primary hover:bg-accent"
              >
                <Plus className="size-3.5" /> Filter…
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {available.map((k) => (
                <DropdownMenuItem key={k} onSelect={() => setAdded((a) => [...a, k])}>
                  {FIELD_LABEL[k]}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <p className="text-[11px] leading-snug text-muted-foreground">
          In a text filter, use | for either-or (meals|fooding) and = for an exact match.
        </p>
      </section>
    </aside>
  );
}
