import { Link, Outlet, useRouterState } from "@tanstack/react-router";
import { Home, ListChecks, Plus, User, Wallet } from "lucide-react";

import { NotificationLive } from "@/components/notification-bell";
import { OfflineBanner } from "@/components/mobile/offline-banner";
import { useAuth } from "@/lib/auth";
import { useOfflineSync } from "@/lib/expense-queue";
import { haptic } from "@/lib/mobile";
import { cn } from "@/lib/utils";

const tab =
  "group flex flex-1 flex-col items-center gap-0.5 pt-2 text-[10.5px] font-medium text-muted-foreground transition-colors data-[status=active]:font-semibold data-[status=active]:text-foreground";
const pill =
  "grid h-8 w-14 place-items-center rounded-full transition-colors group-data-[status=active]:bg-[#FDB813]";

/** App-style frame for phones: content area plus a bottom tab bar with a raised Add button. */
export function MobileShell() {
  const { userId } = useAuth();
  useOfflineSync(userId);
  const path = useRouterState({ select: (s) => s.location.pathname });
  const immersive = path === "/app/new";
  return (
    <div className="min-h-dvh bg-bc-page text-foreground antialiased [-webkit-tap-highlight-color:transparent]">
      <NotificationLive />
      <OfflineBanner />
      <main className={cn(!immersive && "pb-[calc(env(safe-area-inset-bottom)+5.5rem)]")}>
        <Outlet />
      </main>
      {!immersive && (
        <nav
          aria-label="Main"
          className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl"
        >
          <div className="mx-auto flex max-w-md items-start">
            <Link to="/app" activeOptions={{ exact: true }} className={tab}>
              <span className={pill}>
                <Home className="size-[22px]" />
              </span>
              Home
            </Link>
            <Link to="/app/claims" className={tab}>
              <span className={pill}>
                <ListChecks className="size-[22px]" />
              </span>
              Claims
            </Link>
            <Link
              to="/app/new"
              aria-label="Add expense"
              onClick={() => haptic(12)}
              className="relative -mt-5 flex flex-1 justify-center"
            >
              <span className="grid size-14 place-items-center rounded-full bg-neutral-950 text-[#FDB813] shadow-[0_6px_16px_rgba(0,0,0,0.3)] ring-4 ring-bc-page dark:bg-[#FDB813] dark:text-neutral-950 transition-transform active:scale-90">
                <Plus className="size-7" strokeWidth={2.5} />
              </span>
            </Link>
            <Link to="/app/payments" className={tab}>
              <span className={pill}>
                <Wallet className="size-[22px]" />
              </span>
              Payments
            </Link>
            <Link to="/app/account" className={tab}>
              <span className={pill}>
                <User className="size-[22px]" />
              </span>
              Account
            </Link>
          </div>
        </nav>
      )}
    </div>
  );
}
