import { z } from 'zod';

const stored = z.object({
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  id: z.string(),
  startsAt: z.string(),
  serviceName: z.string(),
});
export type StoredBooking = z.infer<typeof stored>;

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const keyOf = (slug: string) => `my-bookings:${slug}`;
const MAX = 20;

/** Записи, которыми клиент владеет на ЭТОМ устройстве. Ключ — токен доступа; хранится по студиям отдельно. */
export function createBookingStore(storage: Store) {
  const read = (slug: string): StoredBooking[] => {
    try {
      const raw = storage.getItem(keyOf(slug));
      if (!raw) return [];
      const parsed = z.array(stored).safeParse(JSON.parse(raw));
      return parsed.success ? parsed.data : [];
    } catch {
      return [];
    }
  };
  const write = (slug: string, list: StoredBooking[]) => {
    try {
      storage.setItem(keyOf(slug), JSON.stringify(list.slice(0, MAX)));
    } catch {
      /* хранилище недоступно (приватный режим) — запись остаётся доступной по ссылке из подтверждения */
    }
  };
  return {
    list: read,
    add(slug: string, b: StoredBooking) {
      write(slug, [b, ...read(slug).filter((x) => x.id !== b.id)]);
    },
    remove(slug: string, id: string) {
      write(slug, read(slug).filter((x) => x.id !== id));
    },
    clear(slug: string) {
      try { storage.removeItem(keyOf(slug)); } catch { /* ignore */ }
    },
  };
}
