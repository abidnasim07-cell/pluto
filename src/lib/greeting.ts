/**
 * Home page greeting by the time on the person's own device: morning, afternoon, evening, and a
 * plain "Hello" late at night.
 */
export function greeting(now: Date = new Date()): string {
  const h = now.getHours();
  if (h >= 5 && h < 12) return "Good morning";
  if (h >= 12 && h < 17) return "Good afternoon";
  if (h >= 17 && h < 22) return "Good evening";
  return "Hello";
}

/** First word of a full name ("Abid Nasim" -> "Abid"), or "" when there is none. */
export function firstName(fullName: string | null | undefined): string {
  return (fullName ?? "").trim().split(/\s+/)[0] ?? "";
}

/** "Good afternoon, Abid", or the bare greeting when the name is unknown. */
export function greetingFor(fullName: string | null | undefined, now: Date = new Date()): string {
  const first = firstName(fullName);
  return first ? `${greeting(now)}, ${first}` : greeting(now);
}
