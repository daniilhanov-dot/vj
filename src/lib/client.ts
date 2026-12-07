import { createApi } from './api';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

if (!url || !anonKey) {
  throw new Error('Не заданы VITE_SUPABASE_URL и VITE_SUPABASE_ANON_KEY. Заполните .env (см. .env.example) и перезапустите сервер.');
}

/** Единственный клиент к серверу. Здесь только публичный ключ; service_role и ключ модели в браузер не попадают. */
export const api = createApi({ url, anonKey });
