// When a payslip's week is paid -- the same rule as the portal's
// lib/payroll/payday.ts (keep the two in step): drivers are paid every Friday
// with 2 weeks in hand, so a Sunday-Saturday week is paid on the Friday
// 13 days after it ends (week 50, 6-12 Dec 2026, is paid Fri 25 Dec).

const PAYDAY_OFFSET_DAYS = 19; // the week's Sunday -> its payday Friday

function weekStartFromYearWeek(year: number, week: number): Date {
  const jan1 = new Date(Date.UTC(year, 0, 1));
  const firstSunday = new Date(jan1);
  firstSunday.setUTCDate(jan1.getUTCDate() - jan1.getUTCDay());
  firstSunday.setUTCDate(firstSunday.getUTCDate() + (week - 1) * 7);
  return firstSunday;
}

function payday(year: number, week: number): Date {
  const d = weekStartFromYearWeek(year, week);
  d.setUTCDate(d.getUTCDate() + PAYDAY_OFFSET_DAYS);
  return d;
}

/** "Fri 25 Dec" */
export function paydayLabel(year: number, week: number): string {
  return payday(year, week).toLocaleDateString("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" });
}

/** True from payday itself (UK date). */
export function isPaid(year: number, week: number, now = new Date()): boolean {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(now); // yyyy-mm-dd
  return today >= payday(year, week).toISOString().slice(0, 10);
}
