import { createFileRoute } from "@tanstack/react-router";

// Receives crash reports from the browser's error screen and writes them to the server log, so a
// "This page didn't load" in someone's browser can be diagnosed from the hosting logs.
export const Route = createFileRoute("/api/client-error")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const text = (await request.text()).slice(0, 6000);
        console.error(`[client-error] ${text}`);
        return new Response(null, { status: 204 });
      },
    },
  },
});
