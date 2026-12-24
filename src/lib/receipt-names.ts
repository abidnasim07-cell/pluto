/** Lower-case file-safe name part. */
export function slug(s: string, max = 40): string {
  return (
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, max)
      .replace(/-+$/g, "") || "receipt"
  );
}

/** Extension of a stored receipt path ("cld:image:pluto/...jpg" → "jpg"). */
export function extOf(path: string): string {
  const m = /\.([a-z0-9]+)$/i.exec(path);
  return (m?.[1] ?? "bin").toLowerCase();
}
