import { Link, Outlet, createFileRoute, useNavigate } from "@tanstack/react-router";
import { ChevronDown, LogOut, Search } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuth } from "@/lib/auth";
import { APP_NAME, db } from "@/lib/reimbursement";
import { cn } from "@/lib/utils";

// Everything under this layout needs a signed-in user. The Supabase session lives in the
// browser, so these pages render on the client only.
export const Route = createFileRoute("/_app")({
  ssr: false,
  component: AppLayout,
});

type PagePath =
  "/home" | "/claims" | "/approvals" | "/payments" | "/reports" | "/users" | "/categories";

const menuLink =
  "relative px-3.5 py-2.5 text-[13px] text-foreground/80 transition-colors hover:text-foreground hover:bg-accent/60";
const menuActive =
  "font-semibold text-foreground after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:bg-primary";

function initials(name: string): string {
  const parts = name.split(/[\s@.]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "?";
}

function AppLayout() {
  const navigate = useNavigate();
  const { session, loading, isApprover, isAdmin, roles, signOut } = useAuth();
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (!loading && !session) void navigate({ to: "/login", replace: true });
  }, [loading, session, navigate]);

  const pages = useMemo(() => {
    const list: Array<{ path: PagePath; label: string }> = [
      { path: "/home", label: "Home" },
      { path: "/claims", label: "Claims" },
    ];
    if (isApprover) list.push({ path: "/approvals", label: "Approvals" });
    if (isAdmin) {
      list.push(
        { path: "/payments", label: "Payments" },
        { path: "/reports", label: "Reports" },
        { path: "/users", label: "Users" },
        { path: "/categories", label: "Categories" },
      );
    }
    return list;
  }, [isApprover, isAdmin]);

  async function onSearch(e: FormEvent) {
    e.preventDefault();
    const text = query.trim();
    if (!text) return;
    const ref = /^rc-?(\d+)$/i.exec(text);
    if (ref?.[1]) {
      const { data } = await db
        .from("claims")
        .select("id")
        .eq("claim_number", Number(ref[1]))
        .maybeSingle();
      const id = (data as { id: string } | null)?.id;
      if (id) {
        setQuery("");
        void navigate({ to: "/claims/$id", params: { id } });
      } else {
        toast.error(`No claim ${text.toUpperCase()} found`);
      }
      return;
    }
    const hit = pages.find((p) => p.label.toLowerCase().includes(text.toLowerCase()));
    if (hit) {
      setQuery("");
      void navigate({ to: hit.path });
    } else {
      toast.error("Nothing matches that. Try a page name or a claim number like RC-0001.");
    }
  }

  if (loading || !session) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-muted-foreground">
        Loading…
      </div>
    );
  }

  const email = session.user.email ?? "";
  const fullName = (session.user.user_metadata as { full_name?: string } | undefined)?.full_name;
  const setupItems = pages.filter((p) => p.path === "/users" || p.path === "/categories");
  const mainItems = pages.filter((p) => p.path !== "/users" && p.path !== "/categories");

  return (
    <div className="min-h-screen bg-bc-page">
      <header className="bg-bc-header text-bc-header-foreground">
        <div className="flex h-11 items-center gap-4 px-4">
          <Link
            to="/home"
            className="flex items-center gap-2 text-[15px] font-semibold tracking-tight"
          >
            <span className="grid size-6 place-items-center rounded-sm bg-bc-accent text-[13px] font-bold text-bc-header">
              P
            </span>
            {APP_NAME}
          </Link>
          <form onSubmit={(e) => void onSearch(e)} className="mx-auto w-full max-w-md">
            <label className="relative block">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 opacity-60" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search pages or a claim number (RC-0001)"
                aria-label="Search"
                className="h-8 w-full rounded-sm border border-white/15 bg-white/10 pl-8 pr-3 text-[13px] text-bc-header-foreground placeholder:text-white/50 focus:border-bc-accent focus:bg-white/15 focus:outline-hidden"
              />
            </label>
          </form>
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label="Account"
              className="grid size-8 place-items-center rounded-full bg-bc-accent text-xs font-semibold text-bc-header outline-hidden focus-visible:ring-2 focus-visible:ring-white/60"
            >
              {initials(fullName || email)}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <DropdownMenuLabel className="space-y-0.5">
                <div className="text-sm">{fullName || email}</div>
                <div className="text-xs font-normal text-muted-foreground">{email}</div>
                <div className="text-xs font-normal text-muted-foreground capitalize">
                  {roles.join(", ")}
                </div>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => void signOut()}>
                <LogOut className="mr-2 size-4" />
                Sign out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      <nav className="flex flex-wrap items-center border-b bg-background px-3" aria-label="Main">
        {mainItems.map((p) => (
          <Link
            key={p.path}
            to={p.path}
            className={menuLink}
            activeProps={{ className: menuActive }}
          >
            {p.label}
          </Link>
        ))}
        {setupItems.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger className={cn(menuLink, "flex items-center gap-1 outline-hidden")}>
              Setup
              <ChevronDown className="size-3.5" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {setupItems.map((p) => (
                <DropdownMenuItem key={p.path} onSelect={() => void navigate({ to: p.path })}>
                  {p.label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </nav>

      <main>
        <Outlet />
      </main>
    </div>
  );
}
