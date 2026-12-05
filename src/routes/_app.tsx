import { Link, Outlet, createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";

import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";

// Everything under this layout needs a signed-in user. The Supabase session lives in the
// browser, so these pages render on the client only.
export const Route = createFileRoute("/_app")({
  ssr: false,
  component: AppLayout,
});

const linkClass =
  "rounded-md px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground";
const activeClass = "bg-muted text-foreground";

function AppLayout() {
  const navigate = useNavigate();
  const { session, loading, isApprover, isAdmin, signOut } = useAuth();

  useEffect(() => {
    if (!loading && !session) void navigate({ to: "/login", replace: true });
  }, [loading, session, navigate]);

  if (loading || !session) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-muted-foreground">
        Loading…
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-muted/30">
      <header className="border-b bg-background">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-2 px-4 py-3">
          <span className="mr-4 text-base font-semibold">Pluto Reimbursements</span>
          <nav className="flex flex-1 flex-wrap items-center gap-1">
            <Link to="/claims" className={linkClass} activeProps={{ className: activeClass }}>
              My claims
            </Link>
            {isApprover && (
              <Link to="/approvals" className={linkClass} activeProps={{ className: activeClass }}>
                Approvals
              </Link>
            )}
            {isAdmin && (
              <Link to="/admin" className={linkClass} activeProps={{ className: activeClass }}>
                Admin
              </Link>
            )}
          </nav>
          <span className="hidden text-sm text-muted-foreground sm:inline">
            {session.user.email}
          </span>
          <Button variant="outline" size="sm" onClick={() => void signOut()}>
            Sign out
          </Button>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-6">
        <Outlet />
      </main>
    </div>
  );
}
