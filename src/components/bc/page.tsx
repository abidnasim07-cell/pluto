import { ChevronDown, ChevronRight, type LucideIcon } from "lucide-react";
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

/** Page title area with the action ribbon underneath, like a Business Central page. */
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
    <div className="border-b bg-background">
      <div className="flex flex-wrap items-center justify-between gap-3 px-6 pt-4 pb-2">
        <div className="min-w-0">
          <h1 className="truncate text-xl font-semibold leading-tight">{title}</h1>
          {subtitle && <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p>}
        </div>
        {right}
      </div>
      {children && (
        <div className="flex flex-wrap items-center gap-0.5 px-4 pb-1 print:hidden">{children}</div>
      )}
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
      className={cn(
        "inline-flex items-center gap-1.5 rounded-sm px-2.5 py-1.5 text-[13px] transition-colors hover:bg-accent disabled:pointer-events-none disabled:opacity-40",
        tone === "primary" && "font-semibold text-primary",
        tone === "danger" && "text-destructive",
      )}
    >
      {Icon && <Icon className="size-4" />}
      {children}
    </button>
  );
}

export function RibbonSeparator() {
  return <span className="mx-1 h-5 w-px bg-border" aria-hidden />;
}

/** Collapsible section of a card page. */
export function FastTab({
  title,
  summary,
  defaultOpen = true,
  actions,
  children,
}: {
  title: string;
  summary?: ReactNode;
  defaultOpen?: boolean;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <section className="border bg-background">
      <div className="flex items-center justify-between gap-2 border-b bg-muted/40 pr-2">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
          className="flex flex-1 items-center gap-2 px-3 py-2 text-left"
        >
          <Chevron className="size-4 text-muted-foreground" />
          <span className="text-sm font-semibold">{title}</span>
          {!open && summary && <span className="text-xs text-muted-foreground">{summary}</span>}
        </button>
        {open && actions}
      </div>
      {open && <div className="p-4">{children}</div>}
    </section>
  );
}

export function FieldGrid({ children }: { children: ReactNode }) {
  return <dl className="grid gap-x-10 gap-y-2.5 md:grid-cols-2">{children}</dl>;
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
      <dd className="min-w-0 flex-1 text-[13px] break-words">{children}</dd>
    </div>
  );
}

export function FactBox({ title, children }: { title: string; children: ReactNode }) {
  return (
    <aside className="border bg-background">
      <h3 className="border-b bg-muted/40 px-3 py-2 text-sm font-semibold">{title}</h3>
      <div className="space-y-2 p-3 text-[13px]">{children}</div>
    </aside>
  );
}

export function FactRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right font-medium">{children}</span>
    </div>
  );
}

/** Activity tile, like a Business Central cue. */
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

export function SectionTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex items-center justify-between">
      <h2 className="text-sm font-semibold">{children}</h2>
      {right}
    </div>
  );
}

/** Row of view filters with counts, like the filter tabs on a list page. */
export function FilterTabs<T extends string>({
  tabs,
  value,
  onChange,
}: {
  tabs: Array<{ id: T; label: string; count?: number }>;
  value: T;
  onChange: (id: T) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1 border-b bg-background px-6">
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          onClick={() => onChange(t.id)}
          className={cn(
            "-mb-px border-b-2 px-3 py-2 text-[13px] transition-colors",
            value === t.id
              ? "border-primary font-semibold text-primary"
              : "border-transparent text-muted-foreground hover:text-foreground",
          )}
        >
          {t.label}
          {t.count !== undefined && <span className="ml-1.5 text-xs opacity-70">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function ListSurface({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("m-6 border bg-background", className)}>{children}</div>;
}

export function EmptyState({ children }: { children: ReactNode }) {
  return <p className="px-4 py-8 text-center text-[13px] text-muted-foreground">{children}</p>;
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
