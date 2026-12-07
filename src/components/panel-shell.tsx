import { Link, Outlet, useNavigate } from "@tanstack/react-router";
import { ArrowLeftRight, ChevronDown, LogOut, Search } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent, type KeyboardEvent } from "react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuth } from "@/lib/auth";
import { MobileShell } from "@/components/mobile/shell";
import { useIsMobile } from "@/lib/mobile";
import { useCreateClaim } from "@/lib/queries";
import { APP_NAME, type Panel } from "@/lib/reimbursement";
import { NotificationBell, NotificationLive } from "@/components/notification-bell";
import { ThemeToggle } from "@/components/theme-toggle";
import { cn } from "@/lib/utils";

type EmployeePath = "/app" | "/app/claims";
type AdminPath =
  | "/admin"
  | "/admin/claims"
  | "/admin/approvals"
  | "/admin/payments"
  | "/admin/ledger"
  | "/admin/reports"
  | "/admin/employees"
  | "/admin/categories"
  | "/admin/organisation";
type PagePath = EmployeePath | AdminPath;

interface Command {
  label: string;
  hint: string;
  keywords: string;
  run: () => void;
}

interface NavItem {
  path: PagePath;
  label: string;
  setup?: boolean;
}

const menuLink =
  "relative px-3.5 py-2.5 text-[13px] text-foreground/80 transition-colors hover:text-foreground hover:bg-accent/60";
const menuActive =
  "font-semibold text-foreground after:absolute after:inset-x-2 after:bottom-0 after:h-[3px] after:rounded-full after:bg-bc-accent";

function initials(name: string): string {
  const parts = name.split(/[\s@.]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "?";
}

/** Shared Business Central style frame for both panels. Guards access and builds the menu per panel. */
export function PanelShell({ panel }: { panel: Panel }) {
  const navigate = useNavigate();
  const { session, loading, orgId, orgName, fullName, isApprover, isAdmin, signOut } = useAuth();
  const [query, setQuery] = useState("");
  const isAdminPanel = panel === "admin";
  const isMobile = useIsMobile();

  useEffect(() => {
    if (loading) return;
    if (!session) void navigate({ to: "/login", replace: true });
    else if (!orgId) void navigate({ to: "/onboarding", replace: true });
    else if (isAdminPanel && !isApprover) void navigate({ to: "/app", replace: true });
  }, [loading, session, orgId, isAdminPanel, isApprover, navigate]);

  const items = useMemo<NavItem[]>(() => {
    if (!isAdminPanel) {
      return [
        { path: "/app", label: "Home" },
        { path: "/app/claims", label: "My claims" },
      ];
    }
    const list: NavItem[] = [
      { path: "/admin", label: "Dashboard" },
      { path: "/admin/claims", label: "All claims" },
      { path: "/admin/approvals", label: "Approvals" },
    ];
    if (isAdmin) {
      list.push(
        { path: "/admin/ledger", label: "Ledger" },
        { path: "/admin/reports", label: "Reports" },
        { path: "/admin/employees", label: "Employees", setup: true },
        { path: "/admin/categories", label: "Categories", setup: true },
        { path: "/admin/organisation", label: "Organisation", setup: true },
      );
    }
    return list;
  }, [isAdminPanel, isAdmin]);

  const createClaim = useCreateClaim();
  const [focused, setFocused] = useState(false);
  const [active, setActive] = useState(0);

  // "Tell me what you want to do": pages, reports and actions, found by typing a few words.
  const commands = useMemo<Command[]>(() => {
    if (!isAdminPanel) {
      return [
        {
          label: "Home",
          hint: "Page",
          keywords: "home activities",
          run: () => void navigate({ to: "/app" }),
        },
        {
          label: "My claims",
          hint: "Page",
          keywords: "claims expenses list",
          run: () => void navigate({ to: "/app/claims" }),
        },
        {
          label: "New claim",
          hint: "Action",
          keywords: "create add submit expense",
          run: () => createClaim.mutate(),
        },
      ];
    }
    const list: Command[] = [
      {
        label: "Dashboard",
        hint: "Page",
        keywords: "home overview",
        run: () => void navigate({ to: "/admin" }),
      },
      {
        label: "All claims",
        hint: "Page",
        keywords: "claims list expenses",
        run: () => void navigate({ to: "/admin/claims" }),
      },
      {
        label: "Approvals",
        hint: "Page",
        keywords: "approve reject review claims",
        run: () => void navigate({ to: "/admin/approvals" }),
      },
    ];
    if (isAdmin) {
      list.push(
        {
          label: "Payments",
          hint: "Page",
          keywords: "payment pay paid past history employee",
          run: () => void navigate({ to: "/admin/payments" }),
        },
        {
          label: "Record payment",
          hint: "Action",
          keywords: "new payment post pay employee",
          run: () => void navigate({ to: "/admin/payments", search: { new: true } }),
        },
        {
          label: "Ledger entries",
          hint: "Report",
          keywords: "ledger report gle general debit credit balance approved paid",
          run: () => void navigate({ to: "/admin/ledger" }),
        },
        {
          label: "Reports",
          hint: "Report",
          keywords: "report spend totals category",
          run: () => void navigate({ to: "/admin/reports" }),
        },
        {
          label: "Employees",
          hint: "Setup",
          keywords: "users people roles accounts login",
          run: () => void navigate({ to: "/admin/employees" }),
        },
        {
          label: "Categories",
          hint: "Setup",
          keywords: "expense categories setup",
          run: () => void navigate({ to: "/admin/categories" }),
        },
        {
          label: "Organisation",
          hint: "Setup",
          keywords: "company code name settings",
          run: () => void navigate({ to: "/admin/organisation" }),
        },
      );
    }
    return list;
  }, [isAdminPanel, isAdmin, navigate, createClaim]);

  const matches = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const pool = commands.filter((c) => {
      const hay = `${c.label} ${c.hint} ${c.keywords}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
    return words.length === 0 ? commands : pool;
  }, [commands, query]);

  function runCommand(c: Command | undefined) {
    if (!c) return;
    setQuery("");
    setFocused(false);
    c.run();
  }

  function onSearch(e: FormEvent) {
    e.preventDefault();
    runCommand(matches[active] ?? matches[0]);
  }

  function onSearchKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => Math.min(i + 1, matches.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === "Escape") {
      setFocused(false);
    }
  }

  if (loading || !session || !orgId || (isAdminPanel && !isApprover)) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-muted-foreground">
        Loading…
      </div>
    );
  }

  // Phones get an app-style shell for employees; the desktop layout below is unchanged.
  if (!isAdminPanel && isMobile) return <MobileShell />;

  const email = session.user.email ?? "";
  const mainItems = items.filter((p) => !p.setup);
  const setupItems = items.filter((p) => p.setup);
  const home = isAdminPanel ? "/admin" : "/app";

  return (
    <div className="min-h-screen bg-bc-page">
      <header
        className={cn(
          "print:hidden",
          isAdminPanel ? "bg-neutral-950 text-white" : "bg-bc-header text-bc-header-foreground",
        )}
      >
        <div className="flex h-11 items-center gap-4 px-4">
          <Link
            to={home}
            className="flex items-center gap-2 text-[15px] font-semibold tracking-tight"
          >
            <span
              className={cn(
                "grid size-7 place-items-center rounded-lg text-[14px] font-bold",
                isAdminPanel ? "bg-bc-accent text-neutral-950" : "bg-neutral-950 text-bc-accent",
              )}
            >
              P
            </span>
            {APP_NAME}
          </Link>
          <div className="hidden items-center gap-2 text-[13px] sm:flex">
            <span className={isAdminPanel ? "text-white/40" : "text-black/30"}>|</span>
            <span className="max-w-48 truncate">{orgName}</span>
            <span
              className={cn(
                "rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide",
                isAdminPanel ? "bg-white/15" : "bg-black/10",
              )}
            >
              {isAdminPanel ? "Organisation" : "Employee"}
            </span>
          </div>
          <form onSubmit={onSearch} className="relative mx-auto w-full max-w-md">
            <label className="relative block">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 opacity-60" />
              <input
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActive(0);
                }}
                onFocus={() => setFocused(true)}
                onBlur={() => setFocused(false)}
                onKeyDown={onSearchKey}
                placeholder="Search for pages, reports or actions"
                aria-label="Search"
                autoComplete="off"
                className={cn(
                  "h-9 w-full rounded-full border pl-9 pr-3 text-[13px] focus:outline-hidden",
                  isAdminPanel
                    ? "border-white/15 bg-white/10 text-white placeholder:text-white/50 focus:border-bc-accent focus:bg-white/15"
                    : "border-black/10 bg-white/60 text-neutral-900 placeholder:text-black/50 focus:border-black/30 focus:bg-white",
                )}
              />
            </label>
            {focused && (
              <ul className="absolute inset-x-0 top-full z-50 mt-1 max-h-80 overflow-auto rounded-sm border bg-popover py-1 text-[13px] text-popover-foreground shadow-md">
                {matches.length === 0 && (
                  <li className="px-3 py-2 text-muted-foreground">Nothing matches that.</li>
                )}
                {matches.slice(0, 8).map((c, i) => (
                  <li key={c.label}>
                    <button
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        runCommand(c);
                      }}
                      onMouseEnter={() => setActive(i)}
                      className={cn(
                        "flex w-full items-center justify-between px-3 py-1.5 text-left",
                        i === active && "bg-accent",
                      )}
                    >
                      <span>{c.label}</span>
                      <span className="text-xs text-muted-foreground">{c.hint}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </form>
          {isApprover && (
            <Link
              to={isAdminPanel ? "/app" : "/admin"}
              className={cn(
                "hidden items-center gap-1.5 rounded-full border px-3 py-1 text-[12px] font-medium md:flex",
                isAdminPanel
                  ? "border-white/20 hover:bg-white/10"
                  : "border-black/20 hover:bg-black/10",
              )}
            >
              <ArrowLeftRight className="size-3.5" />
              {isAdminPanel ? "Employee panel" : "Organisation panel"}
            </Link>
          )}
          <NotificationLive />
          <NotificationBell className={isAdminPanel ? "hover:bg-white/10" : "hover:bg-black/10"} />
          <ThemeToggle className={isAdminPanel ? "hover:bg-white/10" : ""} />
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label="Account"
              className={cn(
                "grid size-8 place-items-center rounded-full text-xs font-semibold outline-hidden focus-visible:ring-2 focus-visible:ring-white/60",
                isAdminPanel ? "bg-bc-accent text-neutral-950" : "bg-neutral-950 text-bc-accent",
              )}
            >
              {initials(fullName || email)}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <DropdownMenuLabel className="space-y-0.5">
                <div className="text-sm">{fullName || email}</div>
                <div className="text-xs font-normal text-muted-foreground">{email}</div>
                <div className="text-xs font-normal text-muted-foreground">{orgName}</div>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              {isApprover && (
                <DropdownMenuItem
                  onSelect={() => void navigate({ to: isAdminPanel ? "/app" : "/admin" })}
                >
                  <ArrowLeftRight className="mr-2 size-4" />
                  Switch to {isAdminPanel ? "employee" : "organisation"} panel
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onSelect={() => void signOut()}>
                <LogOut className="mr-2 size-4" />
                Sign out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      <nav
        className="flex flex-wrap items-center border-b bg-background px-3 print:hidden"
        aria-label="Main"
      >
        {mainItems.map((p) => (
          <Link
            key={p.path}
            to={p.path}
            activeOptions={{ exact: p.path === "/app" || p.path === "/admin" }}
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
