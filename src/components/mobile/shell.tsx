import { Link, Outlet, useRouterState } from "@tanstack/react-router";
import { Home, ListChecks, Plus, User, Wallet } from "lucide-react";

import { haptic } from "@/lib/mobile";
import { cn } from "@/lib/utils";

const tab =
  "flex flex-1 flex-col items-center gap-0.5 pt-2 text-[10.5px] font-medium text-slate-400 transition-colors";
const tabOn = "text-[#1e5fa8]";

/** App-style frame for phones: content area plus a bottom tab bar with a raised Add button. */
export function MobileShell() {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const immersive = path === "/app/new";
  return (
    <div className="min-h-dvh bg-[#f5f7fa] text-slate-900 antialiased [-webkit-tap-highlight-color:transparent]">
      <main className={cn(!immersive && "pb-[calc(env(safe-area-inset-bottom)+5.5rem)]")}>
        <Outlet />
      </main>
      {!immersive && (
        <nav
          aria-label="Main"
          className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200/80 bg-white/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl"
        >
          <div className="mx-auto flex max-w-md items-start">
            <Link
              to="/app"
              activeOptions={{ exact: true }}
              className={tab}
              activeProps={{ className: tabOn }}
            >
              <Home className="size-[22px]" />
              Home
            </Link>
            <Link to="/app/claims" className={tab} activeProps={{ className: tabOn }}>
              <ListChecks className="size-[22px]" />
              Claims
            </Link>
            <Link
              to="/app/new"
              aria-label="Add expense"
              onClick={() => haptic(12)}
              className="relative -mt-5 flex flex-1 justify-center"
            >
              <span className="grid size-14 place-items-center rounded-full bg-gradient-to-br from-[#2f7fd0] to-[#1e5fa8] text-white shadow-[0_6px_16px_rgba(30,95,168,0.45)] ring-4 ring-white transition-transform active:scale-90">
                <Plus className="size-7" strokeWidth={2.5} />
              </span>
            </Link>
            <Link to="/app/payments" className={tab} activeProps={{ className: tabOn }}>
              <Wallet className="size-[22px]" />
              Payments
            </Link>
            <Link to="/app/account" className={tab} activeProps={{ className: tabOn }}>
              <User className="size-[22px]" />
              Account
            </Link>
          </div>
        </nav>
      )}
    </div>
  );
}
