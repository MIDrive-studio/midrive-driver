// When a driver can still ask to change a day's availability (the user,
// 22 Dec 2026): up to 18 hours before the route, and routes start at 08:00 UK
// time -- so until 14:00 UK time the day before. A copy of the portal's
// lib/rota/changeWindow.ts, which the change-request API enforces -- keep
// the two in step.

export const ROUTE_START_HOUR = 8;
export const CHANGE_NOTICE_HOURS = 18;

/** Last Sunday of a month (UTC date), for UK summer time. */
function lastSunday(year: number, month: number): number {
  const d = new Date(Date.UTC(year, month + 1, 0));
  return d.getUTCDate() - d.getUTCDay();
}

/** UK clocks are 1 hour ahead of UTC from the last Sunday of March to the last Sunday of October. */
function ukOffsetHours(dateISO: string): number {
  const [y, m, d] = dateISO.split("-").map(Number);
  const md = m * 100 + d;
  const start = 300 + lastSunday(y, 2);
  const end = 1000 + lastSunday(y, 9);
  return md >= start && md < end ? 1 : 0;
}

/**
 * The instant a day's change requests close: 14:00 UK time the day before
 * (08:00 less 18 hours). Summer time worked out by hand -- the app's JS
 * engine on Android doesn't reliably support Intl time-zone offsets.
 */
export function changeCutoff(dateISO: string): Date {
  const prev = new Date(`${dateISO}T12:00:00Z`);
  prev.setUTCDate(prev.getUTCDate() - 1);
  const prevISO = prev.toISOString().slice(0, 10);
  const hour = (24 + ROUTE_START_HOUR - CHANGE_NOTICE_HOURS) % 24; // 14
  const local = new Date(`${prevISO}T${String(hour).padStart(2, "0")}:00:00Z`);
  return new Date(local.getTime() - ukOffsetHours(prevISO) * 3600_000);
}

export function canRequestChange(dateISO: string, now = new Date()): boolean {
  return now < changeCutoff(dateISO);
}

/** "Mon 21 Dec, 14:00" -- the cut-off is always 14:00 UK the day before. */
export function changeCutoffLabel(dateISO: string): string {
  const day = new Date(`${dateISO}T12:00:00Z`);
  day.setUTCDate(day.getUTCDate() - 1);
  const label = day.toLocaleDateString("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" });
  const hour = (24 + ROUTE_START_HOUR - CHANGE_NOTICE_HOURS) % 24;
  return `${label}, ${String(hour).padStart(2, "0")}:00`;
}
