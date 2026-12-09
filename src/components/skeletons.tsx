import { useRouterState } from "@tanstack/react-router";
import type { CSSProperties } from "react";

import { cn } from "@/lib/utils";

/**
 * Loading placeholders that keep the final page's shape, so content fades in where it will
 * sit instead of the page jumping when data arrives. The shimmer lives in styles.css
 * (`.skeleton`) and stops for people who prefer reduced motion.
 */
export function Bone({ className, style }: { className?: string; style?: CSSProperties }) {
  return <div aria-hidden className={cn("skeleton rounded-sm", className)} style={style} />;
}

/** Same frame as PageHeader: title, optional subtitle and an action ribbon. */
export function PageHeaderSkeleton({ ribbon = true }: { ribbon?: boolean }) {
  return (
    <div className="border-b bg-background">
      <div className="space-y-1.5 px-6 pt-4 pb-2">
        <Bone className="h-6 w-48" />
        <Bone className="h-3 w-32" />
      </div>
      {ribbon && (
        <div className="flex gap-2 px-6 pt-1 pb-2.5">
          <Bone className="h-5 w-24" />
          <Bone className="h-5 w-20" />
          <Bone className="h-5 w-28" />
        </div>
      )}
    </div>
  );
}

/** Same footprint as a Cue tile. */
export function CueSkeleton() {
  return (
    <div className="flex min-h-24 min-w-44 flex-1 flex-col justify-between border border-l-4 border-l-muted bg-bc-tile px-4 py-3">
      <Bone className="h-6 w-16" />
      <div className="space-y-1.5">
        <Bone className="h-3 w-24" />
        <Bone className="h-2.5 w-16" />
      </div>
    </div>
  );
}

export function CueRowSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="flex flex-wrap gap-3">
      {Array.from({ length: count }, (_, i) => (
        <CueSkeleton key={i} />
      ))}
    </div>
  );
}

// Varied widths so the rows read like text, not a grid of identical blocks.
const WIDTHS = ["w-20", "w-32", "w-24", "w-40", "w-16", "w-28"];

/** Table placeholder: a header row and a few body rows. Use inside a ListSurface. */
export function TableSkeleton({ rows = 6, cols = 5 }: { rows?: number; cols?: number }) {
  return (
    <div role="status" aria-label="Loading" className="w-full">
      <div className="flex gap-6 border-b px-4 py-2.5">
        {Array.from({ length: cols }, (_, c) => (
          <Bone key={c} className={cn("h-3", c === cols - 1 ? "ml-auto w-16" : "w-20")} />
        ))}
      </div>
      {Array.from({ length: rows }, (_, r) => (
        <div key={r} className="flex items-center gap-6 border-b px-4 py-3 last:border-b-0">
          {Array.from({ length: cols }, (_, c) => (
            <Bone
              key={c}
              className={cn(
                "h-3.5",
                c === cols - 1 ? "ml-auto w-16" : WIDTHS[(r + c) % WIDTHS.length],
              )}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

/** Generic list page: header, a row of filter tabs and a table. */
export function ListPageSkeleton() {
  return (
    <>
      <PageHeaderSkeleton />
      <div className="m-6 border bg-background">
        <TableSkeleton />
      </div>
    </>
  );
}

/** Dashboard / home: header, tiles and a short table. */
export function DashboardSkeleton() {
  return (
    <>
      <PageHeaderSkeleton ribbon={false} />
      <div className="space-y-8 p-6">
        <section className="space-y-3">
          <Bone className="h-4 w-36" />
          <CueRowSkeleton />
        </section>
        <section className="space-y-2">
          <Bone className="h-4 w-44" />
          <div className="border bg-background">
            <TableSkeleton rows={4} />
          </div>
        </section>
      </div>
    </>
  );
}

/** Card page (one claim): header, a field section and a lines table. */
export function CardPageSkeleton() {
  return (
    <>
      <PageHeaderSkeleton />
      <div className="space-y-4 p-6">
        <div className="border bg-background">
          <div className="border-b bg-muted/40 px-3 py-2.5">
            <Bone className="h-4 w-24" />
          </div>
          <div className="grid gap-x-10 gap-y-3 p-4 md:grid-cols-2">
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="flex items-center gap-3">
                <Bone className="h-3 w-28" />
                <Bone className={cn("h-3", WIDTHS[i % WIDTHS.length])} />
              </div>
            ))}
          </div>
        </div>
        <div className="border bg-background">
          <TableSkeleton rows={3} />
        </div>
      </div>
    </>
  );
}

/**
 * Whole desktop frame while the session loads: the same header and menu bar heights as
 * PanelShell, so nothing moves when the real shell takes over.
 */
export function ShellSkeleton({ dark = false }: { dark?: boolean }) {
  return (
    <div className="min-h-screen bg-bc-page" role="status" aria-label="Loading">
      <div className={cn("h-11", dark ? "bg-neutral-950" : "bg-bc-header")}>
        <div className="flex h-11 items-center gap-4 px-4">
          <div className={cn("size-7 rounded-lg", dark ? "bg-bc-accent" : "bg-neutral-950")} />
          <div className={cn("h-3.5 w-16 rounded-sm", dark ? "bg-white/20" : "bg-black/15")} />
          <div
            className={cn(
              "mx-auto h-9 w-full max-w-md rounded-full",
              dark ? "bg-white/10" : "bg-white/50",
            )}
          />
          <div className={cn("size-8 rounded-full", dark ? "bg-white/20" : "bg-black/15")} />
        </div>
      </div>
      <div className="flex h-[41px] items-center gap-6 border-b bg-background px-6">
        {[16, 20, 24, 16, 20].map((w, i) => (
          <Bone key={i} className="h-3" style={{ width: `${w * 4}px` }} />
        ))}
      </div>
      <DashboardSkeleton />
    </div>
  );
}

/** Phone app screen: large title and a few rounded cards. */
export function MobileScreenSkeleton() {
  return (
    <div
      className="min-h-dvh bg-bc-page px-4 pt-[calc(env(safe-area-inset-top)+1.25rem)]"
      role="status"
      aria-label="Loading"
    >
      <Bone className="h-7 w-32 rounded-lg" />
      <div className="mt-5 space-y-3">
        <Bone className="h-36 rounded-3xl" />
        <Bone className="h-[68px] rounded-xl" />
        <Bone className="h-[68px] rounded-xl" />
        <Bone className="h-[68px] rounded-xl" />
      </div>
    </div>
  );
}

/** Shown by the router while a page's code loads: the right placeholder for where it is going. */
export function PendingPage() {
  const path = useRouterState({ select: (s) => s.location.pathname });
  // Phone or desktop is chosen by CSS, not JS, so the server and the first client render match.
  if (path.startsWith("/app"))
    return (
      <>
        <div className="md:hidden">
          <MobileScreenSkeleton />
        </div>
        <div className="hidden md:block">
          <ListPageSkeleton />
        </div>
      </>
    );
  if (path.startsWith("/admin")) return <ListPageSkeleton />;
  return <div className="min-h-screen bg-bc-page" />;
}
