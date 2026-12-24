import { Plus, X } from "lucide-react";
import { useState } from "react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { fieldClass, pageWidth } from "@/components/bc/page";
import { Input } from "@/components/ui/input";
import { TEXT_FILTERS, type LedgerFilters, type ReversedFilter } from "@/lib/ledger-filter";
import { cn } from "@/lib/utils";

type Extra = (typeof TEXT_FILTERS)[number]["key"] | "amount";

const FIELD_LABEL: Record<Extra, string> = {
  ...Object.fromEntries(TEXT_FILTERS.map((t) => [t.key, t.label])),
  amount: "Amount",
} as Record<Extra, string>;

const boxCls = cn(fieldClass, "min-w-0 md:text-[13px]");

const labelCls = "text-xs text-muted-foreground";

/**
 * The row of filters above the ledger: user, dates and Reversed, then the fields that were added
 * with the "+ Filter…" button.
 */
export function LedgerFilterRow({
  filters,
  onChange,
  people,
  employee,
  onEmployee,
}: {
  filters: LedgerFilters;
  onChange: (next: LedgerFilters) => void;
  people: Array<[string, string]>;
  employee: string;
  onEmployee: (id: string) => void;
}) {
  // A field stays on the row once added, even while its box is empty. One that has a value always shows.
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
    <div
      role="group"
      aria-label="Filters"
      className={cn(
        pageWidth,
        "flex shrink-0 flex-wrap items-end gap-x-3 gap-y-2 pt-3 text-[13px] print:hidden",
      )}
    >
      <label className="space-y-1">
        <span className={labelCls}>User</span>
        <select
          value={employee}
          onChange={(e) => onEmployee(e.target.value)}
          className={cn(boxCls, "block w-44")}
        >
          <option value="">All users</option>
          {people.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </label>

      <div className="space-y-1">
        <span className={labelCls}>Expense date</span>
        <div className="flex items-center gap-1.5">
          <Input
            type="date"
            aria-label="Expense date from"
            className={cn(boxCls, "w-36")}
            value={filters.from}
            onChange={(e) => onChange({ ...filters, from: e.target.value })}
          />
          <span className="text-muted-foreground">to</span>
          <Input
            type="date"
            aria-label="Expense date to"
            className={cn(boxCls, "w-36")}
            value={filters.to}
            onChange={(e) => onChange({ ...filters, to: e.target.value })}
          />
        </div>
      </div>

      <label className="space-y-1">
        <span className={labelCls}>Reversed</span>
        <select
          value={filters.reversed}
          onChange={(e) => onChange({ ...filters, reversed: e.target.value as ReversedFilter })}
          className={cn(boxCls, "block w-52")}
        >
          <option value="">All entries</option>
          <option value="no">No (hide reversed)</option>
          <option value="yes">Yes (only reversed)</option>
        </select>
      </label>

      {shown.map((k) => (
        <div key={k} className="space-y-1">
          <span className="flex items-center justify-between gap-2">
            <span className={labelCls}>{FIELD_LABEL[k]}</span>
            <button
              type="button"
              aria-label={`Remove the ${FIELD_LABEL[k]} filter`}
              onClick={() => remove(k)}
              className="-my-1 cursor-pointer rounded-full p-1 text-muted-foreground hover:bg-secondary hover:text-foreground"
            >
              <X aria-hidden className="size-3.5" />
            </button>
          </span>
          {k === "amount" ? (
            <div className="flex items-center gap-1.5">
              <Input
                inputMode="decimal"
                aria-label="Amount from"
                placeholder="From"
                className={cn(boxCls, "w-24")}
                value={filters.amountMin}
                onChange={(e) => onChange({ ...filters, amountMin: e.target.value })}
              />
              <Input
                inputMode="decimal"
                aria-label="Amount to"
                placeholder="To"
                className={cn(boxCls, "w-24")}
                value={filters.amountMax}
                onChange={(e) => onChange({ ...filters, amountMax: e.target.value })}
              />
            </div>
          ) : (
            <Input
              aria-label={FIELD_LABEL[k]}
              autoFocus={added.includes(k) && !(filters.text[k] ?? "")}
              className={cn(boxCls, "w-40")}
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
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border border-dashed border-input px-3.5 font-medium text-primary transition-colors hover:bg-accent"
            >
              <Plus aria-hidden className="size-3.5" /> Filter…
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
      {shown.some((k) => k !== "amount") && (
        <p className="basis-full text-xs text-muted-foreground">
          In a text filter, use | for either-or (meals|fooding) and = for an exact match.
        </p>
      )}
    </div>
  );
}
