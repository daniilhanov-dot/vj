import { args, bad, fatal, info, ok } from './lib/cli.ts';
import { listTenantSlugs, loadTenant } from './lib/load.ts';
import { liveProblems } from './lib/readiness.ts';

// Использование: pnpm tenant:validate <slug>   или   pnpm tenant:validate --all
const { positionals, values } = args({ all: { type: 'boolean' } });

try {
  const slugs = values.all ? listTenantSlugs() : positionals.slice(0, 1);
  if (slugs.length === 0) {
    console.error('Укажите студию: pnpm tenant:validate <slug>  или  pnpm tenant:validate --all');
    process.exit(1);
  }

  let failed = 0;
  for (const slug of slugs) {
    console.log(`\n${slug}`);
    const res = loadTenant(slug);
    if (!res.ok) {
      failed++;
      res.errors.forEach(bad);
      continue;
    }
    const c = res.config;
    ok(`business.json корректен: ${c.name}, ${c.resources.length} пост., ${c.services.length} услуг, ${c.timezone}`);
    ok(`hero: ${res.hero.rel} (${(res.hero.bytes.length / 1024).toFixed(0)} КБ)${res.logo ? `, logo: ${res.logo.rel}` : ', logo не задан'}`);
    const live = liveProblems(c);
    if (live.length === 0) info('готова к live (tenant:publish --live)');
    else {
      info('в live пока нельзя, до публикации как образец (preview) это не мешает:');
      live.forEach((p) => console.log(`      - ${p}`));
    }
  }
  console.log(failed ? `\nИтог: ошибки в ${failed} из ${slugs.length}` : `\nИтог: всё корректно (${slugs.length})`);
  process.exit(failed ? 1 : 0);
} catch (e) {
  fatal(e);
}
