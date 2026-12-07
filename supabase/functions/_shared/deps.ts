// Только для Deno (Edge Functions). Ключи подставляет сама платформа Supabase.
import { createClient } from '@supabase/supabase-js';
import type { Deps } from './handlers.ts';

let cached: Deps | undefined;

export function makeDeps(): Deps {
  if (cached) return cached;
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  cached = {
    rpc: (fn, args) => admin.rpc(fn, args) as unknown as ReturnType<Deps['rpc']>,
    hit: async (key, limit, windowSeconds) => {
      const { data, error } = await admin.rpc('rate_limit_hit', {
        p_key: key, p_limit: limit, p_window_seconds: windowSeconds,
      });
      if (error) throw new Error(error.message);
      return data === true;
    },
  };
  return cached;
}
