import { z } from 'zod';
import { CORS, HttpError, clientKey, json, readJson, sha256Hex } from './http.ts';

export interface Deps {
  rpc(fn: string, args: Record<string, unknown>): Promise<{ data: unknown; error: { message: string } | null }>;
  /** true = в пределах лимита. Атомарный счётчик в БД (rate_limit_hit). */
  hit(key: string, limit: number, windowSeconds: number): Promise<boolean>;
}

// ---- Схемы: клиент НЕ передаёт tenant_id, цену, длительность, ресурс. Лишние поля отклоняются. ----
const slug = z.string().regex(/^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$/);
const uuid = z.string().regex(/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/);
const token = z.string().regex(/^[A-Za-z0-9_-]{43}$/, 'Некорректный токен');
const startsAt = z.string().refine((v) => {
  const t = Date.parse(v);
  const now = Date.now();
  return /T/.test(v) && !Number.isNaN(t) && t > now - 86_400_000 && t < now + 400 * 86_400_000;
}, 'Некорректная дата и время');

export const bookSchema = z.object({
  slug,
  serviceId: uuid,
  startsAt,
  name: z.string().trim().min(1, 'Укажите имя').max(80),
  phone: z.string().trim().regex(/^\+?[0-9 ()-]{6,20}$/, 'Проверьте номер телефона'),
  car: z.string().trim().min(1, 'Укажите автомобиль').max(80),
  idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{16,100}$/),
  token,
}).strict();

export const slotsSchema = z.object({
  slug, serviceId: uuid, day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Дата ГГГГ-ММ-ДД'),
}).strict();
export const tokenSchema = z.object({ token }).strict();

// ---- Ошибки БД -> HTTP ----
const DB_ERRORS: Record<string, [number, string]> = {
  slot_taken: [409, 'Это время только что заняли. Выберите другое.'],
  slot_not_allowed: [422, 'На это время записаться нельзя.'],
  service_not_found: [404, 'Услуга не найдена.'],
  studio_not_found: [404, 'Студия не найдена.'],
  idempotency_conflict: [409, 'Этот запрос уже использован с другими данными.'],
  bad_request: [400, 'Некорректный запрос.'],
  booking_not_found: [404, 'Запись не найдена.'],
  cancel_window_closed: [409, 'Отменить онлайн уже нельзя — позвоните в студию.'],
  cannot_cancel: [409, 'Эту запись нельзя отменить.'],
};

function dbError(message: string): Response {
  const m = message.trim();
  const hit = DB_ERRORS[m];
  if (hit) return json({ error: m, message: hit[1] }, hit[0]);
  if (/violates check constraint/.test(m)) return json({ error: 'invalid_input', message: 'Проверьте введённые данные' }, 422);
  console.error('db error:', m); // подробности только в логах функции
  return json({ error: 'internal', message: 'Внутренняя ошибка. Попробуйте ещё раз.' }, 500);
}

function fieldErrors(err: { issues: { path: PropertyKey[]; message: string }[] }): Record<string, string> {
  const out: Record<string, string> = {};
  for (const i of err.issues) out[i.path.map(String).join('.') || '_'] ??= i.message;
  return out;
}

async function limited(deps: Deps, key: string, limit: number, windowSeconds: number): Promise<Response | null> {
  let ok: boolean;
  try {
    ok = await deps.hit(key, limit, windowSeconds);
  } catch {
    return json({ error: 'unavailable', message: 'Сервис временно недоступен' }, 503);
  }
  return ok
    ? null
    : json({ error: 'rate_limited', message: 'Слишком много запросов. Попробуйте чуть позже.' }, 429, {
        'retry-after': String(windowSeconds),
      });
}

async function guard(req: Request, fn: () => Promise<Response>): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, { allow: 'POST, OPTIONS' });
  try {
    return await fn();
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.code, message: e.message }, e.status);
    console.error(e);
    return json({ error: 'internal', message: 'Внутренняя ошибка' }, 500);
  }
}

// ---- Обработчики ----
export const handleBook = (req: Request, deps: Deps) => guard(req, async () => {
  const ip = await clientKey(req);
  const early = await limited(deps, `book:ip:${ip}`, 8, 600);
  if (early) return early;
  const parsed = bookSchema.safeParse(await readJson(req));
  if (!parsed.success) return json({ error: 'invalid_input', message: 'Проверьте введённые данные', fields: fieldErrors(parsed.error) }, 400);
  const b = parsed.data;
  const perTenant = await limited(deps, `book:tenant:${b.slug}`, 200, 3600);
  if (perTenant) return perTenant;
  const { data, error } = await deps.rpc('create_booking', {
    p_slug: b.slug,
    p_service_id: b.serviceId,
    p_starts_at: new Date(b.startsAt).toISOString(),
    p_name: b.name,
    p_phone: b.phone,
    p_car: b.car,
    p_idempotency_key: b.idempotencyKey,
    p_token_hash: await sha256Hex(b.token), // в БД уходит только хеш
  });
  if (error) return dbError(error.message);
  return json({ booking: data }, (data as { replayed?: boolean } | null)?.replayed ? 200 : 201);
});

export const handleSlots = (req: Request, deps: Deps) => guard(req, async () => {
  const early = await limited(deps, `slots:ip:${await clientKey(req)}`, 120, 600);
  if (early) return early;
  const parsed = slotsSchema.safeParse(await readJson(req));
  if (!parsed.success) return json({ error: 'invalid_input', message: 'Проверьте запрос', fields: fieldErrors(parsed.error) }, 400);
  const { data, error } = await deps.rpc('available_slots', {
    p_slug: parsed.data.slug, p_service_id: parsed.data.serviceId, p_day: parsed.data.day,
  });
  if (error) return dbError(error.message);
  return json({ slots: data ?? [] });
});

async function byToken(req: Request, deps: Deps, fn: string, perIp: number): Promise<Response> {
  const early = await limited(deps, `${fn}:ip:${await clientKey(req)}`, perIp, 600);
  if (early) return early;
  const parsed = tokenSchema.safeParse(await readJson(req));
  if (!parsed.success) return json({ error: 'invalid_input', message: 'Некорректная ссылка на запись' }, 400);
  const { data, error } = await deps.rpc(fn, { p_token_hash: await sha256Hex(parsed.data.token) });
  if (error) return dbError(error.message);
  return json({ booking: data });
}
export const handleMyBooking = (req: Request, deps: Deps) =>
  guard(req, () => byToken(req, deps, 'get_booking_by_token', 60));
export const handleCancel = (req: Request, deps: Deps) =>
  guard(req, () => byToken(req, deps, 'cancel_booking_by_token', 20));
