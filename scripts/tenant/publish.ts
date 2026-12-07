import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { args, bad, fatal, info, ok } from './lib/cli.ts';
import { BUCKET, publicMediaUrl, serviceClient } from './lib/clients.ts';
import { loadTenant, type ImageFile } from './lib/load.ts';
import { toDaysOffRows, toHoursRows, toResourceRows, toServiceRows, toTenantRow } from './lib/mapping.ts';
import { ensureOwner } from './lib/owner.ts';
import { liveProblems } from './lib/readiness.ts';

// Использование: pnpm tenant:publish <slug> [--live] [--dry-run]
// Повторный запуск безопасен: записи клиентов, платежи и фото владельца не удаляются.
const { positionals, values } = args({ live: { type: 'boolean' }, 'dry-run': { type: 'boolean' } });

function must<T>(res: { data: T; error: { message: string } | null }, what: string): T {
  if (res.error) throw new Error(`${what}: ${res.error.message}`);
  return res.data;
}

// Фото из конфига лежат в <tenant_id>/config/<вид>-<хеш>.<расширение>: новое содержимое = новый URL, кэш не мешает.
async function uploadConfigImage(db: SupabaseClient, tenantId: string, kind: 'hero' | 'logo', img: ImageFile) {
  const hash = createHash('sha256').update(img.bytes).digest('hex').slice(0, 10);
  const path = `${tenantId}/config/${kind}-${hash}.${img.ext}`;
  const up = await db.storage.from(BUCKET).upload(path, img.bytes, {
    contentType: img.contentType,
    upsert: true,
    cacheControl: '31536000',
  });
  if (up.error) throw new Error(`загрузка ${kind}: ${up.error.message}`);
  return path;
}

async function cleanOldConfigImages(db: SupabaseClient, tenantId: string, keep: Set<string>) {
  const list = await db.storage.from(BUCKET).list(`${tenantId}/config`, { limit: 100 });
  if (list.error) throw new Error(`чтение фото студии: ${list.error.message}`);
  const stale = (list.data ?? []).map((f) => `${tenantId}/config/${f.name}`).filter((p) => !keep.has(p));
  if (stale.length) {
    const rm = await db.storage.from(BUCKET).remove(stale);
    if (rm.error) throw new Error(`удаление старых фото: ${rm.error.message}`);
  }
  return stale.length;
}

try {
  const slug = positionals[0];
  if (!slug) {
    console.error('Укажите студию: pnpm tenant:publish <slug> [--live] [--dry-run]');
    process.exit(1);
  }

  console.log(`\nПубликация: ${slug}`);
  const loaded = loadTenant(slug);
  if (!loaded.ok) {
    loaded.errors.forEach(bad);
    console.log('\nСначала исправьте ошибки (pnpm tenant:validate ' + slug + ').');
    process.exit(1);
  }
  const c = loaded.config;
  ok('конфиг и фото прошли проверку');

  if (values.live) {
    const problems = liveProblems(c);
    if (problems.length) {
      problems.forEach(bad);
      console.log('\nLive не включён: сначала заполните реальные бизнес-настройки. В базу ничего не записано.');
      process.exit(1);
    }
    ok('бизнес-настройки готовы к live');
  }

  if (values['dry-run']) {
    info(`dry-run: было бы записано ${c.resources.length} пост., ${c.services.length} услуг, 7 строк часов, ${c.daysOff.length} выходных, владелец ${c.owner.email}`);
    info(values.live ? 'статус стал бы live' : 'статус: preview для новой студии, у существующей не меняется');
    process.exit(0);
  }

  const db = serviceClient();

  // 1. Студия
  const existing = must(
    await db.from('tenants').select('id, status, hero_path, logo_path').eq('slug', c.slug).maybeSingle(),
    'чтение студии',
  );
  let tenantId: string;
  if (!existing) {
    const row = must(await db.from('tenants').insert({ slug: c.slug, ...toTenantRow(c) }).select('id').single(), 'создание студии');
    tenantId = row.id;
    ok('студия создана (preview)');
  } else {
    tenantId = existing.id;
    must(await db.from('tenants').update(toTenantRow(c)).eq('id', tenantId), 'обновление студии');
    ok(`студия обновлена (статус сейчас: ${existing.status})`);
  }

  // 2. Фото. Если владелец выбрал своё фото (папка owner/), конфиг его не перетирает.
  const keep = new Set<string>();
  const heroPath = await uploadConfigImage(db, tenantId, 'hero', loaded.hero);
  keep.add(heroPath);
  let logoPath: string | null = null;
  if (loaded.logo) {
    logoPath = await uploadConfigImage(db, tenantId, 'logo', loaded.logo);
    keep.add(logoPath);
  }
  const ownerPrefix = `${tenantId}/owner/`;
  const patch: Record<string, string | null> = {};
  if (!existing?.hero_path?.startsWith(ownerPrefix)) patch.hero_path = heroPath;
  if (!existing?.logo_path?.startsWith(ownerPrefix)) patch.logo_path = logoPath;
  if (Object.keys(patch).length) must(await db.from('tenants').update(patch).eq('id', tenantId), 'путь к фото');
  const removed = await cleanOldConfigImages(db, tenantId, keep);
  ok(`фото загружены${removed ? `, старых версий удалено: ${removed}` : ''}`);
  if (existing?.hero_path?.startsWith(ownerPrefix)) info('обложка владельца сохранена, фото из конфига её не заменило');

  // 3. Посты и услуги: по имени. Лишние не удаляем (на них ссылаются записи), а отключаем.
  const syncByName = async (
    table: 'resources' | 'services',
    rows: { name: string; sort: number }[],
    label: string,
  ) => {
    const have = must(await db.from(table).select('id, name, active').eq('tenant_id', tenantId), `чтение ${label}`);
    const byName = new Map<string, { id: string; active: boolean }>();
    for (const r of have) if (!byName.has(r.name.trim().toLowerCase())) byName.set(r.name.trim().toLowerCase(), r);
    let added = 0;
    let updated = 0;
    const wanted = new Set<string>();
    for (const row of rows) {
      const key = row.name.trim().toLowerCase();
      wanted.add(key);
      const hit = byName.get(key);
      if (hit) {
        must(await db.from(table).update({ ...row, active: true }).eq('id', hit.id), `обновление ${label}`);
        updated++;
      } else {
        must(await db.from(table).insert({ tenant_id: tenantId, ...row, active: true }), `добавление ${label}`);
        added++;
      }
    }
    let disabled = 0;
    for (const [key, r] of byName) {
      if (!wanted.has(key) && r.active) {
        must(await db.from(table).update({ active: false }).eq('id', r.id), `отключение ${label}`);
        disabled++;
      }
    }
    ok(`${label}: добавлено ${added}, обновлено ${updated}, отключено ${disabled}`);
  };
  await syncByName('resources', toResourceRows(c), 'посты');
  await syncByName('services', toServiceRows(c), 'услуги');

  // 4. Часы и выходные
  must(await db.from('working_hours').upsert(toHoursRows(c, tenantId), { onConflict: 'tenant_id,weekday' }), 'часы работы');
  if (c.daysOff.length) {
    must(await db.from('days_off').upsert(toDaysOffRows(c, tenantId), { onConflict: 'tenant_id,day' }), 'выходные дни');
  }
  ok(`часы работы записаны, выходных дней в конфиге: ${c.daysOff.length}`);

  // 5. Владелец: аккаунт создаёт только конвейер, tenant подтверждается членством
  const owner = await ensureOwner(db, c.owner.email);
  must(await db.from('tenant_members').upsert({ tenant_id: tenantId, user_id: owner.userId, role: 'owner' }, { onConflict: 'tenant_id,user_id' }), 'привязка владельца');
  ok(`владелец ${c.owner.email} привязан к студии`);
  if (owner.created) {
    console.log('\n  ┌─ Данные для входа владельца (показаны один раз, нигде не сохраняются)');
    console.log(`  │ email:  ${c.owner.email}`);
    console.log(`  │ пароль: ${owner.password}`);
    console.log('  └─ Сохраните пароль сейчас. Забыли: сбросьте в Supabase → Authentication → Users.');
  }

  // 6. Статус
  if (values.live) {
    must(await db.from('tenants').update({ status: 'live' }).eq('id', tenantId), 'перевод в live');
    ok('статус: live');
  } else if (!existing) {
    info('статус: preview (образец). Для боевой студии: pnpm tenant:publish ' + slug + ' --live');
  }

  console.log(`\nГотово. Адрес в приложении: /s/${c.slug}/   кабинет: /s/${c.slug}/owner/`);
  console.log(`Обложка: ${publicMediaUrl(heroPath)}`);
  console.log(`Проверка: pnpm tenant:verify ${c.slug}`);
} catch (e) {
  fatal(e);
}
