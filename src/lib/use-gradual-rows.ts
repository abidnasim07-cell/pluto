import { startTransition, useEffect, useState } from "react";
import { flushSync } from "react-dom";

/**
 * Long tables open at once: the first rows are drawn straight away and the rest follow in the
 * background, without blocking clicks or typing. Printing always gets every row.
 */
export function useGradualRows<T>(rows: T[], first = 80, step = 240): T[] {
  const [limit, setLimit] = useState(first);
  const more = rows.length > limit;

  useEffect(() => {
    if (!more) return;
    const id = setTimeout(() => startTransition(() => setLimit((n) => n + step)), 30);
    return () => clearTimeout(id);
  }, [more, limit, step]);

  useEffect(() => {
    if (!more) return;
    const all = () => flushSync(() => setLimit(Infinity));
    window.addEventListener("beforeprint", all);
    return () => window.removeEventListener("beforeprint", all);
  }, [more]);

  return more ? rows.slice(0, limit) : rows;
}
