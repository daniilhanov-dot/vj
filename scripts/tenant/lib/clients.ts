import { createClient } from '@supabase/supabase-js';
import { anonKey, serviceKey, supabaseUrl } from './env.ts';

const opts = { auth: { persistSession: false, autoRefreshToken: false } };

export const BUCKET = 'tenant-media';

export function serviceClient() {
  return createClient(supabaseUrl(), serviceKey(), opts);
}

export function anonClient() {
  return createClient(supabaseUrl(), anonKey(), opts);
}

export function publicMediaUrl(path: string): string {
  return `${supabaseUrl()}/storage/v1/object/public/${BUCKET}/${path}`;
}
