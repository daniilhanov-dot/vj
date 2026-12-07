import { z } from 'zod';
import { DAY_KEYS } from './constants.ts';

export { DAY_KEYS };
export type { DayKey } from './constants.ts';

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const SLUG = /^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$/;
const HEX = /^#[0-9A-Fa-f]{6}$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const IMAGE_EXT = /\.(jpe?g|png|webp)$/i;

export function isValidTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function isRealDate(s: string): boolean {
  if (!ISO_DATE.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

const hhmm = z.string().regex(HHMM, 'формат ЧЧ:ММ, например 09:00');

// Часы задают МОМЕНТЫ НАЧАЛА приёма: последний слот начинается до close, а не заканчивается к нему.
const dayHours = z
  .object({ open: hhmm, close: hhmm })
  .strict()
  .refine((h) => h.open < h.close, { message: 'open должен быть раньше close' });

const hoursSchema = z
  .object({
    mon: dayHours.nullable(),
    tue: dayHours.nullable(),
    wed: dayHours.nullable(),
    thu: dayHours.nullable(),
    fri: dayHours.nullable(),
    sat: dayHours.nullable(),
    sun: dayHours.nullable(),
  })
  .strict();

const imagePath = z
  .string()
  .min(1)
  .max(200)
  .refine(
    (p) => !p.startsWith('/') && !p.includes('..') && !p.includes('\\') && IMAGE_EXT.test(p),
    'путь относительный, внутри папки студии, формат jpg, png или webp',
  );

export const businessSchema = z
  .object({
    slug: z.string().regex(SLUG, 'латиница, цифры и дефис, 1–40 символов, без дефиса по краям'),
    name: z.string().min(1).max(80),
    description: z.string().max(500).default(''),
    timezone: z.string().refine(isValidTimezone, 'неизвестный часовой пояс, пример: Europe/Moscow'),
    phone: z.string().max(30).default(''),
    address: z.string().max(200).default(''),
    accent: z.string().regex(HEX, 'формат #RRGGBB, например #4690FF'),
    booking: z
      .object({
        slotMinutes: z.number().int().min(5).max(240).default(30),
        minNoticeMinutes: z.number().int().min(0).max(43200).default(60),
        cancelBeforeHours: z.number().int().min(0).max(720).default(24),
      })
      .strict()
      .default({ slotMinutes: 30, minNoticeMinutes: 60, cancelBeforeHours: 24 }),
    resources: z
      .array(z.object({ name: z.string().min(1).max(60) }).strict())
      .min(1, 'нужен хотя бы один пост или бокс')
      .max(20),
    services: z
      .array(
        z
          .object({
            name: z.string().min(1).max(80),
            price: z
              .number()
              .min(0)
              .max(10_000_000)
              .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, 'не больше двух знаков после запятой'),
            durationMinutes: z.number().int().min(5).max(20160),
            bufferMinutes: z.number().int().min(0).max(1440).default(0),
          })
          .strict(),
      )
      .min(1, 'нужна хотя бы одна услуга')
      .max(60),
    hours: hoursSchema,
    daysOff: z
      .array(
        z
          .object({
            date: z.string().refine(isRealDate, 'формат ГГГГ-ММ-ДД, существующая дата'),
            note: z.string().max(200).optional(),
          })
          .strict(),
      )
      .default([]),
    owner: z.object({ email: z.string().email('некорректный email') }).strict(),
    images: z.object({ hero: imagePath, logo: imagePath.optional() }).strict(),
  })
  .strict()
  .superRefine((c, ctx) => {
    const dup = (items: string[], path: (string | number)[], label: string) => {
      const seen = new Set<string>();
      items.forEach((v, i) => {
        const k = v.trim().toLowerCase();
        if (seen.has(k)) ctx.addIssue({ code: 'custom', path: [...path, i], message: `${label} «${v}» повторяется` });
        seen.add(k);
      });
    };
    dup(c.resources.map((r) => r.name), ['resources'], 'пост');
    dup(c.services.map((s) => s.name), ['services'], 'услуга');
    dup(c.daysOff.map((d) => d.date), ['daysOff'], 'дата');
    if (DAY_KEYS.every((k) => c.hours[k] === null)) {
      ctx.addIssue({ code: 'custom', path: ['hours'], message: 'все дни выходные: студию нельзя записать' });
    }
  });

export type BusinessConfig = z.infer<typeof businessSchema>;

export function formatIssues(error: { issues: { path: PropertyKey[]; message: string }[] }): string[] {
  return error.issues.map((i) => {
    const where = i.path.length ? i.path.map(String).join('.') : '(корень)';
    return `${where}: ${i.message}`;
  });
}
