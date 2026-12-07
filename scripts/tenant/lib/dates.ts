import type { BusinessConfig } from './schema.ts';
import { DAY_KEYS } from './constants.ts';

// Дата «сегодня» в часовом поясе студии, формат ГГГГ-ММ-ДД.
export function todayIn(timezone: string, now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export function addDays(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

// 0 = понедельник ... 6 = воскресенье (как weekday в БД)
export function weekdayIndex(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
}

// Ближайший будущий рабочий день (не сегодня): для проверки выдачи слотов.
export function nextOpenDay(c: BusinessConfig, today: string): string | null {
  const off = new Set(c.daysOff.map((d) => d.date));
  for (let i = 1; i <= 30; i++) {
    const day = addDays(today, i);
    if (c.hours[DAY_KEYS[weekdayIndex(day)]] && !off.has(day)) return day;
  }
  return null;
}
