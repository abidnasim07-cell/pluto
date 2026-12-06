import { Navigate, createFileRoute } from "@tanstack/react-router";

import { MobilePayments } from "@/components/mobile/payments";
import { useIsMobile } from "@/lib/mobile";

export const Route = createFileRoute("/app/payments")({
  head: () => ({ meta: [{ title: "Payments — Pluto" }] }),
  component: Page,
});

// These screens are part of the phone app. On a desktop screen people use the normal pages.
function Page() {
  return useIsMobile() ? <MobilePayments /> : <Navigate to="/app" replace />;
}
