import { createFileRoute } from "@tanstack/react-router";

import { ClaimCard } from "@/components/claim-card";

export const Route = createFileRoute("/app/claims/$id")({
  head: () => ({ meta: [{ title: "Claim — Pluto" }] }),
  component: EmployeeClaim,
});

function EmployeeClaim() {
  const { id } = Route.useParams();
  return <ClaimCard id={id} panel="employee" />;
}
