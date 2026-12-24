import { useRouterState } from "@tanstack/react-router";
import type { CSSProperties } from "react";

import { pageWidth } from "@/components/bc/page";
import { cn } from "@/lib/utils";

/**
 * Loading placeholders that keep the final page's shape, so content fades in where it will
 * sit instead of the page jumping when data arrives. The shimmer lives in styles.css
 * (`.skeleton`) and stops for people who prefer reduced motion.
 */
export function Bone({ className, style }: { className?: string; style?: CSSProperties }) {
  return <div aria-hidden className={cn("skeleton rounded-sm", className)} style={style} />;
}

/** Same frame as PageHeader: title with the page's actions beside it. */
export function PageHeaderSkeleton({ ribbon = true }: { ribbon?: boolean }) {
  return (
    <div className={cn(pageWidth, "flex items-center justify-between gap-6 pt-6 pb-2")}>
      <Bone className="my-1 h-7 w-52" />
      {ribbon && (
        <div className="flex gap-2">
          <Bone className="h-9 w-24 rounded-full" />
          <Bone className="h-9 w-36 rounded-full" />
        </div>
      )}
    </div>
  );
}

/** Same footprint as a StatStrip. */
export function StatStripSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border bg-border sm:grid-cols-3 lg:auto-cols-fr lg:grid-flow-col lg:grid-cols-none">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="space-y-2.5 bg-background px-5 py-4">
          <Bone className="h-3.5 w-20" />
          <Bone className="h-7 w-28" />
          <Bone className="h-3.5 w-16" />
        </div>
      ))}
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
      <div className="flex gap-6 border-b bg-muted px-4 py-3.5">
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
      <div className={cn(pageWidth, "flex gap-2 pt-3")}>
        <Bone className="h-9 w-16 rounded-full" />
        <Bone className="h-9 w-28 rounded-full" />
        <Bone className="h-9 w-24 rounded-full" />
      </div>
      <div className={cn(pageWidth, "pt-3")}>
        <div className="overflow-hidden rounded-2xl border bg-background">
          <TableSkeleton />
        </div>
      </div>
    </>
  );
}

/** Admin dashboard: the dark greeting, figures and a short table. */
export function AdminDashboardSkeleton() {
  return (
    <>
      <div className="bg-ink">
        <div
          className={cn(pageWidth, "flex min-h-64 flex-col justify-center gap-5 lg:h-80 lg:py-0")}
        >
          <Bone className="h-12 w-96 max-w-full opacity-20" />
          <Bone className="h-6 w-72 opacity-20" />
          <Bone className="h-11 w-40 rounded-full opacity-20" />
        </div>
      </div>
      <div className={cn(pageWidth, "space-y-8 pt-6")}>
        <StatStripSkeleton />
        <div className="overflow-hidden rounded-2xl border bg-background">
          <TableSkeleton rows={4} />
        </div>
      </div>
    </>
  );
}

/** Dashboard / home: header, tiles and a short table. */
export function DashboardSkeleton() {
  return (
    <>
      <PageHeaderSkeleton ribbon={false} />
      <div className={cn(pageWidth, "space-y-8 pt-4")}>
        <section className="space-y-3">
          <Bone className="h-4 w-36" />
          <CueRowSkeleton />
        </section>
        <section className="space-y-2">
          <Bone className="h-4 w-44" />
          <div className="overflow-hidden rounded-2xl border bg-background">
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
      <div className={cn(pageWidth, "space-y-4 pt-3")}>
        <StatStripSkeleton />
        <div className="overflow-hidden rounded-2xl border bg-background">
          <div className="px-5 pt-4">
            <Bone className="h-4 w-24" />
          </div>
          <div className="grid gap-x-12 gap-y-3 p-5 md:grid-cols-2">
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="flex items-center gap-3">
                <Bone className="h-3 w-28" />
                <Bone className={cn("h-3", WIDTHS[i % WIDTHS.length])} />
              </div>
            ))}
          </div>
        </div>
        <div className="overflow-hidden rounded-2xl border bg-background">
          <TableSkeleton rows={3} />
        </div>
      </div>
    </>
  );
}

/**
 * Whole desktop frame while the session loads: the same bar heights as the real frame, so nothing
 * moves when it takes over. `admin` is the dark single bar, otherwise the user's amber one.
 */
export function ShellSkeleton({ admin = false }: { admin?: boolean }) {
  const path = useRouterState({ select: (s) => s.location.pathname });
  if (admin)
    return (
      <div className="min-h-screen bg-bc-page" role="status" aria-label="Loading">
        <div className="bg-ink">
          <div className={cn(pageWidth, "flex h-15 items-center gap-6")}>
            <div className="h-8 w-6 rounded-lg bg-white/20" />
            <div className="h-4 w-14 rounded-sm bg-white/20" />
            {[64, 56, 72, 48].map((w, i) => (
              <div key={i} className="h-3 rounded-sm bg-white/10" style={{ width: w }} />
            ))}
            <div className="ml-auto size-9 rounded-full bg-white/20" />
          </div>
        </div>
        {/^\/admin\/?$/.test(path) ? <AdminDashboardSkeleton /> : <ListPageSkeleton />}
      </div>
    );
  return (
    <div className="min-h-screen bg-bc-page" role="status" aria-label="Loading">
      <div className="flex h-11 items-center gap-4 bg-bc-header px-4">
        <div className="size-7 rounded-lg bg-neutral-950" />
        <div className="h-3.5 w-16 rounded-sm bg-black/15" />
        <div className="mx-auto h-9 w-full max-w-md rounded-full bg-white/50" />
        <div className="size-8 rounded-full bg-black/15" />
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
  if (/^\/admin\/?$/.test(path)) return <AdminDashboardSkeleton />;
  if (/^\/admin\/claims\/./.test(path)) return <CardPageSkeleton />;
  if (path.startsWith("/admin")) return <ListPageSkeleton />;
  return <div className="min-h-screen bg-bc-page" />;
}
