import { createFileRoute } from "@tanstack/react-router";

import { ClaimCard } from "@/components/claim-card";

export const Route = createFileRoute("/admin/claims/$id")({
  head: () => ({ meta: [{ title: "Claim — Pluto" }] }),
  component: AdminClaim,
});

function AdminClaim() {
  const { id } = Route.useParams();
  return <ClaimCard id={id} panel="admin" />;
}
