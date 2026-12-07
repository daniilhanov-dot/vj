import { z } from 'zod';

export class ApiError extends Error {
  status: number;
  code: string;
  fields?: Record<string, string>;
  constructor(status: number, code: string, message: string, fields?: Record<string, string>) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

const studioSchema = z.object({
  slug: z.string(), name: z.string(), description: z.string(),
  status: z.enum(['preview', 'live']), timezone: z.string(), phone: z.string(), address: z.string(),
  accent: z.string(), cancel_before_hours: z.number(),
  hero_path: z.string().nullable().optional(), logo_path: z.string().nullable().optional(),
  currency: z.string().optional(), locale: z.string().optional(),
  services: z.array(z.object({ id: z.string(), name: z.string(), price_cents: z.number(), duration_minutes: z.number() })),
  hours: z.array(z.object({ weekday: z.number(), open: z.string(), close: z.string(), closed: z.boolean() })),
  days_off: z.array(z.string()),
}).passthrough();
export type Studio = z.infer<typeof studioSchema>;

const slotsSchema = z.object({ slots: z.array(z.object({ starts_at: z.string(), available: z.boolean() })) });
export type Slot = z.infer<typeof slotsSchema>['slots'][number];

const bookingSchema = z.object({
  id: z.string(),
  status: z.enum(['booked', 'arrived', 'done', 'cancelled']),
  service_name: z.string(), price_cents: z.number(), duration_minutes: z.number(),
  starts_at: z.string(), ends_at: z.string(),
  customer_name: z.string().optional(), phone: z.string().optional(), car: z.string().optional(),
  replayed: z.boolean().optional(),
  studio_name: z.string().optional(), studio_slug: z.string().optional(), address: z.string().optional(),
  studio_phone: z.string().optional(), timezone: z.string().optional(),
  cancel_before_hours: z.number().optional(), can_cancel: z.boolean().optional(),
}).passthrough();
export type Booking = z.infer<typeof bookingSchema>;
const bookingEnvelope = z.object({ booking: bookingSchema });

export type BookInput = {
  slug: string; serviceId: string; startsAt: string; name: string; phone: string; car: string;
  idempotencyKey: string; token: string;
};

export function createApi(cfg: { url: string; anonKey: string; fetchImpl?: typeof fetch }) {
  const base = cfg.url.replace(/\/$/, '');
  const doFetch = cfg.fetchImpl ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const headers = { 'content-type': 'application/json', apikey: cfg.anonKey, authorization: `Bearer ${cfg.anonKey}` };

  async function post(path: string, body: unknown): Promise<unknown> {
    let res: Response;
    try {
      res = await doFetch(`${base}${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
    } catch {
      throw new ApiError(0, 'network', 'Нет соединения. Проверьте интернет и повторите.');
    }
    const data = (await res.json().catch(() => null)) as any;
    if (!res.ok) {
      throw new ApiError(res.status, data?.error ?? 'unknown', data?.message ?? 'Что-то пошло не так. Попробуйте ещё раз.', data?.fields);
    }
    return data;
  }

  return {
    async studio(slug: string): Promise<Studio> {
      const raw = await post('/rest/v1/rpc/public_studio', { p_slug: slug });
      if (!raw) throw new ApiError(404, 'studio_not_found', 'Студия не найдена');
      return studioSchema.parse(raw);
    },
    async slots(slug: string, serviceId: string, day: string): Promise<Slot[]> {
      return slotsSchema.parse(await post('/functions/v1/slots', { slug, serviceId, day })).slots;
    },
    async book(input: BookInput): Promise<Booking> {
      return bookingEnvelope.parse(await post('/functions/v1/book', input)).booking;
    },
    async myBooking(token: string): Promise<Booking> {
      return bookingEnvelope.parse(await post('/functions/v1/my-booking', { token })).booking;
    },
    async cancel(token: string): Promise<Booking> {
      return bookingEnvelope.parse(await post('/functions/v1/cancel-booking', { token })).booking;
    },
  };
}
export type Api = ReturnType<typeof createApi>;
