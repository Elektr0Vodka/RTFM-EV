import { formatDateTime } from './dateTimeFormat';

/** Milliseconds of the local midnight that starts the day of `ms`. */
export function startOfLocalDay(ms: number): number {
  return new Date(ms).setHours(0, 0, 0, 0);
}

/**
 * The words above a day in a list: today, yesterday, else "Friday, December 26",
 * with the year when it is not this year. Both days are local midnights
 * (`startOfLocalDay`).
 */
export function formatDayLabel(
  day: number,
  today: number,
  words: { today: string; yesterday: string }
): string {
  if (day === today) return words.today;
  const now = new Date(today);
  // By calendar and not by 24 hours: a day can last 23 or 25 hours.
  if (day === new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).getTime()) {
    return words.yesterday;
  }
  return formatDateTime(day, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    ...(new Date(day).getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  });
}
