import { createFileRoute } from "@tanstack/react-router";

import { PanelShell } from "@/components/panel-shell";

// Organisation panel: approvers and admins manage the company's claims, people and setup.
export const Route = createFileRoute("/admin")({
  ssr: false,
  component: () => <PanelShell panel="admin" />,
});
