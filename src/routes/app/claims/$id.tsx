import { createFileRoute } from "@tanstack/react-router";

import { ClaimCard } from "@/components/claim-card";
import { MobileClaim } from "@/components/mobile/claim";
import { useIsMobile } from "@/lib/mobile";

export const Route = createFileRoute("/app/claims/$id")({
  head: () => ({ meta: [{ title: "Claim — Pluto" }] }),
  component: EmployeeClaim,
});

function EmployeeClaim() {
  const { id } = Route.useParams();
  return useIsMobile() ? <MobileClaim id={id} /> : <ClaimCard id={id} panel="employee" />;
}
