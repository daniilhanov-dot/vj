import { afterAll, describe, expect, it } from 'vitest';
import { Pool, type PoolClient } from 'pg';
import { createHash, randomBytes, randomUUID } from 'node:crypto';

const pool = new Pool({
  connectionString: process.env.DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres',
  max: 25,
});
const sha = (t: string) => createHash('sha256').update(t).digest('hex');

type Fx = { id: string; slug: string; resources: string[]; short: string; long: string };

async function makeTenant(resources = 1, cancelHours = 24): Promise<Fx> {
  const slug = 'test-' + randomBytes(5).toString('hex');
  const { rows: [t] } = await pool.query(
    `insert into tenants(slug,name,status,timezone,slot_minutes,min_notice_minutes,cancel_before_hours)
     values ($1,$1,'live','UTC',30,0,$2) returning id`, [slug, cancelHours]);
  for (let wd = 0; wd < 7; wd++) {
    await pool.query(`insert into working_hours(tenant_id,weekday,open_time,close_time) values ($1,$2,'00:00','23:59')`, [t.id, wd]);
  }
  const res: string[] = [];
  for (let i = 0; i < resources; i++) {
    const { rows } = await pool.query(`insert into resources(tenant_id,name,sort) values ($1,$2,$3) returning id`, [t.id, `R${i}`, i]);
    res.push(rows[0].id);
  }
  const s1 = await pool.query(`insert into services(tenant_id,name,price_cents,duration_minutes,buffer_minutes) values ($1,'Short',5000,60,30) returning id`, [t.id]);
  const s2 = await pool.query(`insert into services(tenant_id,name,price_cents,duration_minutes,buffer_minutes) values ($1,'Long',90000,2880,60) returning id`, [t.id]);
  return { id: t.id, slug, resources: res, short: s1.rows[0].id, long: s2.rows[0].id };
}

async function at(dayOffset: number, hhmm: string): Promise<string> {
  const { rows } = await pool.query(
    `select to_char(((((now() at time zone 'UTC')::date + $1::int) + $2::time) at time zone 'UTC') at time zone 'UTC',
                    'YYYY-MM-DD"T"HH24:MI:SS"Z"') as ts`, [dayOffset, hhmm]);
  return rows[0].ts;
}
async function dayStr(dayOffset: number): Promise<string> {
  const { rows } = await pool.query(`select to_char((now() at time zone 'UTC')::date + $1::int,'YYYY-MM-DD') as d`, [dayOffset]);
  return rows[0].d;
}

async function book(fx: Fx, serviceId: string, ts: string, over: { key?: string; token?: string } = {}) {
  const token = over.token ?? randomBytes(32).toString('base64url');
  const { rows } = await pool.query(
    'select public.create_booking($1,$2,$3,$4,$5,$6,$7,$8) as r',
    [fx.slug, serviceId, ts, 'Тест', '+7 900 000-00-00', 'Test car', over.key ?? randomUUID(), sha(token)]);
  return { ...rows[0].r, token } as Record<string, any>;
}

async function makeOwner(fx: Fx): Promise<string> {
  const id = randomUUID();
  await pool.query(`insert into auth.users(id,email) values ($1,$2)`, [id, `test-${id}@example.test`]);
  await pool.query(`insert into tenant_members(tenant_id,user_id) values ($1,$2)`, [fx.id, id]);
  return id;
}

async function asRole<T>(role: 'anon' | 'authenticated', userId: string | null,
                         fn: (c: PoolClient) => Promise<T>, commit = false): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query('begin');
    await c.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: userId, role })]);
    await c.query(`set local role ${role}`);
    const r = await fn(c);
    await c.query(commit ? 'commit' : 'rollback');
    return r;
  } catch (e) {
    await c.query('rollback');
    throw e;
  } finally {
    c.release();
  }
}

afterAll(async () => {
  await pool.query(`delete from tenants where slug like 'test-%'`);
  await pool.query(`delete from auth.users where email like 'test-%@example.test'`);
  await pool.end();
});

describe('конкурентность и ресурсы', () => {
  it('из 12 одновременных записей на один бокс успешна ровно одна', async () => {
    const fx = await makeTenant(1);
    const ts = await at(3, '10:00');
    const res = await Promise.allSettled(Array.from({ length: 12 }, () => book(fx, fx.short, ts)));
    expect(res.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    for (const r of res) if (r.status === 'rejected') expect(String(r.reason.message)).toMatch(/slot_taken/);
    const { rows } = await pool.query('select count(*)::int n from resource_occupancies where tenant_id=$1', [fx.id]);
    expect(rows[0].n).toBe(1);
  });

  it('два ресурса: ровно две записи, на разные ресурсы', async () => {
    const fx = await makeTenant(2);
    const ts = await at(3, '10:00');
    const res = await Promise.allSettled(Array.from({ length: 6 }, () => book(fx, fx.short, ts)));
    const ok = res.filter((r): r is PromiseFulfilledResult<any> => r.status === 'fulfilled');
    expect(ok).toHaveLength(2);
    expect(new Set(ok.map((r) => r.value.resource_id)).size).toBe(2);
  });

  it('многодневная услуга занимает все дни и буфер', async () => {
    const fx = await makeTenant(1);
    await book(fx, fx.long, await at(3, '10:00'));
    await expect(book(fx, fx.short, await at(4, '10:00'))).rejects.toThrow(/slot_taken/);
    await expect(book(fx, fx.short, await at(5, '10:00'))).rejects.toThrow(/slot_taken/); // буфер до 11:00
    await expect(book(fx, fx.short, await at(5, '11:00'))).resolves.toBeTruthy();
  });

  it('блокировка поста и запись используют одну таблицу занятости', async () => {
    const fx = await makeTenant(1);
    await pool.query(
      `insert into resource_occupancies(tenant_id,resource_id,kind,period,reason)
       values ($1,$2,'block',tstzrange($3::timestamptz,$4::timestamptz,'[)'),'test')`,
      [fx.id, fx.resources[0], await at(3, '12:00'), await at(3, '14:00')]);
    await expect(book(fx, fx.short, await at(3, '12:00'))).rejects.toThrow(/slot_taken/);
    await expect(book(fx, fx.short, await at(3, '14:00'))).resolves.toBeTruthy();
  });

  it('нерабочий момент и сетка слотов отклоняются', async () => {
    const fx = await makeTenant(1);
    await expect(book(fx, fx.short, await at(3, '10:10'))).rejects.toThrow(/slot_not_allowed/);
    await pool.query(`insert into days_off(tenant_id, day) values ($1, (now() at time zone 'UTC')::date + 4)`, [fx.id]);
    await expect(book(fx, fx.short, await at(4, '10:00'))).rejects.toThrow(/slot_not_allowed/);
  });

  it('available_slots помечает занятое время', async () => {
    const fx = await makeTenant(1);
    const ts = await at(3, '10:00');
    await book(fx, fx.short, ts);
    const rows = await asRole('anon', null, async (c) =>
      (await c.query(`select to_char(starts_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"') as ts, available
                      from public.available_slots($1,$2,$3::date)`, [fx.slug, fx.short, await dayStr(3)])).rows);
    expect(rows.find((r) => r.ts === ts)?.available).toBe(false);
    expect(rows.some((r) => r.available)).toBe(true);
  });
});

describe('идемпотентность, отмена, цена', () => {
  it('повтор с тем же ключом и токеном возвращает ту же запись', async () => {
    const fx = await makeTenant(1);
    const ts = await at(3, '10:00');
    const key = randomUUID(), token = randomBytes(32).toString('base64url');
    const a = await book(fx, fx.short, ts, { key, token });
    const b = await book(fx, fx.short, ts, { key, token });
    expect(b.id).toBe(a.id);
    expect(b.replayed).toBe(true);
    const { rows } = await pool.query('select count(*)::int n from bookings where tenant_id=$1', [fx.id]);
    expect(rows[0].n).toBe(1);
    await expect(book(fx, fx.short, ts, { key })).rejects.toThrow(/idempotency_conflict/);
  });

  it('одновременные повторы с одним ключом создают одну запись', async () => {
    const fx = await makeTenant(2);
    const ts = await at(3, '10:00');
    const key = randomUUID(), token = randomBytes(32).toString('base64url');
    const res = await Promise.all(Array.from({ length: 8 }, () => book(fx, fx.short, ts, { key, token })));
    expect(new Set(res.map((r) => r.id)).size).toBe(1);
  });

  it('отмена по токену освобождает слот, повторная отмена безопасна', async () => {
    const fx = await makeTenant(1);
    const ts = await at(3, '10:00');
    const a = await book(fx, fx.short, ts);
    const h = sha(a.token);
    const c1 = await pool.query('select public.cancel_booking_by_token($1) r', [h]);
    expect(c1.rows[0].r.status).toBe('cancelled');
    const c2 = await pool.query('select public.cancel_booking_by_token($1) r', [h]);
    expect(c2.rows[0].r.status).toBe('cancelled');
    await expect(book(fx, fx.short, ts)).resolves.toBeTruthy();
  });

  it('правила отмены: окно закрыто', async () => {
    const fx = await makeTenant(1, 24 * 30);
    const a = await book(fx, fx.short, await at(3, '10:00'));
    await expect(pool.query('select public.cancel_booking_by_token($1)', [sha(a.token)])).rejects.toThrow(/cancel_window_closed/);
  });

  it('историческая цена не меняется при смене цены услуги', async () => {
    const fx = await makeTenant(1);
    const a = await book(fx, fx.short, await at(3, '10:00'));
    await pool.query('update services set price_cents = 9999, duration_minutes = 15 where id=$1', [fx.short]);
    const { rows } = await pool.query('select price_cents, duration_minutes from bookings where id=$1', [a.id]);
    expect(rows[0]).toEqual({ price_cents: 5000, duration_minutes: 60 });
  });
});

describe('владелец: перенос, статусы, платежи', () => {
  it('неудачный перенос не теряет исходную бронь', async () => {
    const fx = await makeTenant(1);
    const owner = await makeOwner(fx);
    await book(fx, fx.short, await at(3, '10:00'));
    const b = await book(fx, fx.short, await at(3, '14:00'));
    const busy = await at(3, '10:00');
    await expect(asRole('authenticated', owner, (c) =>
      c.query('select public.owner_reschedule($1,$2)', [b.id, busy]), true)).rejects.toThrow(/slot_taken/);
    const { rows } = await pool.query(
      `select to_char(b.starts_at at time zone 'UTC','HH24:MI') s, to_char(lower(o.period) at time zone 'UTC','HH24:MI') o
       from bookings b join resource_occupancies o on o.booking_id=b.id where b.id=$1`, [b.id]);
    expect(rows[0]).toEqual({ s: '14:00', o: '14:00' });
  });

  it('успешный перенос обновляет бронь и занятость вместе', async () => {
    const fx = await makeTenant(1);
    const owner = await makeOwner(fx);
    const b = await book(fx, fx.short, await at(3, '14:00'));
    const target = await at(3, '16:00');
    await asRole('authenticated', owner, (c) => c.query('select public.owner_reschedule($1,$2)', [b.id, target]), true);
    const { rows } = await pool.query(
      `select to_char(b.starts_at at time zone 'UTC','HH24:MI') s, to_char(lower(o.period) at time zone 'UTC','HH24:MI') o
       from bookings b join resource_occupancies o on o.booking_id=b.id where b.id=$1`, [b.id]);
    expect(rows[0]).toEqual({ s: '16:00', o: '16:00' });
  });

  it('платежи и возвраты: нельзя вернуть больше оплаченного', async () => {
    const fx = await makeTenant(1);
    const owner = await makeOwner(fx);
    const b = await book(fx, fx.short, await at(3, '10:00'));
    const call = (kind: string, amount: number) =>
      asRole('authenticated', owner, (c) => c.query('select public.owner_add_payment($1,$2,$3) r', [b.id, kind, amount]), true);
    await call('payment', 3000);
    await expect(call('refund', 4000)).rejects.toThrow(/refund_exceeds_paid/);
    const r = await call('refund', 1000);
    expect(r.rows[0].r.net_cents).toBe(2000);
  });
});

describe('RLS и изоляция tenant', () => {
  it('anon не читает таблицы и не вызывает серверные функции', async () => {
    const fx = await makeTenant(1);
    await expect(asRole('anon', null, (c) => c.query('select * from bookings'))).rejects.toThrow(/permission denied/);
    await expect(asRole('anon', null, (c) => c.query('select * from payments'))).rejects.toThrow(/permission denied/);
    await expect(asRole('anon', null, async (c) =>
      c.query('select public.create_booking($1,$2,$3,$4,$5,$6,$7,$8)',
        [fx.slug, fx.short, await at(3, '10:00'), 'x', '+7 900 000-00-00', 'c', randomUUID(), 'a'.repeat(64)])))
      .rejects.toThrow(/permission denied/);
  });

  it('владелец видит только свои записи и не видит token hash', async () => {
    const a = await makeTenant(1), b = await makeTenant(1);
    const ownerA = await makeOwner(a);
    await book(a, a.short, await at(3, '10:00'));
    await book(b, b.short, await at(3, '10:00'));
    const rows = await asRole('authenticated', ownerA, async (c) => (await c.query('select tenant_id from bookings')).rows);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.tenant_id === a.id)).toBe(true);
    await expect(asRole('authenticated', ownerA, (c) => c.query('select access_token_hash from bookings'))).rejects.toThrow(/permission denied/);
  });

  it('владелец A не может менять записи и услуги студии B', async () => {
    const a = await makeTenant(1), b = await makeTenant(1);
    const ownerA = await makeOwner(a);
    const bb = await book(b, b.short, await at(3, '10:00'));
    await expect(asRole('authenticated', ownerA, (c) => c.query('select public.owner_cancel_booking($1)', [bb.id]))).rejects.toThrow(/forbidden/);
    const upd = await asRole('authenticated', ownerA, (c) => c.query('update services set price_cents=1 where id=$1', [b.short]));
    expect(upd.rowCount).toBe(0);
  });

  it('authenticated не может создавать записи в обход Edge Function', async () => {
    const fx = await makeTenant(1);
    const owner = await makeOwner(fx);
    await expect(asRole('authenticated', owner, async (c) =>
      c.query('select public.create_booking($1,$2,$3,$4,$5,$6,$7,$8)',
        [fx.slug, fx.short, await at(3, '10:00'), 'x', '+7 900 000-00-00', 'c', randomUUID(), 'a'.repeat(64)])))
      .rejects.toThrow(/permission denied/);
  });
});
