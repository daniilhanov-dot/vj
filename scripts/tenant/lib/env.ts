import 'dotenv/config';

function pick(...names: string[]): string | undefined {
  for (const n of names) {
    const v = process.env[n]?.trim();
    if (v) return v;
  }
  return undefined;
}

export function supabaseUrl(): string {
  const v = pick('SUPABASE_URL', 'VITE_SUPABASE_URL');
  if (!v) throw new Error('Не задан SUPABASE_URL (или VITE_SUPABASE_URL) в .env: Project Settings → API → Project URL');
  if (!/^https?:\/\//.test(v)) throw new Error('SUPABASE_URL должен начинаться с https://');
  return v.replace(/\/+$/, '');
}

export function anonKey(): string {
  const v = pick('SUPABASE_ANON_KEY', 'VITE_SUPABASE_ANON_KEY');
  if (!v) throw new Error('Не задан SUPABASE_ANON_KEY (или VITE_SUPABASE_ANON_KEY) в .env');
  return v;
}

export function serviceKey(): string {
  const v = pick('SUPABASE_SERVICE_ROLE_KEY');
  if (!v) throw new Error('Не задан SUPABASE_SERVICE_ROLE_KEY в .env (Project Settings → API → service_role)');
  if (v.startsWith('sb_publishable_')) {
    throw new Error('В SUPABASE_SERVICE_ROLE_KEY лежит публичный ключ. Нужен секретный service_role / sb_secret_...');
  }
  if (v.split('.').length === 3) {
    try {
      const role = JSON.parse(Buffer.from(v.split('.')[1], 'base64url').toString()).role;
      if (role && role !== 'service_role') {
        throw new Error(`В SUPABASE_SERVICE_ROLE_KEY лежит ключ с ролью «${role}», нужен service_role`);
      }
    } catch (e) {
      if ((e as Error).message.startsWith('В SUPABASE')) throw e;
    }
  }
  return v;
}
