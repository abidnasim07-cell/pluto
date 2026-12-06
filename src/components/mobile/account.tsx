import { Link } from "@tanstack/react-router";
import { Building2, ChevronRight, LogOut, Repeat } from "lucide-react";

import { useAuth } from "@/lib/auth";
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
        <div className="flex flex-col items-center gap-2 rounded-2xl bg-white py-7 shadow-[0_1px_2px_rgba(16,24,40,0.06)] ring-1 ring-black/5">
          <span className="grid size-20 place-items-center rounded-full bg-gradient-to-br from-[#2f7fd0] to-[#1e5fa8] text-[28px] font-bold text-white">
            {initials(fullName || email)}
          </span>
          <p className="text-[20px] font-bold text-slate-900">{fullName || loginId}</p>
          <p className="text-[13px] text-slate-500">{loginId}</p>
          <p className="flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-[12px] font-medium text-slate-600">
            <Building2 className="size-3.5" />
            {orgName}
          </p>
        </div>
        <ListCard>
          {isApprover && (
            <Link to="/admin" className="flex items-center gap-3 px-4 py-3.5 active:bg-slate-50">
              <Repeat className="size-5 text-slate-500" />
              <span className="flex-1 text-[15px] font-medium text-slate-900">
                Organisation panel
              </span>
              <ChevronRight className="size-4 text-slate-300" />
            </Link>
          )}
          <button
            type="button"
            onClick={() => void signOut()}
            className="flex w-full items-center gap-3 px-4 py-3.5 text-left active:bg-slate-50"
          >
            <LogOut className="size-5 text-red-500" />
            <span className="flex-1 text-[15px] font-medium text-red-600">Sign out</span>
          </button>
        </ListCard>
      </div>
    </>
  );
}
