// Проверка РАЗВЁРНУТЫХ функций. Пропускается, если не задан FUNCTIONS_BASE_URL.
// Лимит book: 8 запросов / 10 мин с одного IP — этот файл тратит 6, повторный запуск возможен через 10 минут.
import { randomBytes, randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

try { (process as any).loadEnvFile?.('.env'); } catch { /* .env необязателен */ }
const BASE = process.env.FUNCTIONS_BASE_URL?.replace(/\/$/, '');
const KEY = process.env.SUPABASE_ANON_KEY ?? process.env.VITE_SUPABASE_ANON_KEY ?? '';
const SLUG = process.env.LIVE_SLUG ?? 'graphite';

const call = async (fn: string, body: unknown) => {
  const r = await fetch(`${BASE}/${fn}`, { method: 'POST', headers: { 'content-type': 'application/json', apikey: KEY, authorization: `Bearer ${KEY}` }, body: JSON.stringify(body) });
  return { status: r.status, body: (await r.json().catch(() => ({}))) as any };
};
const newToken = () => randomBytes(32).toString('base64url');
const dayStr = (tz: string, plus: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(Date.now() + plus * 864e5));

describe.skipIf(!BASE)('Edge Functions (live)', () => {
  it('параллельные записи, идемпотентность, Моя запись, отмена', async () => {
    const root = BASE!.replace(/\/functions\/v1$/, '');
    const studio = await (await fetch(`${root}/rest/v1/rpc/public_studio`, {
      method: 'POST', headers: { 'content-type': 'application/json', apikey: KEY, authorization: `Bearer ${KEY}` }, body: JSON.stringify({ p_slug: SLUG }),
    })).json() as any;
    const serviceId = studio.services[0].id;

    let day = '', free: string[] = [];
    for (let i = 5; i <= 20 && !free.length; i++) {
      const d = dayStr(studio.timezone, i);
      const r = await call('slots', { slug: SLUG, serviceId, day: d });
      const ok = (r.body.slots ?? []).filter((s: any) => s.available).map((s: any) => s.starts_at as string);
      if (ok.length >= 2) { day = d; free = ok; }
    }
    expect(free.length, 'нет свободных слотов для теста').toBeGreaterThanOrEqual(2);
    const s1 = free[0], s2 = free[free.length - 1];
    const tokens: string[] = [];
    const person = { name: 'Тест Тестов', phone: '+7 900 000-00-00', car: 'Test car' };

    // 1) 4 одновременных запроса на один слот: успешно ровно столько, сколько постов у студии (graphite: 2)
    const attempts = await Promise.all(Array.from({ length: 4 }, () => {
      const token = newToken();
      return call('book', { slug: SLUG, serviceId, startsAt: s1, idempotencyKey: randomUUID(), token, ...person }).then((r) => ({ r, token }));
    }));
    const wins = attempts.filter((a) => a.r.status === 201);
    for (const a of attempts) if (a.r.status !== 201) expect([409, 429]).toContain(a.r.status);
    expect(wins).toHaveLength(2);
    tokens.push(...wins.map((w) => w.token));

    // 2) повтор с тем же ключом и токеном — та же запись
    const key = randomUUID(), token = newToken();
    const a = await call('book', { slug: SLUG, serviceId, startsAt: s2, idempotencyKey: key, token, ...person });
    const b = await call('book', { slug: SLUG, serviceId, startsAt: s2, idempotencyKey: key, token, ...person });
    expect(a.status).toBe(201);
    expect(b.status).toBe(200);
    expect(b.body.booking.id).toBe(a.body.booking.id);
    expect(b.body.booking.replayed).toBe(true);
    tokens.push(token);

    // 3) Моя запись и отмена (повторная отмена безопасна)
    const mine = await call('my-booking', { token });
    expect(mine.status).toBe(200);
    expect(mine.body.booking.status).toBe('booked');
    for (const t of tokens) {
      const c = await call('cancel-booking', { token: t });
      expect(c.status, `cancel ${day}`).toBe(200);
      expect(c.body.booking.status).toBe('cancelled');
    }
    expect((await call('cancel-booking', { token })).body.booking.status).toBe('cancelled');
  }, 60000);
});
