import { parseArgs } from 'node:util';

export const ok = (s: string) => console.log(`  ✔ ${s}`);
export const bad = (s: string) => console.log(`  ✖ ${s}`);
export const info = (s: string) => console.log(`  • ${s}`);

export function args(options: Record<string, { type: 'boolean' | 'string' }> = {}) {
  return parseArgs({ allowPositionals: true, options });
}

export function fatal(e: unknown): never {
  console.error(`\nОшибка: ${(e as Error).message ?? e}`);
  process.exit(1);
}
