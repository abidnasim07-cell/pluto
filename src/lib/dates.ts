/**
 * Calendar dates in the organisation's time zone (India). The database checks dates against the
 * same zone (public.local_today()), so "today" here always matches what the server accepts, at
 * any hour and on a device set to any time zone.
 */
export const ORG_TIME_ZONE = "Asia/Kolkata";

const fmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: ORG_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** YYYY-MM-DD in India for the given moment, moved by `offsetDays` calendar days. */
export function orgDay(offsetDays = 0, now: Date = new Date()): string {
  const parts = Object.fromEntries(fmt.formatToParts(now).map((p) => [p.type, p.value]));
  const d = new Date(
    Date.UTC(Number(parts["year"]), Number(parts["month"]) - 1, Number(parts["day"])),
  );
  d.setUTCDate(d.getUTCDate() + offsetDays);
  return d.toISOString().slice(0, 10);
}
