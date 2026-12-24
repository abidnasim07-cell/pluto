import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { AuthProvider, useAuth } from "@/lib/auth";
import { Toaster } from "@/components/ui/sonner";
import { isStaleBuildError, reloadForNewBuild } from "@/lib/stale-build";
import { autoRepairOnce, describeError, logClientError, repairAndReload } from "@/lib/recovery";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  const [showDetails, setShowDetails] = useState(false);
  const [busy, setBusy] = useState(false);
  // A page file from the build before the latest deploy is gone: reload once to get the new build.
  // Any other crash: clear what this browser kept from earlier visits (old service worker, caches,
  // app data; the sign-in stays) and reload once. Both are guarded so a real bug can't loop.
  const staleBuild = isStaleBuildError(error);
  const [recovering, setRecovering] = useState(true);
  useEffect(() => {
    if (staleBuild && reloadForNewBuild(error)) return;
    if (autoRepairOnce(error)) return;
    setRecovering(false);
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
    logClientError(error, { boundary: "root" });
  }, [error, staleBuild]);

  const details = describeError(error);

  if (recovering) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background px-4">
        <p className="text-sm text-muted-foreground">Loading the latest version…</p>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="w-full max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong. Repair clears this browser's saved copy of Pluto and reloads; you
          stay signed in.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void repairAndReload({ error });
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-60"
          >
            Repair and reload
          </button>
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Try again
          </button>
          <button
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void repairAndReload({ signOut: true, error });
            }}
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent disabled:opacity-60"
          >
            Sign out and reload
          </button>
        </div>
        <button
          onClick={() => setShowDetails((v) => !v)}
          className="mt-6 text-xs text-muted-foreground underline underline-offset-2"
        >
          {showDetails ? "Hide details" : "Show details"}
        </button>
        {showDetails && (
          <pre className="mt-2 max-h-64 overflow-auto rounded-md border bg-muted p-3 text-left text-[11px] leading-snug whitespace-pre-wrap break-words text-foreground">
            {details}
          </pre>
        )}
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    // Each content route must still set its own head(). Never add og:image or
    // twitter:image here: every page without its own would inherit the root's preview image.
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { name: "theme-color", content: "#FDB813" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-status-bar-style", content: "default" },
      { name: "apple-mobile-web-app-title", content: "Pluto" },
      { title: "Pluto" },
      { name: "description", content: "Submit, approve and pay expense reimbursements." },
      { property: "og:title", content: "Pluto" },
      {
        property: "og:description",
        content: "Submit, approve and pay expense reimbursements.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      // ?v=2 makes browsers drop the old cached tab icon
      { rel: "icon", href: "/favicon-32.png?v=2", type: "image/png", sizes: "32x32" },
      { rel: "icon", href: "/favicon-16.png?v=2", type: "image/png", sizes: "16x16" },
      { rel: "icon", href: "/icon-192.png?v=2", type: "image/png", sizes: "192x192" },
      { rel: "shortcut icon", href: "/favicon.ico?v=2", type: "image/x-icon" },
      { rel: "manifest", href: "/manifest.webmanifest" },
      // Start the connections the first screen needs while the app code is still loading.
      {
        rel: "preconnect",
        href: "https://nophyvifnuzrdwhjegde.supabase.co",
        crossOrigin: "anonymous",
      },
      { rel: "dns-prefetch", href: "https://api.cloudinary.com" },
      { rel: "preload", href: "/icon-192.png", as: "image" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
        {/* Inline so the launch screen paints before any stylesheet or script arrives. */}
        <style dangerouslySetInnerHTML={{ __html: BOOT_CSS }} />
        <script dangerouslySetInnerHTML={{ __html: SW_CLEANUP_JS + ADMIN_LOOK_JS }} />
      </head>
      <body>
        <div id="boot-splash" aria-hidden="true">
          <div className="boot-mark">
            <img src="/icon-192.png" alt="" width={96} height={96} />
          </div>
          <div className="boot-name">Pluto</div>
          <div className="boot-bar">
            <span />
          </div>
        </div>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  useEffect(() => {
    // The app no longer works offline. Remove the offline service worker and its cache that
    // earlier versions installed, so nobody keeps seeing old pages.
    if ("serviceWorker" in navigator) {
      void navigator.serviceWorker
        .getRegistrations()
        .then((list) => Promise.all(list.map((r) => r.unregister())))
        .catch(() => undefined);
    }
    if ("caches" in window) {
      void caches
        .keys()
        .then((keys) =>
          Promise.all(keys.filter((k) => k.startsWith("pluto-")).map((k) => caches.delete(k))),
        )
        .catch(() => undefined);
    }
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      <AuthProvider>
        <BootReady />
        <Outlet />
        <Toaster richColors position="top-right" />
      </AuthProvider>
    </QueryClientProvider>
  );
}

/**
 * Pluto has no service worker any more. A browser that still runs the old offline one (installed
 * app or an earlier visit) can serve stale files, so remove it and its caches before the app code
 * loads, then reload once from the network. Runs inline in <head>, before any app script.
 */
const SW_CLEANUP_JS = `(function(){try{if(/[?&]_r=/.test(location.search)){var u=new URL(location.href);u.searchParams.delete("_r");history.replaceState(history.state,"",u.pathname+u.search+u.hash)}}catch(e){}
try{var n=navigator;if(!("serviceWorker" in n)||!n.serviceWorker.controller)return;
var k="pluto-sw-cleaned";if(sessionStorage.getItem(k))return;sessionStorage.setItem(k,"1");
var w=n.serviceWorker.getRegistrations().then(function(l){return Promise.all(l.map(function(r){return r.unregister()}))});
var c=window.caches?caches.keys().then(function(a){return Promise.all(a.map(function(x){return caches.delete(x)}))}):null;
Promise.all([w,c]).then(function(){location.reload()},function(){location.reload()})}catch(e){}})();`;

/** Opening an admin page directly: its colours from the first paint (PanelShell keeps them after). */
const ADMIN_LOOK_JS = `if(/^\\/admin(\\/|$)/.test(location.pathname))document.documentElement.dataset.look="orbit";`;

/**
 * Launch screen for the installed app (standalone display only, so browser tabs never flash it).
 * It continues Android's own launch screen (same yellow and icon), animates while the app loads,
 * and fades out as soon as sign-in is known. A CSS fallback hides it after 8 s whatever happens.
 */
const BOOT_CSS = `
#boot-splash{display:none}
@media (display-mode: standalone){
  #boot-splash{position:fixed;inset:0;z-index:2147483000;display:flex;flex-direction:column;
    align-items:center;justify-content:center;gap:18px;background:#FDB813;color:#111;
    font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;
    transition:opacity .28s ease,visibility 0s linear .28s;
    animation:boot-giveup 0s linear 8s forwards}
  html[data-booted] #boot-splash{opacity:0;visibility:hidden;pointer-events:none}
  .boot-mark{width:96px;height:96px;border-radius:28px;overflow:hidden;
    box-shadow:0 18px 40px rgba(120,80,0,.28);animation:boot-pop .5s cubic-bezier(.2,.9,.3,1.25) both}
  .boot-mark img{display:block;width:96px;height:96px}
  .boot-name{font-size:22px;font-weight:800;letter-spacing:-.02em;
    animation:boot-rise .45s .12s cubic-bezier(.2,.8,.2,1) both}
  .boot-bar{width:72px;height:4px;border-radius:4px;background:rgba(0,0,0,.12);overflow:hidden;
    animation:boot-rise .45s .2s both}
  .boot-bar span{display:block;width:40%;height:100%;border-radius:4px;background:#111;
    animation:boot-slide 1s .3s ease-in-out infinite}
}
@keyframes boot-pop{from{transform:scale(.6);opacity:0}to{transform:scale(1);opacity:1}}
@keyframes boot-rise{from{transform:translateY(8px);opacity:0}to{transform:none;opacity:1}}
@keyframes boot-slide{0%{transform:translateX(-110%)}100%{transform:translateX(260%)}}
@keyframes boot-giveup{to{opacity:0;visibility:hidden;pointer-events:none}}
@media (prefers-reduced-motion: reduce){
  .boot-mark,.boot-name,.boot-bar,.boot-bar span{animation:none!important}
}
`;

/** Fades the launch screen out once sign-in is known (the first real screen can render). */
function BootReady() {
  const { loading } = useAuth();
  useEffect(() => {
    if (loading) return;
    const id = requestAnimationFrame(() => {
      document.documentElement.dataset["booted"] = "1";
    });
    return () => cancelAnimationFrame(id);
  }, [loading]);
  return null;
}
