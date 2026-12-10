// After a new deploy, a tab that was opened on the old build still asks for the old build's
// page files, which no longer exist, so the next page it opens fails to load. These helpers spot
// that failure and reload the tab once to pick up the new build.

const KEY = "pluto-reloaded-at";

/** True when an error means a page's code file could not be fetched (old build after a deploy). */
export function isStaleBuildError(error: unknown): boolean {
  const text =
    error instanceof Error
      ? `${error.name} ${error.message}`
      : typeof error === "string"
        ? error
        : "";
  return /dynamically imported module|importing a module script failed|module script|chunkloaderror|loading chunk|loading css chunk|unable to preload css/i.test(
    text,
  );
}

/**
 * Reloads the tab unless it already reloaded in the last 10 seconds (stops a loop when the files
 * are really missing). Returns true when a reload was started.
 */
export function reloadForNewBuild(): boolean {
  if (typeof window === "undefined") return false;
  let last = 0;
  try {
    last = Number(sessionStorage.getItem(KEY) ?? 0);
  } catch {
    // Storage blocked: still allow one reload.
  }
  if (Date.now() - last < 10_000) return false;
  try {
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch {
    // ignore
  }
  window.location.reload();
  return true;
}
