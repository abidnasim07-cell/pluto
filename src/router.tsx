import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { PendingPage } from "@/components/skeletons";
import { routeTree } from "./routeTree.gen";

// After a new deploy, a tab that was already open still asks for the old build's page files,
// which no longer exist, so opening another page fails and the screen stays blank. Reload once
// to pick up the new build (the time guard stops a reload loop if the files are really missing).
if (typeof window !== "undefined") {
  window.addEventListener("vite:preloadError", (event) => {
    const last = Number(sessionStorage.getItem("pluto-reloaded-at") ?? 0);
    if (Date.now() - last < 10_000) return;
    event.preventDefault();
    sessionStorage.setItem("pluto-reloaded-at", String(Date.now()));
    window.location.reload();
  });
}

export const getRouter = () => {
  // One client per request: a module-level QueryClient leaks cached data between SSR requests.
  const queryClient = new QueryClient();

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    // Native-feeling page changes where the browser supports view transitions (a short cross-fade).
    defaultViewTransition: true,
    // Lets Query own freshness; set caching defaults on the QueryClient, not the router.
    defaultPreloadStaleTime: 0,
    // Fetch a page's code when the pointer rests on its link, so the click switches at once.
    defaultPreload: "intent",
    // If a page's code is still on its way after a moment, hold its place with a skeleton
    // instead of leaving the old page up or flashing a blank screen.
    defaultPendingMs: 150,
    defaultPendingComponent: PendingPage,
  });

  return router;
};
