import { createFileRoute } from "@tanstack/react-router";

import { PanelShell } from "@/components/panel-shell";

// Employee panel: submit and track my own expense claims. The Supabase session lives in the
// browser, so these pages render on the client only.
export const Route = createFileRoute("/app")({
  ssr: false,
  component: () => <PanelShell panel="employee" />,
});
