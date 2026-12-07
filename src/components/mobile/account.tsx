import { Link } from "@tanstack/react-router";
import { Building2, ChevronRight, LogOut, Monitor, Moon, Repeat, Sun } from "lucide-react";

import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";
import { ListCard, ScreenHeader } from "@/components/mobile/ui";

function initials(name: string): string {
  const parts = name.split(/[\s@.]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "?";
}

export function MobileAccount() {
  const { session, fullName, orgName, orgCode, isApprover, signOut } = useAuth();
  const email = session?.user.email ?? "";
  const loginId = email.endsWith(".pluto-login.app") ? `${email.split("@")[0]}@${orgCode}` : email;

  return (
    <>
      <ScreenHeader title="Account" />
      <div className="space-y-4 px-4">
        <div className="flex flex-col items-center gap-2 rounded-3xl bg-card py-7 shadow-[0_2px_8px_rgba(120,80,0,0.06)] ring-1 ring-border">
          <span className="grid size-20 place-items-center rounded-full bg-primary text-[28px] font-bold text-primary-foreground">
            {initials(fullName || email)}
          </span>
          <p className="text-[20px] font-bold text-foreground">{fullName || loginId}</p>
          <p className="text-[13px] text-muted-foreground">{loginId}</p>
          <p className="flex items-center gap-1.5 rounded-full bg-muted px-3 py-1 text-[12px] font-medium text-muted-foreground">
            <Building2 className="size-3.5" />
            {orgName}
          </p>
        </div>
        <ListCard>
          {isApprover && (
            <Link to="/admin" className="flex items-center gap-3 px-4 py-3.5 active:bg-muted">
              <Repeat className="size-5 text-muted-foreground" />
              <span className="flex-1 text-[15px] font-medium text-foreground">
                Organisation panel
              </span>
              <ChevronRight className="size-4 text-foreground/80" />
            </Link>
          )}
          <button
            type="button"
            onClick={() => void signOut()}
            className="flex w-full items-center gap-3 px-4 py-3.5 text-left active:bg-muted"
          >
            <LogOut className="size-5 text-red-500" />
            <span className="flex-1 text-[15px] font-medium text-red-600">Sign out</span>
          </button>
        </ListCard>
      </div>
    </>
  );
}
