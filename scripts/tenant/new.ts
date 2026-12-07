import fs from 'node:fs';
import path from 'node:path';
import { args, fatal } from './lib/cli.ts';
import { ROOT, TENANTS_DIR } from './lib/load.ts';

// Использование: pnpm tenant:new <slug> [--name "Название"]
const { positionals, values } = args({ name: { type: 'string' } });
const slug = positionals[0];

try {
  if (!slug || !/^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$/.test(slug)) {
    throw new Error('Укажите slug: латиница, цифры и дефис, 1–40 символов. Пример: pnpm tenant:new my-studio --name "Моя студия"');
  }
  const dir = path.join(TENANTS_DIR, slug);
  if (fs.existsSync(dir)) throw new Error(`Папка ${path.relative(ROOT, dir)} уже существует, я ничего не перезаписываю`);

  fs.mkdirSync(path.join(dir, 'photos'), { recursive: true });
  const weekday = { open: '09:00', close: '18:00' };
  const config = {
    slug,
    name: values.name ?? slug,
    description: 'Опишите студию в одном-двух предложениях.',
    timezone: 'Europe/Moscow',
    phone: '',
    address: '',
    accent: '#4690FF',
    booking: { slotMinutes: 30, minNoticeMinutes: 60, cancelBeforeHours: 24 },
    resources: [{ name: 'Пост 1' }, { name: 'Пост 2' }],
    services: [
      { name: 'Услуга 1', price: 1000, durationMinutes: 60, bufferMinutes: 0 },
      { name: 'Услуга 2', price: 3000, durationMinutes: 180, bufferMinutes: 30 },
    ],
    hours: { mon: weekday, tue: weekday, wed: weekday, thu: weekday, fri: weekday, sat: weekday, sun: null },
    daysOff: [],
    owner: { email: 'owner@example.com' },
    images: { hero: 'photos/hero.jpg', logo: 'photos/logo.png' },
  };
  fs.writeFileSync(path.join(dir, 'business.json'), JSON.stringify(config, null, 2) + '\n', 'utf8');

  console.log(`Создано: tenants/${slug}/business.json`);
  console.log('Дальше:');
  console.log(`  1. Положите фото: tenants/${slug}/photos/hero.jpg (обложка) и logo.png (логотип, необязательно).`);
  console.log('  2. Заполните business.json: название, услуги, часы, email владельца.');
  console.log(`  3. pnpm tenant:validate ${slug}`);
  console.log(`  4. pnpm tenant:publish ${slug}        (образец, preview)`);
  console.log(`  5. pnpm tenant:verify ${slug}`);
  console.log(`  6. pnpm tenant:publish ${slug} --live  (когда реальные данные внесены)`);
} catch (e) {
  fatal(e);
}
