/** Calendar dates are "YYYY-MM-DD" text, so no time zone can move them by a day. */
export type CalendarDate = string;

export const MAX_AGE_YEARS = 130;

export interface Age {
  years: number;
  /** Matters for small children. Left out when only the years are known. */
  months?: number | undefined;
}

/** Today's date where the practice is, which can differ from the server's. */
export const todayIn = (timeZone: string, now = new Date()): CalendarDate =>
  new Intl.DateTimeFormat('en-CA', { timeZone, dateStyle: 'short' }).format(now);

const parts = (date: CalendarDate) => date.split('-').map(Number) as [number, number, number];

/** The birth date of somebody who reaches exactly this age today. Only an estimate. */
export function birthDateFromAge(age: Age, today: CalendarDate): CalendarDate {
  const [year, month, day] = parts(today);
  const monthIndex = (year - age.years) * 12 + (month - 1) - (age.months ?? 0);
  const birthYear = Math.floor(monthIndex / 12);
  const birthMonth = monthIndex % 12;
  const lastDay = new Date(Date.UTC(birthYear, birthMonth + 1, 0)).getUTCDate();
  return new Date(Date.UTC(birthYear, birthMonth, Math.min(day, lastDay)))
    .toISOString()
    .slice(0, 10);
}

export function ageOn(birthDate: CalendarDate, today: CalendarDate): Required<Age> {
  const [birthYear, birthMonth, birthDay] = parts(birthDate);
  const [year, month, day] = parts(today);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  // Someone born on the 31st completes a month on the last day of a shorter one.
  const notYet = day < Math.min(birthDay, lastDay) ? 1 : 0;
  const total = (year - birthYear) * 12 + (month - birthMonth) - notYet;
  return { years: Math.floor(total / 12), months: ((total % 12) + 12) % 12 };
}
