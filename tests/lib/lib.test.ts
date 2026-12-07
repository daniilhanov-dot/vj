import { describe, expect, it } from 'vitest';
import { ApiError, createApi } from '../../src/lib/api.ts';
import { formatDuration, formatPrice } from '../../src/lib/money.ts';
import { createBookingStore } from '../../src/lib/my-bookings.ts';
import { newIdempotencyKey, newToken } from '../../src/lib/secrets.ts';
import { dayLabel, slotTime, upcomingDays } from '../../src/lib/time.ts';

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};

describe('secrets', () => {
  it('токен: 43 символа base64url, каждый раз новый', () => {
    const a = newToken(), b = newToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a).not.toBe(b);
    expect(newIdempotencyKey()).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe('money', () => {
  it('цена и длительность', () => {
    expect(formatPrice(350000).replace(/\s/g, ' ')).toBe('3 500 ₽');
    expect(formatPrice(199900).replace(/\s/g, ' ')).toContain('1 999');
    expect(formatDuration(90)).toBe('1 ч 30 мин');
    expect(formatDuration(2880)).toBe('2 дн');
    expect(formatDuration(1500)).toBe('1 дн 1 ч');
  });
});

describe('time (часовой пояс студии, не устройства)', () => {
  it('слот показывается по часам студии', () => {
    expect(slotTime('2026-12-10T07:00:00Z', 'Europe/Moscow')).toBe('10:00');
    expect(slotTime('2026-12-10T07:00:00Z', 'Asia/Yekaterinburg')).toBe('12:00');
  });
  it('«сегодня» считается по студии: в Екатеринбурге уже следующий день', () => {
    const from = new Date('2026-12-10T20:00:00Z'); // 21:00 МСК, 01:00 следующего дня в Екатеринбурге
    expect(upcomingDays('Europe/Moscow', 3, from)).toEqual(['2026-12-10', '2026-12-11', '2026-12-12']);
    expect(upcomingDays('Asia/Yekaterinburg', 3, from)).toEqual(['2026-12-11', '2026-12-12', '2026-12-13']);
  });
  it('границы месяца и года', () => {
    expect(upcomingDays('UTC', 3, new Date('2026-12-30T12:00:00Z'))).toEqual(['2026-12-30', '2026-12-31', '2027-01-01']);
    expect(dayLabel('2026-12-10')).toMatch(/10/);
  });
});

describe('my-bookings store', () => {
  const t = 'A'.repeat(43);
  const b = (id: string) => ({ token: t, id, startsAt: '2026-12-10T07:00:00Z', serviceName: 'Мойка' });
  it('хранит по студиям отдельно, без дублей, новые первыми', () => {
    const s = createBookingStore(memory());
    s.add('graphite', b('1')); s.add('graphite', b('2')); s.add('graphite', b('1')); s.add('garage-nord', b('9'));
    expect(s.list('graphite').map((x) => x.id)).toEqual(['1', '2']);
    expect(s.list('garage-nord').map((x) => x.id)).toEqual(['9']);
    s.remove('graphite', '1');
    expect(s.list('graphite').map((x) => x.id)).toEqual(['2']);
    s.clear('graphite');
    expect(s.list('graphite')).toEqual([]);
  });
  it('повреждённые данные и недоступное хранилище не ломают приложение', () => {
    const mem = memory(); mem.setItem('my-bookings:x', '{не json');
    expect(createBookingStore(mem).list('x')).toEqual([]);
    mem.setItem('my-bookings:x', JSON.stringify([{ token: 'short', id: '1' }]));
    expect(createBookingStore(mem).list('x')).toEqual([]);
    const broken = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); }, removeItem: () => { throw new Error('denied'); } };
    const s = createBookingStore(broken);
    expect(() => s.add('x', b('1'))).not.toThrow();
    expect(s.list('x')).toEqual([]);
  });
});

describe('api client', () => {
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const booking = { id: 'b1', status: 'booked', service_name: 'Мойка', price_cents: 350000, duration_minutes: 90, starts_at: '2026-12-10T07:00:00Z', ends_at: '2026-12-10T08:30:00Z' };

  it('book: отправляет только разрешённые поля на нужный адрес с ключом', async () => {
    let seen: { url: string; init: RequestInit } | undefined;
    const api = createApi({ url: 'https://x.supabase.co/', anonKey: 'k', fetchImpl: async (url, init) => { seen = { url: String(url), init: init! }; return reply(201, { booking }); } });
    const out = await api.book({ slug: 'graphite', serviceId: 's', startsAt: '2026-12-10T07:00:00Z', name: 'И', phone: '+7 900 000-00-00', car: 'BMW', idempotencyKey: 'k'.repeat(20), token: newToken() });
    expect(out.id).toBe('b1');
    expect(seen!.url).toBe('https://x.supabase.co/functions/v1/book');
    expect(Object.keys(JSON.parse(String(seen!.init.body))).sort()).toEqual(['car', 'idempotencyKey', 'name', 'phone', 'serviceId', 'slug', 'startsAt', 'token']);
    expect((seen!.init.headers as Record<string, string>).apikey).toBe('k');
  });

  it('ошибки сервера превращаются в ApiError с кодом и русским текстом', async () => {
    const api = createApi({ url: 'https://x', anonKey: 'k', fetchImpl: async () => reply(409, { error: 'slot_taken', message: 'Это время только что заняли.' }) });
    const err = await api.slots('g', 's', '2026-12-10').catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(409);
    expect(err.code).toBe('slot_taken');
  });

  it('сеть недоступна и мусорный ответ не роняют приложение', async () => {
    const offline = createApi({ url: 'https://x', anonKey: 'k', fetchImpl: async () => { throw new TypeError('fail'); } });
    expect(await offline.myBooking('A'.repeat(43)).catch((e) => e)).toMatchObject({ code: 'network', status: 0 });
    const html = createApi({ url: 'https://x', anonKey: 'k', fetchImpl: async () => new Response('<html>', { status: 502 }) });
    expect(await html.cancel('A'.repeat(43)).catch((e) => e)).toMatchObject({ status: 502, code: 'unknown' });
  });

  it('студия не найдена -> 404', async () => {
    const api = createApi({ url: 'https://x', anonKey: 'k', fetchImpl: async () => reply(200, null) });
    expect(await api.studio('nope').catch((e) => e)).toMatchObject({ status: 404, code: 'studio_not_found' });
  });
});
