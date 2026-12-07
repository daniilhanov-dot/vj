import type { BusinessConfig } from './schema.ts';
import { DAY_KEYS } from './constants.ts';

// Чистые функции: business.json -> строки таблиц. Здесь нет сети, поэтому они покрыты тестами.

export function rubToCents(rub: number): number {
  return Math.round(rub * 100);
}

export function toTenantRow(c: BusinessConfig) {
  return {
    name: c.name,
    description: c.description,
    timezone: c.timezone,
    phone: c.phone,
    address: c.address,
    accent: c.accent.toUpperCase(),
    slot_minutes: c.booking.slotMinutes,
    min_notice_minutes: c.booking.minNoticeMinutes,
    cancel_before_hours: c.booking.cancelBeforeHours,
  };
}

export function toResourceRows(c: BusinessConfig) {
  return c.resources.map((r, i) => ({ name: r.name, sort: i + 1 }));
}

export function toServiceRows(c: BusinessConfig) {
  return c.services.map((s, i) => ({
    name: s.name,
    price_cents: rubToCents(s.price),
    duration_minutes: s.durationMinutes,
    buffer_minutes: s.bufferMinutes,
    sort: i + 1,
  }));
}

// weekday в БД: 0 = понедельник ... 6 = воскресенье. Для выходного оставляем допустимые часы.
export function toHoursRows(c: BusinessConfig, tenantId: string) {
  return DAY_KEYS.map((key, weekday) => {
    const h = c.hours[key];
    return {
      tenant_id: tenantId,
      weekday,
      open_time: h ? h.open : '09:00',
      close_time: h ? h.close : '18:00',
      closed: h === null,
    };
  });
}

export function toDaysOffRows(c: BusinessConfig, tenantId: string) {
  return c.daysOff.map((d) => ({ tenant_id: tenantId, day: d.date, note: d.note ?? null }));
}
