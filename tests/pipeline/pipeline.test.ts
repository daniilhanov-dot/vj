import { describe, expect, it } from 'vitest';
import { listTenantSlugs, loadTenant, parseBusiness } from '../../scripts/tenant/lib/load.ts';
import { addDays, nextOpenDay, todayIn, weekdayIndex } from '../../scripts/tenant/lib/dates.ts';
import { liveProblems } from '../../scripts/tenant/lib/readiness.ts';
import { rubToCents, toHoursRows, toServiceRows, toTenantRow } from '../../scripts/tenant/lib/mapping.ts';

function base(): Record<string, any> {
  return {
    slug: 'test-studio',
    name: 'Тест',
    description: 'Достаточно длинное описание студии.',
    timezone: 'Europe/Moscow',
    phone: '+7 912 345-67-89',
    address: 'Москва, ул. Тестовая, 5',
    accent: '#112233',
    resources: [{ name: 'Пост 1' }],
    services: [{ name: 'Мойка', price: 1500.5, durationMinutes: 60 }],
    hours: { mon: { open: '09:00', close: '18:00' }, tue: null, wed: null, thu: null, fri: null, sat: null, sun: null },
    owner: { email: 'boss@studio.ru' },
    images: { hero: 'photos/hero.jpg' },
  };
}
const errorsOf = (o: unknown) => {
  const r = parseBusiness(o);
  return r.ok ? [] : r.errors;
};

describe('business.json: схема', () => {
  it('минимальный корректный конфиг проходит, значения по умолчанию подставляются', () => {
    const r = parseBusiness(base());
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.config.booking).toEqual({ slotMinutes: 30, minNoticeMinutes: 60, cancelBeforeHours: 24 });
      expect(r.config.services[0].bufferMinutes).toBe(0);
      expect(r.config.daysOff).toEqual([]);
    }
  });
  it('отклоняет неизвестное поле (опечатку)', () => {
    expect(errorsOf({ ...base(), colour: 'red' }).length).toBeGreaterThan(0);
  });
  it('отклоняет плохой slug, цвет и часовой пояс', () => {
    expect(errorsOf({ ...base(), slug: 'Bad Slug' }).join()).toMatch(/slug/);
    expect(errorsOf({ ...base(), accent: 'blue' }).join()).toMatch(/accent/);
    expect(errorsOf({ ...base(), timezone: 'Mars/Base' }).join()).toMatch(/timezone/);
  });
  it('отклоняет дубли услуг и постов без учёта регистра', () => {
    const c = base();
    c.services.push({ name: 'мойка', price: 1, durationMinutes: 30 });
    c.resources.push({ name: 'ПОСТ 1' });
    const e = errorsOf(c).join('\n');
    expect(e).toMatch(/услуга/);
    expect(e).toMatch(/пост/);
  });
  it('отклоняет цену с долями копейки и отрицательную', () => {
    const c = base();
    c.services[0].price = 10.005;
    expect(errorsOf(c).join()).toMatch(/price/);
    c.services[0].price = -1;
    expect(errorsOf(c).join()).toMatch(/price/);
  });
  it('отклоняет open >= close и студию без рабочих дней', () => {
    const c = base();
    c.hours.mon = { open: '18:00', close: '09:00' };
    expect(errorsOf(c).join()).toMatch(/hours\.mon/);
    const d = base();
    d.hours.mon = null;
    expect(errorsOf(d).join()).toMatch(/выходные/);
  });
  it('отклоняет несуществующую дату выходного и небезопасные пути картинок', () => {
    const c = base();
    c.daysOff = [{ date: '2026-02-30' }];
    expect(errorsOf(c).join()).toMatch(/daysOff/);
    const d = base();
    d.images = { hero: '../secret.jpg' };
    expect(errorsOf(d).join()).toMatch(/images\.hero/);
    d.images = { hero: 'photos/hero.gif' };
    expect(errorsOf(d).join()).toMatch(/images\.hero/);
  });
});

describe('демо-студии из tenants/', () => {
  it('обе демо-студии найдены и проходят загрузку вместе с фото', () => {
    const slugs = listTenantSlugs();
    expect(slugs).toEqual(expect.arrayContaining(['graphite', 'garage-nord']));
    for (const slug of ['graphite', 'garage-nord']) {
      const r = loadTenant(slug);
      expect(r.ok, r.ok ? '' : r.errors.join('; ')).toBe(true);
    }
  });
  it('студии различаются, а демо-данные не годятся для live', () => {
    const a = loadTenant('graphite');
    const b = loadTenant('garage-nord');
    if (!a.ok || !b.ok) throw new Error('не загрузились');
    expect(a.config.timezone).not.toBe(b.config.timezone);
    expect(a.config.accent).not.toBe(b.config.accent);
    expect(a.config.booking.slotMinutes).not.toBe(b.config.booking.slotMinutes);
    expect(liveProblems(a.config).length).toBeGreaterThan(0);
    expect(liveProblems(b.config).length).toBeGreaterThan(0);
  });
  it('несуществующая студия даёт понятную ошибку', () => {
    const r = loadTenant('no-such-studio');
    expect(r.ok).toBe(false);
  });
});

describe('готовность к live', () => {
  it('реальные данные проходят', () => {
    const r = parseBusiness(base());
    if (!r.ok) throw new Error('конфиг не прошёл');
    expect(liveProblems(r.config)).toEqual([]);
  });
  it('заглушки телефона, адреса и email владельца отклоняются', () => {
    const c = base();
    c.phone = '+7 000 000-00-01';
    c.address = 'Адрес образца, 1';
    c.owner.email = 'x@example.com';
    const r = parseBusiness(c);
    if (!r.ok) throw new Error('конфиг не прошёл');
    expect(liveProblems(r.config)).toHaveLength(3);
  });
});

describe('маппинг в строки БД', () => {
  it('рубли в копейки без ошибок округления', () => {
    expect(rubToCents(3500)).toBe(350000);
    expect(rubToCents(1500.5)).toBe(150050);
    expect(rubToCents(19.99)).toBe(1999);
    expect(rubToCents(0.29)).toBe(29);
  });
  it('часы: понедельник = 0, выходной получает допустимые часы и closed', () => {
    const r = parseBusiness(base());
    if (!r.ok) throw new Error('конфиг не прошёл');
    const rows = toHoursRows(r.config, 'T');
    expect(rows).toHaveLength(7);
    expect(rows[0]).toMatchObject({ weekday: 0, open_time: '09:00', close_time: '18:00', closed: false });
    expect(rows[6]).toMatchObject({ weekday: 6, closed: true });
    expect(rows.every((x) => x.closed || x.open_time < x.close_time)).toBe(true);
  });
  it('услуги и студия соответствуют колонкам таблиц', () => {
    const r = parseBusiness(base());
    if (!r.ok) throw new Error('конфиг не прошёл');
    expect(toServiceRows(r.config)[0]).toEqual({
      name: 'Мойка', price_cents: 150050, duration_minutes: 60, buffer_minutes: 0, sort: 1,
    });
    expect(toTenantRow(r.config)).toMatchObject({ slot_minutes: 30, cancel_before_hours: 24, accent: '#112233' });
  });
});

describe('даты в часовом поясе студии', () => {
  it('«сегодня» зависит от часового пояса на границе суток', () => {
    const now = new Date('2026-12-07T21:30:00Z'); // 00:30 8 декабря в Москве, 02:30 в Екатеринбурге
    expect(todayIn('Europe/Moscow', now)).toBe('2026-12-08');
    expect(todayIn('Asia/Yekaterinburg', now)).toBe('2026-12-08');
    expect(todayIn('America/New_York', now)).toBe('2026-12-07');
  });
  it('addDays переходит через месяц и год, weekdayIndex: пн = 0', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(weekdayIndex('2026-12-07')).toBe(0); // понедельник
    expect(weekdayIndex('2026-12-13')).toBe(6); // воскресенье
  });
  it('ближайший рабочий день пропускает выходные и days_off', () => {
    const c = base();
    c.hours.tue = { open: '09:00', close: '18:00' };
    c.daysOff = [{ date: '2026-12-08' }];
    const r = parseBusiness(c);
    if (!r.ok) throw new Error('конфиг не прошёл');
    // сегодня пн 7 декабря; вт 8-е выходной по конфигу; ближайший открытый: пн 14-е
    expect(nextOpenDay(r.config, '2026-12-07')).toBe('2026-12-14');
  });
});
