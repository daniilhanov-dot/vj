import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { handleBook, handleCancel, handleMyBooking, handleSlots, type Deps } from '../../supabase/functions/_shared/handlers.ts';

type Call = { fn: string; args: Record<string, unknown> };
function fake(over: { rpc?: (fn: string, a: Record<string, unknown>) => any; hit?: (k: string) => boolean | Promise<boolean> } = {}) {
  const calls: Call[] = [];
  const keys: string[] = [];
  const deps: Deps = {
    rpc: async (fn, args) => { calls.push({ fn, args }); return over.rpc ? over.rpc(fn, args) : { data: { id: 'b1', status: 'booked', replayed: false }, error: null }; },
    hit: async (k) => { keys.push(k); return over.hit ? over.hit(k) : true; },
  };
  return { deps, calls, keys };
}
const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request('http://local/fn', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const valid = () => ({
  slug: 'graphite', serviceId: randomUUID(), startsAt: new Date(Date.now() + 5 * 864e5).toISOString(),
  name: 'Иван', phone: '+7 900 123-45-67', car: 'BMW X5', idempotencyKey: randomUUID(), token: randomBytes(32).toString('base64url'),
});

describe('book', () => {
  it('preflight и метод', async () => {
    const f = fake();
    const o = await handleBook(new Request('http://local/fn', { method: 'OPTIONS' }), f.deps);
    expect(o.status).toBe(204);
    expect(o.headers.get('access-control-allow-origin')).toBe('*');
    expect((await handleBook(new Request('http://local/fn', { method: 'GET' }), f.deps)).status).toBe(405);
  });

  it('создаёт запись; в БД уходит только хеш токена, токен в ответе не возвращается', async () => {
    const f = fake(); const body = valid();
    const r = await handleBook(post(body), f.deps);
    expect(r.status).toBe(201);
    const call = f.calls[0];
    expect(call.fn).toBe('create_booking');
    expect(call.args.p_token_hash).toBe(sha(body.token));
    expect(JSON.stringify(call.args)).not.toContain(body.token);
    expect(await r.text()).not.toContain(body.token);
  });

  it('повтор с тем же ключом возвращает 200', async () => {
    const f = fake({ rpc: () => ({ data: { id: 'b1', replayed: true }, error: null }) });
    expect((await handleBook(post(valid()), f.deps)).status).toBe(200);
  });

  it('клиент не может передать цену, tenant, длительность или ресурс', async () => {
    for (const extra of [{ price_cents: 1 }, { tenant_id: randomUUID() }, { durationMinutes: 5 }, { resourceId: randomUUID() }]) {
      const f = fake();
      const r = await handleBook(post({ ...valid(), ...extra }), f.deps);
      expect(r.status).toBe(400);
      expect(f.calls).toHaveLength(0);
    }
  });

  it('валидация: телефон, имя, дата в прошлом, короткий ключ, плохой токен', async () => {
    const bad = [{ phone: 'abc' }, { name: '  ' }, { startsAt: '2001-01-01T00:00:00Z' }, { idempotencyKey: 'short' }, { token: 'x' }];
    for (const b of bad) {
      const f = fake();
      const r = await handleBook(post({ ...valid(), ...b }), f.deps);
      expect(r.status, JSON.stringify(b)).toBe(400);
      expect(f.calls).toHaveLength(0);
    }
  });

  it('маппинг ошибок БД и отсутствие утечек', async () => {
    const mk = (msg: string) => fake({ rpc: () => ({ data: null, error: { message: msg } }) });
    const taken = await handleBook(post(valid()), mk('slot_taken').deps);
    expect(taken.status).toBe(409);
    expect((await taken.json()).error).toBe('slot_taken');
    expect((await handleBook(post(valid()), mk('slot_not_allowed').deps)).status).toBe(422);
    expect((await handleBook(post(valid()), mk('idempotency_conflict').deps)).status).toBe(409);
    const secret = await handleBook(post(valid()), mk('relation "bookings" does not exist at secret_host').deps);
    expect(secret.status).toBe(500);
    expect(await secret.text()).not.toContain('secret_host');
  });

  it('лимит запросов: 429 с Retry-After и без обращения к БД', async () => {
    const f = fake({ hit: () => false });
    const r = await handleBook(post(valid()), f.deps);
    expect(r.status).toBe(429);
    expect(r.headers.get('retry-after')).toBeTruthy();
    expect(f.calls).toHaveLength(0);
  });

  it('если счётчик недоступен — 503, запись не создаётся', async () => {
    const f = fake({ hit: () => { throw new Error('db down'); } });
    expect((await handleBook(post(valid()), f.deps)).status).toBe(503);
    expect(f.calls).toHaveLength(0);
  });

  it('IP в ключе лимита хешируется', async () => {
    const f = fake();
    await handleBook(post(valid(), { 'x-forwarded-for': '203.0.113.9' }), f.deps);
    expect(f.keys.length).toBeGreaterThan(0);
    expect(f.keys.some((k) => k.includes('203.0.113.9'))).toBe(false);
  });

  it('битый JSON и слишком большое тело', async () => {
    const f = fake();
    expect((await handleBook(new Request('http://local/fn', { method: 'POST', body: '{oops' }), f.deps)).status).toBe(400);
    expect((await handleBook(new Request('http://local/fn', { method: 'POST', body: 'x'.repeat(5000) }), f.deps)).status).toBe(413);
  });
});

describe('my-booking / cancel / slots', () => {
  const token = randomBytes(32).toString('base64url');

  it('my-booking: хеш в БД, 404 для неизвестного, 400 для мусора', async () => {
    const f = fake({ rpc: () => ({ data: { id: 'b1' }, error: null }) });
    expect((await handleMyBooking(post({ token }), f.deps)).status).toBe(200);
    expect(f.calls[0]).toEqual({ fn: 'get_booking_by_token', args: { p_token_hash: sha(token) } });
    const nf = fake({ rpc: () => ({ data: null, error: { message: 'booking_not_found' } }) });
    expect((await handleMyBooking(post({ token }), nf.deps)).status).toBe(404);
    expect((await handleMyBooking(post({ token: 'nope' }), fake().deps)).status).toBe(400);
  });

  it('cancel: закрытое окно = 409, успех = 200', async () => {
    const closed = fake({ rpc: () => ({ data: null, error: { message: 'cancel_window_closed' } }) });
    const r = await handleCancel(post({ token }), closed.deps);
    expect(r.status).toBe(409);
    expect((await r.json()).error).toBe('cancel_window_closed');
    const ok = fake({ rpc: () => ({ data: { status: 'cancelled' }, error: null }) });
    expect((await handleCancel(post({ token }), ok.deps)).status).toBe(200);
    expect(ok.calls[0].fn).toBe('cancel_booking_by_token');
  });

  it('slots: валидный запрос и плохая дата', async () => {
    const f = fake({ rpc: () => ({ data: [{ starts_at: '2026-12-10T07:00:00Z', available: false }], error: null }) });
    const r = await handleSlots(post({ slug: 'graphite', serviceId: randomUUID(), day: '2026-12-10' }), f.deps);
    expect(r.status).toBe(200);
    expect((await r.json()).slots).toHaveLength(1);
    expect((await handleSlots(post({ slug: 'graphite', serviceId: randomUUID(), day: '10.12.2026' }), fake().deps)).status).toBe(400);
  });
});
