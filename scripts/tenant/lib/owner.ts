import { randomBytes } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';

async function findUserByEmail(db: SupabaseClient, email: string) {
  const wanted = email.trim().toLowerCase();
  for (let page = 1; page <= 50; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error(`поиск владельца: ${error.message}`);
    const hit = data.users.find((u) => u.email?.toLowerCase() === wanted);
    if (hit) return hit;
    if (data.users.length < 1000) return null;
  }
  return null;
}

// Публичной регистрации владельцев нет: аккаунт создаёт только конвейер (service_role).
// Пароль возвращается только для нового аккаунта и больше нигде не сохраняется.
export async function ensureOwner(
  db: SupabaseClient,
  email: string,
): Promise<{ userId: string; created: boolean; password?: string }> {
  const existing = await findUserByEmail(db, email);
  if (existing) return { userId: existing.id, created: false };

  const password = randomBytes(12).toString('base64url');
  const { data, error } = await db.auth.admin.createUser({ email, password, email_confirm: true });
  if (error || !data.user) throw new Error(`создание владельца: ${error?.message ?? 'неизвестная ошибка'}`);
  return { userId: data.user.id, created: true, password };
}
