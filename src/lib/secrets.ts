/** Секрет доступа к одной записи: 32 случайных байта, base64url (43 символа). Хранится только у клиента. */
export function newToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Ключ идемпотентности одной попытки записи. Повторное нажатие использует тот же ключ. */
export const newIdempotencyKey = (): string => crypto.randomUUID();
