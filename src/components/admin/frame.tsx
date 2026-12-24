import { Link, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import { ChevronDown, KeyRound, LogOut, Search } from "lucide-react";
import { Suspense, lazy, useEffect, useState } from "react";

import { OrbitMark } from "@/components/admin/brand";
import { pageWidth } from "@/components/bc/page";
import type { NavItem } from "@/components/panel-shell";
import { ChangePasswordDialog } from "@/components/change-password-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuth } from "@/lib/auth";
import type { Command } from "@/lib/commands";
import { usePendingApprovals } from "@/lib/queries";
import { APP_NAME } from "@/lib/reimbursement";
import { cn } from "@/lib/utils";

// Loaded just after the page, so it is ready by the time someone searches.
const loadPalette = () => import("@/components/admin/command-palette");
const CommandPalette = lazy(() => loadPalette().then((m) => ({ default: m.CommandPalette })));

const navLink =
  "inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-[13.5px] font-medium text-white/75 transition-colors hover:bg-white/10 hover:text-white aria-[current=page]:bg-white aria-[current=page]:text-ink";
const navActive = "bg-white text-ink hover:bg-white hover:text-ink";

const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

/** The admin panel: one bar on top with every page, search and the account; no side menu. */
export function AdminFrame({ items, commands }: { items: NavItem[]; commands: Command[] }) {
  const navigate = useNavigate();
  const { session, userId, orgName, fullName, signOut } = useAuth();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const [searching, setSearching] = useState(false);
  const [everSearched, setEverSearched] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const pending = usePendingApprovals(true);
  const waiting = (pending.data ?? []).filter((c) => c.user_id !== userId).length;

  const openSearch = () => {
    setEverSearched(true);
    setSearching(true);
  };
  useEffect(() => {
    const idle = setTimeout(() => void loadPalette(), 1200);
    return () => clearTimeout(idle);
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if ((k === "k" && (e.ctrlKey || e.metaKey)) || (k === "/" && !isTyping(e.target))) {
        // A dialog that is already open keeps the keyboard.
        if (document.querySelector('[role="dialog"]')) return;
        e.preventDefault();
        openSearch();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const email = session?.user.email ?? "";
  const name = fullName || email;
  const main = items.filter((p) => !p.setup);
  const setup = items.filter((p) => p.setup);
  const inSetup = setup.some((p) => path.startsWith(p.path));

  return (
    <div className="fit-shell min-h-screen bg-bc-page print:block! print:h-auto!">
      <a
        href="#main"
        className="fixed left-4 top-3 z-50 -translate-y-20 rounded-full bg-white px-4 py-2 text-sm font-semibold text-ink focus:translate-y-0"
      >
        Skip to content
      </a>
      <header className="admin-bar sticky top-0 z-40 shrink-0 bg-ink text-white print:hidden">
        <div
          className={cn(pageWidth, "flex min-h-15 flex-wrap items-center gap-x-2 lg:flex-nowrap")}
        >
          <Link
            to="/admin"
            aria-label={`${APP_NAME} home`}
            className="mr-3 flex h-15 items-center gap-2.5"
          >
            <OrbitMark />
            <span className="font-display text-xl font-bold tracking-tight">{APP_NAME}</span>
          </Link>

          <nav
            aria-label="Main"
            className="no-scrollbar order-last flex w-full items-center gap-0.5 overflow-x-auto pb-3 lg:order-none lg:w-auto lg:pb-0"
          >
            {main.map((p) => (
              <Link
                key={p.path}
                to={p.path}
                activeOptions={{ exact: p.path === "/admin" }}
                className={navLink}
              >
                {p.label}
                {p.path === "/admin/approvals" && waiting > 0 && (
                  <span className="grid h-5 min-w-5 place-items-center rounded-full bg-peach px-1.5 text-[11.5px] font-bold text-ink tabular-nums">
                    {waiting}
                    <span className="sr-only"> waiting</span>
                  </span>
                )}
              </Link>
            ))}
            {setup.length > 0 && (
              <DropdownMenu>
                <DropdownMenuTrigger className={cn(navLink, inSetup && navActive)}>
                  Setup
                  <ChevronDown aria-hidden className="size-3.5" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="min-w-44 rounded-xl p-1.5">
                  {setup.map((p) => (
                    <DropdownMenuItem
                      key={p.path}
                      className="cursor-pointer rounded-lg px-3 py-2"
                      onSelect={() => void navigate({ to: p.path })}
                    >
                      {p.label}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </nav>

          <button
            type="button"
            onClick={openSearch}
            aria-keyshortcuts="Control+K"
            className="ml-auto flex h-9 cursor-pointer items-center gap-2 rounded-full bg-white/10 px-3 text-[13px] text-white/75 transition-colors hover:bg-white/15 hover:text-white xl:w-56"
          >
            <Search aria-hidden className="size-4" />
            <span className="max-xl:sr-only">Search</span>
            <kbd className="ml-auto hidden font-sans text-xs text-white/60 xl:inline">Ctrl K</kbd>
          </button>

          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label="Account"
              className="ml-1 grid size-9 cursor-pointer place-items-center rounded-full bg-peach text-xs font-bold text-ink"
            >
              {initials(name)}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64 rounded-xl p-1.5">
              <DropdownMenuLabel className="space-y-0.5 px-3">
                <div className="text-sm">{name}</div>
                <div className="truncate text-xs font-normal text-muted-foreground">{email}</div>
                <div className="text-xs font-normal text-muted-foreground">{orgName}</div>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                className="cursor-pointer rounded-lg px-3 py-2"
                onSelect={() => setChangingPassword(true)}
              >
                <KeyRound className="mr-2 size-4" />
                Change password
              </DropdownMenuItem>
              <DropdownMenuItem
                className="cursor-pointer rounded-lg px-3 py-2"
                onSelect={() => void signOut()}
              >
                <LogOut className="mr-2 size-4" />
                Sign out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      <main id="main" tabIndex={-1} className="outline-none print:block!">
        <Outlet />
      </main>

      <ChangePasswordDialog open={changingPassword} onOpenChange={setChangingPassword} />
      {everSearched && (
        <Suspense fallback={null}>
          <CommandPalette open={searching} onOpenChange={setSearching} commands={commands} />
        </Suspense>
      )}
    </div>
  );
}

function initials(name: string): string {
  const parts = name.split(/[\s@.]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "?";
}
