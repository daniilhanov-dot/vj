import { formatInTimeZone } from 'date-fns-tz';

/** Время слота по часовому поясу СТУДИИ (не устройства): «10:30». */
export const slotTime = (iso: string, tz: string): string => formatInTimeZone(new Date(iso), tz, 'HH:mm');

/** Ближайшие `count` календарных дат студии в формате ГГГГ-ММ-ДД, начиная с «сегодня» по её часам. */
export function upcomingDays(tz: string, count: number, from: Date = new Date()): string[] {
  const [y, m, d] = formatInTimeZone(from, tz, 'yyyy-MM-dd').split('-').map(Number);
  return Array.from({ length: count }, (_, i) => new Date(Date.UTC(y, m - 1, d + i)).toISOString().slice(0, 10));
}

export function dayLabel(day: string, locale = 'ru-RU'): string {
  return new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
    .format(new Date(`${day}T00:00:00Z`));
}

export function formatWhen(iso: string, tz: string, locale = 'ru-RU'): string {
  return new Intl.DateTimeFormat(locale, {
    weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: tz,
  }).format(new Date(iso));
}
