import { Link, Outlet, useNavigate } from "@tanstack/react-router";
import { KeyRound, LogOut, Search } from "lucide-react";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ChangePasswordDialog } from "@/components/change-password-dialog";
import { AdminFrame } from "@/components/admin/frame";
import { matchCommands, type Command } from "@/lib/commands";
import type { Right } from "@/lib/rights";
import { useAuth } from "@/lib/auth";
import { MobileShell } from "@/components/mobile/shell";
import { MobileScreenSkeleton, ShellSkeleton } from "@/components/skeletons";
import { useIsMobile } from "@/lib/mobile";
import { useCreateClaim } from "@/lib/queries";
import { APP_NAME, type Panel } from "@/lib/reimbursement";
import { cn } from "@/lib/utils";

type EmployeePath = "/app" | "/app/claims";
type AdminPath =
  | "/admin"
  | "/admin/claims"
  | "/admin/approvals"
  | "/admin/payments"
  | "/admin/ledger"
  | "/admin/pluto-ledger"
  | "/admin/adjustments"
  | "/admin/vendor-payments"
  | "/admin/reports"
  | "/admin/receipts"
  | "/admin/employees"
  | "/admin/admins"
  | "/admin/categories"
  | "/admin/organisation";
type PagePath = EmployeePath | AdminPath;

export interface NavItem {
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

/** Pages and search actions an admin only sees with the matching right (and feature on). */
const PAGE_RIGHT: Partial<Record<string, Right>> = {
  "/admin/ledger": "ledger_reports",
  "/admin/pluto-ledger": "ledger_reports",
  "/admin/reports": "ledger_reports",
  "/admin/receipts": "receipts",
  "/admin/employees": "users",
  "/admin/categories": "setup",
  "/admin/organisation": "setup",
};
const COMMAND_RIGHT: Partial<Record<string, Right>> = {
  Payments: "payments",
  "Record payment": "payments",
  Adjustment: "adjustments",
  "Vendor payment": "vendor_payments",
  "Ledger entries": "ledger_reports",
  "Pluto Ledger": "ledger_reports",
  Reports: "ledger_reports",
  Receipts: "receipts",
  Users: "users",
  Categories: "setup",
  Organisation: "setup",
};

/**
 * Guards access to a panel and builds its menu and search. Admins get AdminFrame; users get the
 * phone shell or the desktop frame below.
 */
export function PanelShell({ panel }: { panel: Panel }) {
  const navigate = useNavigate();
  const {
    session,
    loading,
    orgId,
    orgName,
    fullName,
    isApprover,
    isAdmin,
    isSuperAdmin,
    signOut,
    can,
  } = useAuth();
  const [query, setQuery] = useState("");
  const [changingPassword, setChangingPassword] = useState(false);
  const isAdminPanel = panel === "admin";
  const isMobile = useIsMobile();

  // The admin panel's own colours and type, for the page and for dialogs and menus on <body>.
  useLayoutEffect(() => {
    if (!isAdminPanel) return;
    document.documentElement.dataset["look"] = "orbit";
    return () => {
      delete document.documentElement.dataset["look"];
    };
  }, [isAdminPanel]);

  useEffect(() => {
    if (loading) return;
    if (!session) void navigate({ to: "/login", replace: true });
    else if (!orgId) void navigate({ to: "/onboarding", replace: true });
    // The two panels are separate worlds: employees never see the organisation panel, and admin
    // side accounts never see the employee panel.
    else if (isAdminPanel && !isApprover) void navigate({ to: "/app", replace: true });
    else if (!isAdminPanel && isApprover) void navigate({ to: "/admin", replace: true });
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
        { path: "/admin/receipts", label: "Receipts" },
        { path: "/admin/employees", label: "Users", setup: true },
        ...(isSuperAdmin
          ? [{ path: "/admin/admins", label: "Admins", setup: true } satisfies NavItem]
          : []),
        { path: "/admin/categories", label: "Categories", setup: true },
        { path: "/admin/organisation", label: "Organisation", setup: true },
      );
    }
    return list.filter((i) => {
      const right = PAGE_RIGHT[i.path];
      // The super admin always reaches Organisation (for the Developer tab).
      return !right || can(right) || (i.path === "/admin/organisation" && isSuperAdmin);
    });
  }, [isAdminPanel, isAdmin, isSuperAdmin, can]);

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
          keywords: "payment pay paid past history employee user",
          run: () => void navigate({ to: "/admin/payments" }),
        },
        {
          label: "Record payment",
          hint: "Action",
          keywords: "new payment post pay employee user",
          run: () => void navigate({ to: "/admin/payments", search: { new: true } }),
        },
        {
          label: "Adjustment",
          hint: "Page",
          keywords: "adjustment adjust transfer user to user team share",
          run: () => void navigate({ to: "/admin/adjustments" }),
        },
        {
          label: "Vendor payment",
          hint: "Page",
          keywords: "vendor supplier payee direct spend bill invoice office pay",
          run: () => void navigate({ to: "/admin/vendor-payments" }),
        },
        {
          label: "Ledger entries",
          hint: "Report",
          keywords: "ledger report debit credit approved paid due advance",
          run: () => void navigate({ to: "/admin/ledger" }),
        },
        {
          label: "Pluto Ledger",
          hint: "Report",
          keywords: "",
          secret: true,
          run: () => void navigate({ to: "/admin/pluto-ledger" }),
        },
        {
          label: "Reports",
          hint: "Report",
          keywords: "report spend totals category",
          run: () => void navigate({ to: "/admin/reports" }),
        },
        {
          label: "Receipts",
          hint: "Page",
          keywords: "receipts invoices bills print download pdf zip attachments",
          run: () => void navigate({ to: "/admin/receipts" }),
        },
        {
          label: "Users",
          hint: "Setup",
          keywords: "users people roles accounts login",
          run: () => void navigate({ to: "/admin/employees" }),
        },
        ...(isSuperAdmin
          ? [
              {
                label: "Admins",
                hint: "Setup",
                keywords: "admin users add remove delete super roles",
                run: () => void navigate({ to: "/admin/admins" }),
              },
            ]
          : []),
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
    return list.filter((c) => {
      const right = COMMAND_RIGHT[c.label];
      return !right || can(right) || (c.label === "Organisation" && isSuperAdmin);
    });
  }, [isAdminPanel, isAdmin, isSuperAdmin, navigate, createClaim, can]);

  const matches = useMemo(() => matchCommands(commands, query), [commands, query]);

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

  if (loading || !session || !orgId || isAdminPanel !== isApprover) {
    return !isAdminPanel && isMobile ? (
      <MobileScreenSkeleton />
    ) : (
      <ShellSkeleton admin={isAdminPanel} />
    );
  }

  // Phones get an app-style shell for employees; the desktop layout below is unchanged.
  if (!isAdminPanel && isMobile) return <MobileShell />;
  if (isAdminPanel) return <AdminFrame items={items} commands={commands} />;

  const email = session.user.email ?? "";

  return (
    <div className="min-h-screen bg-bc-page">
      <header className="bg-bc-header text-bc-header-foreground print:hidden">
        <div className="flex h-11 items-center gap-4 px-4">
          <Link
            to="/app"
            className="flex items-center gap-2 text-[15px] font-semibold tracking-tight"
          >
            <span className="grid size-7 place-items-center rounded-lg bg-neutral-950 text-[14px] font-bold text-bc-accent">
              P
            </span>
            {APP_NAME}
          </Link>
          <div className="hidden items-center gap-2 text-[13px] sm:flex">
            <span className="text-black/30">|</span>
            <span className="max-w-48 truncate">{orgName}</span>
            <span className="rounded-full bg-black/10 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide">
              User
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
                className="h-9 w-full rounded-full border pl-9 pr-3 text-[13px] focus:outline-hidden border-black/10 bg-white/60 text-neutral-900 placeholder:text-black/50 focus:border-black/30 focus:bg-white"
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
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label="Account"
              className="grid size-8 place-items-center rounded-full text-xs font-semibold outline-hidden focus-visible:ring-2 focus-visible:ring-white/60 bg-neutral-950 text-bc-accent"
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
              <DropdownMenuItem onSelect={() => setChangingPassword(true)}>
                <KeyRound className="mr-2 size-4" />
                Change password
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void signOut()}>
                <LogOut className="mr-2 size-4" />
                Sign out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <ChangePasswordDialog open={changingPassword} onOpenChange={setChangingPassword} />
        </div>
      </header>

      <nav
        className="flex flex-wrap items-center border-b bg-background px-3 print:hidden"
        aria-label="Main"
      >
        {items.map((p) => (
          <Link
            key={p.path}
            to={p.path}
            activeOptions={{ exact: p.path === "/app" }}
            className={menuLink}
            activeProps={{ className: menuActive }}
          >
            {p.label}
          </Link>
        ))}
      </nav>

      <main>
        <Outlet />
      </main>
    </div>
  );
}
