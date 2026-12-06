import { Navigate, createFileRoute } from "@tanstack/react-router";

import { MobileAccount } from "@/components/mobile/account";
import { useIsMobile } from "@/lib/mobile";

export const Route = createFileRoute("/app/account")({
  head: () => ({ meta: [{ title: "Account — Pluto" }] }),
  component: Page,
});

// These screens are part of the phone app. On a desktop screen people use the normal pages.
function Page() {
  return useIsMobile() ? <MobileAccount /> : <Navigate to="/app" replace />;
}
