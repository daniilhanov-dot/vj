import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { businessSchema, formatIssues, type BusinessConfig } from './schema.ts';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
export const TENANTS_DIR = path.join(ROOT, 'tenants');
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

export type ImageFile = { abs: string; rel: string; ext: string; contentType: string; bytes: Buffer };
export type Loaded =
  | { ok: true; slug: string; dir: string; config: BusinessConfig; hero: ImageFile; logo?: ImageFile }
  | { ok: false; slug: string; errors: string[] };

const TYPES: Record<string, { contentType: string; ext: string; magic: (b: Buffer) => boolean }> = {
  jpg: { contentType: 'image/jpeg', ext: 'jpg', magic: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  jpeg: { contentType: 'image/jpeg', ext: 'jpg', magic: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  png: { contentType: 'image/png', ext: 'png', magic: (b) => b.subarray(0, 4).toString('hex') === '89504e47' },
  webp: {
    contentType: 'image/webp',
    ext: 'webp',
    magic: (b) => b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP',
  },
};

export function listTenantSlugs(): string[] {
  if (!fs.existsSync(TENANTS_DIR)) return [];
  return fs
    .readdirSync(TENANTS_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(TENANTS_DIR, d.name, 'business.json')))
    .map((d) => d.name)
    .sort();
}

// Валидация объекта без диска: используется в тестах и в loadTenant.
export function parseBusiness(raw: unknown): { ok: true; config: BusinessConfig } | { ok: false; errors: string[] } {
  const res = businessSchema.safeParse(raw);
  return res.success ? { ok: true, config: res.data } : { ok: false, errors: formatIssues(res.error) };
}

function readImage(dir: string, rel: string, label: string, errors: string[]): ImageFile | undefined {
  const abs = path.resolve(dir, rel);
  if (!abs.startsWith(dir + path.sep)) {
    errors.push(`${label}: файл вне папки студии`);
    return undefined;
  }
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
    errors.push(`${label}: файл не найден (${rel})`);
    return undefined;
  }
  const bytes = fs.readFileSync(abs);
  const key = path.extname(abs).slice(1).toLowerCase();
  const type = TYPES[key];
  if (!type) {
    errors.push(`${label}: формат .${key} не поддерживается, нужен jpg, png или webp`);
    return undefined;
  }
  if (bytes.length === 0 || bytes.length > MAX_IMAGE_BYTES) {
    errors.push(`${label}: размер ${(bytes.length / 1048576).toFixed(1)} МБ, допустимо до 5 МБ`);
    return undefined;
  }
  if (!type.magic(bytes)) {
    errors.push(`${label}: содержимое не похоже на ${type.contentType} (файл переименован или повреждён)`);
    return undefined;
  }
  return { abs, rel, ext: type.ext, contentType: type.contentType, bytes };
}

export function loadTenant(slug: string): Loaded {
  const dir = path.join(TENANTS_DIR, slug);
  const file = path.join(dir, 'business.json');
  if (!fs.existsSync(file)) return { ok: false, slug, errors: [`не найден ${path.relative(ROOT, file)}`] };

  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    return { ok: false, slug, errors: [`business.json: невалидный JSON (${(e as Error).message})`] };
  }

  const parsed = parseBusiness(raw);
  if (!parsed.ok) return { ok: false, slug, errors: parsed.errors };

  const errors: string[] = [];
  const config = parsed.config;
  if (config.slug !== slug) errors.push(`slug: «${config.slug}» не совпадает с именем папки «${slug}»`);

  const hero = readImage(dir, config.images.hero, 'images.hero', errors);
  const logo = config.images.logo ? readImage(dir, config.images.logo, 'images.logo', errors) : undefined;
  if (errors.length || !hero) return { ok: false, slug, errors };
  return { ok: true, slug, dir, config, hero, logo };
}
