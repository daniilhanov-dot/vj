import { args, fatal } from './lib/cli.ts';
import { anonClient, publicMediaUrl, serviceClient } from './lib/clients.ts';
import { loadTenant } from './lib/load.ts';
import { nextOpenDay, todayIn } from './lib/dates.ts';
import { toServiceRows } from './lib/mapping.ts';

// Использование: pnpm tenant:verify <slug>
// Проверяет то, что реально лежит в облаке: данные, права anon, фото, выдачу слотов.
const { positionals } = args();
const results: { name: string; pass: boolean; detail?: string }[] = [];
function check(name: string, pass: boolean, detail?: string) {
  results.push({ name, pass, detail });
  console.log(`  ${pass ? '✔' : '✖'} ${name}${detail ? `: ${detail}` : ''}`);
}

try {
  const slug = positionals[0];
  if (!slug) {
    console.error('Укажите студию: pnpm tenant:verify <slug>');
    process.exit(1);
  }
  console.log(`\nПроверка: ${slug}`);

  const loaded = loadTenant(slug);
  if (!loaded.ok) {
    loaded.errors.forEach((e) => console.log(`  ✖ ${e}`));
    process.exit(1);
  }
  const c = loaded.config;
  const db = serviceClient();
  const anon = anonClient();

  // 1. Данные в БД
  const t = await db.from('tenants').select('id, status, name, hero_path, logo_path, timezone, accent').eq('slug', slug).maybeSingle();
  if (t.error || !t.data) {
    check('студия есть в базе', false, t.error?.message ?? 'не найдена, выполните tenant:publish');
    process.exit(1);
  }
  const tenant = t.data;
  check('студия есть в базе', true, `статус ${tenant.status}`);
  check('название, часовой пояс и акцент совпадают с конфигом', tenant.name === c.name && tenant.timezone === c.timezone && tenant.accent.toUpperCase() === c.accent.toUpperCase());

  const [svc, res, hrs, mem] = await Promise.all([
    db.from('services').select('id, name, price_cents, duration_minutes, buffer_minutes').eq('tenant_id', tenant.id).eq('active', true),
    db.from('resources').select('id, name').eq('tenant_id', tenant.id).eq('active', true),
    db.from('working_hours').select('weekday').eq('tenant_id', tenant.id),
    db.from('tenant_members').select('user_id').eq('tenant_id', tenant.id),
  ]);
  const wantedServices = toServiceRows(c);
  const serviceMismatch = wantedServices.filter((w) => {
    const h = svc.data?.find((s) => s.name === w.name);
    return !h || h.price_cents !== w.price_cents || h.duration_minutes !== w.duration_minutes || h.buffer_minutes !== w.buffer_minutes;
  });
  check('активные услуги совпадают с конфигом', serviceMismatch.length === 0 && svc.data?.length === wantedServices.length,
    serviceMismatch.length ? `расходятся: ${serviceMismatch.map((s) => s.name).join(', ')}` : `${svc.data?.length}`);
  check('активные посты совпадают с конфигом', res.data?.length === c.resources.length, `${res.data?.length} из ${c.resources.length}`);
  check('часы работы заданы на все 7 дней', hrs.data?.length === 7);
  check('у студии есть владелец', (mem.data?.length ?? 0) >= 1, `${mem.data?.length ?? 0}`);

  // 2. Публичная витрина глазами anon
  const pub = await anon.rpc('public_studio', { p_slug: slug });
  check('anon получает витрину public_studio', !pub.error && pub.data?.name === c.name, pub.error?.message);

  // 3. Фото открываются без авторизации
  for (const [label, path] of [['обложка', tenant.hero_path], ['логотип', tenant.logo_path]] as const) {
    if (!path) {
      check(`${label} в базе`, label !== 'обложка', label === 'обложка' ? 'путь не задан' : 'не задан, это допустимо');
      continue;
    }
    try {
      const r = await fetch(publicMediaUrl(path), { method: 'HEAD' });
      const type = r.headers.get('content-type') ?? '';
      check(`${label} открывается по публичной ссылке`, r.ok && type.startsWith('image/'), `${r.status} ${type}`);
    } catch (e) {
      check(`${label} открывается по публичной ссылке`, false, (e as Error).message);
    }
  }

  // 4. Выдача слотов на ближайший рабочий день
  const day = nextOpenDay(c, todayIn(c.timezone));
  const first = svc.data?.find((s) => s.name === c.services[0].name);
  if (!day || !first) {
    check('слоты на ближайший рабочий день', false, !day ? 'нет рабочих дней в ближайшие 30 суток' : 'первая услуга не найдена');
  } else {
    const slots = await anon.rpc('available_slots', { p_slug: slug, p_service_id: first.id, p_day: day });
    const rows = (slots.data ?? []) as { starts_at: string; available: boolean }[];
    check(`слоты на ${day}`, !slots.error && rows.length > 0 && rows.some((s) => s.available),
      slots.error ? slots.error.message : `${rows.filter((s) => s.available).length} свободно из ${rows.length}`);
  }

  // 5. anon не видит персональные данные и не вызывает служебные функции
  const leak = await anon.from('bookings').select('id').limit(1);
  check('anon не читает записи', !!leak.error || (leak.data?.length ?? 0) === 0, leak.error ? 'доступ закрыт' : 'вернулось пусто');
  const pay = await anon.from('payments').select('id').limit(1);
  check('anon не читает платежи', !!pay.error || (pay.data?.length ?? 0) === 0, pay.error ? 'доступ закрыт' : 'вернулось пусто');
  const rl = await anon.rpc('rate_limit_hit', { p_key: 'verify', p_limit: 1, p_window_seconds: 60 });
  check('anon не вызывает служебные функции (rate_limit_hit)', !!rl.error, rl.error ? 'доступ закрыт' : 'ВЫЗОВ ПРОШЁЛ');

  const failed = results.filter((r) => !r.pass).length;
  console.log(failed ? `\nИтог: не пройдено ${failed} из ${results.length}` : `\nИтог: все проверки пройдены (${results.length})`);
  process.exit(failed ? 1 : 0);
} catch (e) {
  fatal(e);
}
