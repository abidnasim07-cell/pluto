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

/** Same-site page files (.js/.css) named in an error message, e.g. the module that failed to load. */
export function failedFileUrls(error: unknown): string[] {
  const text = error instanceof Error ? `${error.message}` : typeof error === "string" ? error : "";
  if (typeof window === "undefined") return [];
  const urls = new Set<string>();
  for (const m of text.matchAll(/https?:\/\/[^\s"'<>)]+?\.(?:js|css)\b/g)) {
    try {
      const u = new URL(m[0]);
      if (u.origin === window.location.origin) urls.add(u.href);
    } catch {
      // not a URL
    }
  }
  return [...urls];
}

/**
 * A browser can keep a failed answer for a page file in its own download cache (an old server
 * reply said to keep it for a year), so a plain reload fails again with the same error. Fetching
 * the file with cache "reload" replaces that copy with the real file.
 */
export async function refreshFailedFiles(error: unknown): Promise<void> {
  const urls = failedFileUrls(error);
  await Promise.all(
    urls.map((u) =>
      fetch(u, { cache: "reload", credentials: "same-origin" })
        .then((r) => r.arrayBuffer())
        .catch(() => undefined),
    ),
  );
}

/**
 * Reloads the tab unless it already reloaded in the last 10 seconds (stops a loop when the files
 * are really missing). Returns true when a reload was started.
 */
export function reloadForNewBuild(error?: unknown): boolean {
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
  void refreshFailedFiles(error).finally(() => window.location.reload());
  return true;
}
