import { refreshFailedFiles } from "./stale-build";

// When a page crashes in one browser but works in another, the cause is almost always something
// that browser kept from earlier visits: an old offline service worker or its cache, or app data
// saved in storage. These helpers wipe that (keeping the sign-in unless asked) and reload, so the
// person never has to clear site data by hand.

/** Message, stack and cause chain of a thrown value, for the error screen's details and the log. */
export function describeError(error: unknown): string {
  const parts: string[] = [];
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current != null; depth++) {
    if (!(current instanceof Error)) {
      let text: string;
      try {
        text = typeof current === "string" ? current : JSON.stringify(current);
      } catch {
        text = String(current);
      }
      parts.push(text);
      break;
    }
    parts.push(
      `${depth ? "caused by: " : ""}${current.stack ?? `${current.name}: ${current.message}`}`,
    );
    current = current.cause;
  }
  return parts.join("\n").slice(0, 8000);
}

const GUARD_KEY = "pluto-recovered-at";
const GUARD_MS = 2 * 60 * 1000;
const APP_IDB = "pluto";

async function removeServiceWorkersAndCaches() {
  try {
    if ("serviceWorker" in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
    }
  } catch {
    // ignore
  }
  try {
    if ("caches" in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
  } catch {
    // ignore
  }
}

function clearStorage(signOut: boolean) {
  try {
    for (const key of Object.keys(localStorage)) {
      const isSession = key.startsWith("sb-");
      if (key.startsWith("pluto") || (signOut && isSession)) localStorage.removeItem(key);
    }
  } catch {
    // storage blocked
  }
  try {
    const guard = sessionStorage.getItem(GUARD_KEY);
    sessionStorage.clear();
    if (guard) sessionStorage.setItem(GUARD_KEY, guard);
  } catch {
    // storage blocked
  }
}

async function deleteAppDatabase() {
  try {
    if (typeof indexedDB === "undefined") return;
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase(APP_IDB);
      req.onsuccess = req.onerror = req.onblocked = () => resolve();
    });
  } catch {
    // ignore
  }
}

/**
 * Removes old service workers, every cache and the app's saved data, then reloads the page from
 * the server. With `signOut` the sign-in is removed too and the person lands on the login page.
 */
export async function repairAndReload({
  signOut = false,
  error,
}: { signOut?: boolean; error?: unknown } = {}) {
  if (typeof window === "undefined") return;
  await removeServiceWorkersAndCaches();
  await refreshFailedFiles(error);
  clearStorage(signOut);
  if (signOut) await deleteAppDatabase();
  const url = new URL(signOut ? "/login" : window.location.href);
  url.searchParams.set("_r", String(Date.now()));
  window.location.replace(url.toString());
}

/**
 * Runs repairAndReload once when a page crashes. Returns false (show the error screen instead) if
 * a repair already ran in the last two minutes, so a real bug can't cause a reload loop.
 */
export function autoRepairOnce(error?: unknown): boolean {
  if (typeof window === "undefined") return false;
  let last = 0;
  try {
    last = Number(sessionStorage.getItem(GUARD_KEY) ?? 0);
  } catch {
    return false;
  }
  if (Date.now() - last < GUARD_MS) return false;
  try {
    sessionStorage.setItem(GUARD_KEY, String(Date.now()));
  } catch {
    return false;
  }
  void repairAndReload({ error });
  return true;
}

/** Sends a crash to the server log (Vercel runtime logs), so a crash in someone's browser can be read later. */
export function logClientError(error: unknown, context: Record<string, unknown> = {}) {
  if (typeof window === "undefined") return;
  try {
    const body = JSON.stringify({
      error: describeError(error).slice(0, 4000),
      path: window.location.pathname,
      userAgent: navigator.userAgent,
      serviceWorker: Boolean(navigator.serviceWorker?.controller),
      ...context,
    });
    const blob = new Blob([body], { type: "application/json" });
    if (!navigator.sendBeacon?.("/api/client-error", blob)) {
      void fetch("/api/client-error", { method: "POST", body, keepalive: true }).catch(
        () => undefined,
      );
    }
  } catch {
    // never let reporting break the error screen
  }
}
