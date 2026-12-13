/** Pure helpers for send windows. No I/O, unit-tested. */

export function hourInTimezone(date: Date, timeZone: string): number {
  const h = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", hour12: false }).format(date);
  return Number(h) % 24;
}

export function weekdayInTimezone(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone, weekday: "short" }).format(date);
}

/** UAE business week is Mon–Fri. Make configurable per mailbox when a client needs otherwise. */
const WEEKEND = new Set(["Sat", "Sun"]);

export function isInSendWindow(date: Date, tz: string, startHour: number, endHour: number): boolean {
  if (WEEKEND.has(weekdayInTimezone(date, tz))) return false;
  const h = hourInTimezone(date, tz);
  return h >= startHour && h < endHour;
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 86_400_000);
}
