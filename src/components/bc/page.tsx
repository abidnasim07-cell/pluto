import { ChevronDown, Search, type LucideIcon } from "lucide-react";
import { useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

/** Side gutters and widest line of every page, shared by the title area and the content under it. */
export const pageWidth = "mx-auto w-full max-w-[1680px] px-4 sm:px-6 lg:px-8";

/** A native select or date box in a filter row or a form. */
export const fieldClass =
  "h-9 rounded-lg border border-input bg-background px-2.5 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** Page title with the page's actions beside it. */
export function PageHeader({
  title,
  subtitle,
  right,
  children,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  right?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div
      className={cn(pageWidth, "flex shrink-0 flex-wrap items-center gap-x-6 gap-y-3 pt-6 pb-2")}
    >
      <div className="min-w-0 flex-1 basis-64">
        <h1 className="font-display text-[28px] font-bold leading-tight tracking-tight break-words">
          {title}
        </h1>
        {subtitle && <div className="mt-0.5 text-sm text-muted-foreground">{subtitle}</div>}
      </div>
      {right}
      {children && <div className="flex flex-wrap items-center gap-2 print:hidden">{children}</div>}
    </div>
  );
}

export function RibbonAction({
  icon: Icon,
  children,
  onClick,
  disabled,
  tone = "default",
  title,
}: {
  icon?: LucideIcon;
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  tone?: "default" | "primary" | "danger";
  title?: string | undefined;
}) {
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      onClick={onClick}
      className={cn(ribbonButton, RIBBON_TONE[tone])}
    >
      {Icon && <Icon aria-hidden className="size-4 shrink-0" />}
      {children}
    </button>
  );
}

const RIBBON_TONE = {
  default: "border-border bg-background hover:border-input hover:bg-accent",
  primary: "border-transparent bg-primary text-primary-foreground hover:bg-primary/90",
  danger: "border-border bg-background text-destructive hover:border-destructive/40",
};

/** Same look as a RibbonAction, for a button that opens a menu. */
export const ribbonButton =
  "inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border border-border bg-background px-3.5 text-[13px] font-medium transition-colors hover:bg-accent disabled:pointer-events-none disabled:opacity-45";

export function RibbonSeparator() {
  return <span className="mx-1 h-5 w-px bg-border" aria-hidden />;
}

/** Collapsible section of a card page. */
export function FastTab({
  title,
  summary,
  defaultOpen = true,
  actions,
  flush,
  children,
}: {
  title: string;
  summary?: ReactNode;
  defaultOpen?: boolean;
  actions?: ReactNode;
  /** No padding around the content, for a table that reaches the edges. */
  flush?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="overflow-hidden rounded-2xl border bg-background">
      <div className="flex flex-wrap items-center justify-between gap-2 pr-4">
        <h2 className="min-w-0 flex-1">
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((o) => !o)}
            className="flex w-full cursor-pointer items-center gap-2 px-5 py-4 text-left -outline-offset-2!"
          >
            <span className="text-[15px] font-semibold">{title}</span>
            <ChevronDown
              aria-hidden
              className={cn(
                "size-4 text-muted-foreground transition-transform",
                !open && "-rotate-90",
              )}
            />
            {!open && summary && (
              <span className="truncate text-[13px] text-muted-foreground">{summary}</span>
            )}
          </button>
        </h2>
        {open && actions}
      </div>
      {open && <div className={flush ? "border-t" : "px-5 pt-1 pb-5"}>{children}</div>}
    </section>
  );
}

export function FieldGrid({ children }: { children: ReactNode }) {
  return <dl className="grid gap-x-12 gap-y-3 md:grid-cols-2">{children}</dl>;
}

export function Field({
  label,
  children,
  wide,
}: {
  label: string;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <div className={cn("flex items-baseline gap-3", wide && "md:col-span-2")}>
      <dt className="w-36 shrink-0 text-[13px] text-muted-foreground">{label}</dt>
      <dd className="min-w-0 flex-1 text-sm break-words">{children}</dd>
    </div>
  );
}

/** Large figures side by side on one card. A figure with onClick opens its details. */
export interface Stat {
  label: string;
  value: ReactNode;
  caption?: ReactNode;
  tone?: "default" | "attention" | undefined;
  onClick?: () => void;
}

export function StatStrip({ stats, className }: { stats: Stat[]; className?: string }) {
  return (
    <div
      className={cn(
        // the 1px gaps show the border colour between the cells, however they wrap
        "grid grid-cols-2 gap-px overflow-hidden rounded-2xl border bg-border sm:grid-cols-3 lg:auto-cols-fr lg:grid-flow-col lg:grid-cols-none print:break-inside-avoid",
        className,
      )}
    >
      {stats.map((s) => {
        const body = (
          <>
            <span className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
              {s.tone === "attention" && (
                <span aria-hidden className="size-2 shrink-0 rounded-full bg-rust" />
              )}
              {s.label}
            </span>
            <span className="mt-1 block truncate font-display text-[26px] font-bold leading-tight tracking-tight">
              {s.value}
            </span>
            {s.caption && (
              <span className="mt-0.5 block text-[13px] text-muted-foreground">{s.caption}</span>
            )}
          </>
        );
        const cell = "min-w-0 bg-background px-5 py-4 text-left";
        return s.onClick ? (
          <button
            key={s.label}
            type="button"
            onClick={s.onClick}
            className={cn(
              cell,
              "cursor-pointer transition-colors hover:bg-accent -outline-offset-2!",
            )}
          >
            {body}
          </button>
        ) : (
          <div key={s.label} className={cell}>
            {body}
          </div>
        );
      })}
    </div>
  );
}

/** Activity tile on the user's home page. */
export function Cue({
  label,
  value,
  caption,
  tone = "default",
  onClick,
  className,
}: {
  label: string;
  value: ReactNode;
  caption?: ReactNode;
  tone?: "default" | "attention" | "good";
  onClick?: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        className,
        "group flex min-h-24 min-w-44 flex-1 flex-col justify-between border border-l-4 bg-bc-tile px-4 py-3 text-left transition-shadow hover:shadow-md",
        tone === "default" && "border-l-bc-accent",
        tone === "attention" && "border-l-orange-600",
        tone === "good" && "border-l-emerald-600",
      )}
    >
      <span className="text-2xl font-light leading-none tracking-tight">{value}</span>
      <span>
        <span className="block text-[13px] font-medium group-hover:underline">{label}</span>
        {caption && <span className="block text-xs text-muted-foreground">{caption}</span>}
      </span>
    </button>
  );
}

const BANNER_TONE = {
  red: "border-red-200 bg-red-50 text-red-950 dark:border-red-900 dark:bg-red-950/30 dark:text-red-100",
  amber:
    "border-amber-200 bg-amber-50 text-amber-950 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-100",
  sky: "border-sky-200 bg-sky-50 text-sky-950 dark:border-sky-800 dark:bg-sky-950/30 dark:text-sky-100",
  green:
    "border-emerald-200 bg-emerald-50 text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-100",
};

/** Something to know about the document on this page. */
export function Banner({
  icon: Icon,
  tone,
  title,
  children,
}: {
  icon: LucideIcon;
  tone: keyof typeof BANNER_TONE;
  title: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("flex gap-3 rounded-2xl border px-5 py-4 text-sm", BANNER_TONE[tone])}>
      <Icon aria-hidden className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0 space-y-1">
        <p className="font-semibold">{title}</p>
        <div className="max-w-[130ch]">{children}</div>
      </div>
    </div>
  );
}

export function SectionTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <h2 className="text-[15px] font-semibold">{children}</h2>
      {right}
    </div>
  );
}

/** Row of view filters with counts, above a list. */
export function FilterTabs<T extends string>({
  tabs,
  value,
  onChange,
  right,
}: {
  tabs: Array<{ id: T; label: string; count?: number }>;
  value: T;
  onChange: (id: T) => void;
  /** Search box or other controls at the end of the row. */
  right?: ReactNode;
}) {
  return (
    <div
      className={cn(
        pageWidth,
        "flex shrink-0 flex-wrap items-center justify-between gap-3 pt-3 print:hidden",
      )}
    >
      <div role="group" aria-label="View" className="flex flex-wrap gap-1">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-pressed={value === t.id}
            onClick={() => onChange(t.id)}
            className={cn(
              "h-9 cursor-pointer rounded-full px-3.5 text-[13px] font-medium transition-colors",
              value === t.id
                ? "bg-foreground text-background"
                : "text-muted-foreground hover:bg-foreground/5 hover:text-foreground",
            )}
          >
            {t.label}
            {t.count !== undefined && (
              <span className="ml-1.5 text-xs tabular-nums">{t.count}</span>
            )}
          </button>
        ))}
      </div>
      {right}
    </div>
  );
}

/** The search box at the end of a list's filter row. */
export function FindBox({
  label,
  value,
  onChange,
  className,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  className?: string;
}) {
  return (
    <div className={cn("relative w-full sm:w-72 print:hidden", className)}>
      <Search
        aria-hidden
        className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
      />
      <input
        type="search"
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={cn(fieldClass, "w-full rounded-full pl-9 placeholder:text-muted-foreground")}
      />
    </div>
  );
}

/** A page made of one list. On a desktop window only the list scrolls (see styles.css). */
export function ListPage({ children }: { children: ReactNode }) {
  return <div data-fit-viewport="">{children}</div>;
}

export function ListSurface({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn(pageWidth, "fit-grow pt-3 pb-6")}>
      <div className={cn("fit-card overflow-hidden rounded-2xl border bg-background", className)}>
        {children}
      </div>
    </div>
  );
}

/** Takes the place of a page that cannot be shown to this person. */
export function PageNote({ children }: { children: ReactNode }) {
  return <p className={cn(pageWidth, "py-10 text-sm")}>{children}</p>;
}

/** White rounded surface for a table or a short list inside a page. */
export function Panel({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("overflow-hidden rounded-2xl border bg-background", className)}>
      {children}
    </div>
  );
}

/** Small button at the end of a table row. */
export function RowAction({
  children,
  label,
  onClick,
  disabled,
  tone = "default",
}: {
  children: ReactNode;
  /** Full name for screen readers, with the row it belongs to. */
  label: string;
  onClick: () => void;
  disabled?: boolean;
  tone?: "default" | "danger";
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "h-8 cursor-pointer whitespace-nowrap rounded-full px-3 text-[13px] font-medium transition-colors hover:bg-secondary disabled:pointer-events-none disabled:opacity-45",
        tone === "danger" ? "text-destructive" : "text-primary",
      )}
    >
      {children}
    </button>
  );
}

export function EmptyState({ children }: { children: ReactNode }) {
  return <p className="px-4 py-12 text-center text-sm text-muted-foreground">{children}</p>;
}

/** Round initials next to a person's name. Decorative: the name is always written beside it. */
export function Avatar({ name, className }: { name: string; className?: string }) {
  const parts = name.split(/[\s@.]+/).filter(Boolean);
  const text = ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "?";
  return (
    <span
      aria-hidden
      className={cn(
        "inline-grid size-7 shrink-0 place-items-center rounded-full bg-secondary text-[11px] font-semibold text-secondary-foreground",
        className,
      )}
    >
      {text}
    </span>
  );
}

/** Asks before something that changes who can sign in or removes a draft. */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  busy,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel: string;
  busy?: boolean;
  onConfirm: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="destructive" disabled={busy} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Confirmation dialog that collects a short text (comment, payment reference, …). */
export function TextDialog({
  open,
  onOpenChange,
  title,
  description,
  label,
  required,
  confirmLabel,
  danger,
  busy,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string | undefined;
  label: string;
  required?: boolean;
  confirmLabel: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: (text: string) => void;
}) {
  const [text, setText] = useState("");
  const [touched, setTouched] = useState(false);
  const missing = required && !text.trim();
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setText("");
          setTouched(false);
        }
        onOpenChange(next);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <label className="space-y-1.5 text-[13px]">
          <span className="font-medium">
            {label}
            {required && " *"}
          </span>
          <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} />
          {touched && missing && (
            <span className="block text-xs text-destructive">This is required.</span>
          )}
        </label>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            variant={danger ? "destructive" : "default"}
            disabled={busy}
            onClick={() => {
              setTouched(true);
              if (missing) return;
              onConfirm(text.trim());
              setText("");
              setTouched(false);
            }}
          >
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
