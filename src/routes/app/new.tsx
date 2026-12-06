import { Navigate, createFileRoute } from "@tanstack/react-router";

import { MobileAdd } from "@/components/mobile/add";
import { useIsMobile } from "@/lib/mobile";

export const Route = createFileRoute("/app/new")({
  head: () => ({ meta: [{ title: "New expense — Pluto" }] }),
  component: Page,
});

// These screens are part of the phone app. On a desktop screen people use the normal pages.
function Page() {
  return useIsMobile() ? <MobileAdd /> : <Navigate to="/app" replace />;
}
