// Второй сбор справки Astryx -> astryx-docs-2.txt. Запуск: node scripts/astryx-dump2.mjs
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const MAX = 9000;
const q = (s) => (/\s/.test(s) ? `"${s.replace(/"/g, '')}"` : s);
const components = ['BottomSheet', 'TextInput', 'TextArea', 'SelectableCard', 'Calendar', 'DateInput', 'Skeleton', 'Banner', 'Icon', 'Divider',
  'VStack', 'HStack', 'Grid', 'StackItem', 'Section', 'Carousel', 'Lightbox', 'Overlay', 'Thumbnail', 'TabList', 'Tab', 'SegmentedControl', 'AppShell', 'Spinner', 'Toast'];
const commands = [
  ['docs', 'use-a-theme'],
  ['docs', 'author-a-theme'],
  ['docs', 'layout/scaffold'],
  ['docs', 'layout/responsive'],
  ['template', '--list', '--type', 'page'],
  ['template', 'BottomSheetShowcase'],
  ['template', 'SelectableCardShowcase'],
  ['template', 'BottomSheetMobileKeyboard'],
  ...components.map((n) => ['component', n]),
];
let out = '';
for (const args of commands) {
  const line = `pnpm exec astryx ${args.map(q).join(' ')}`;
  console.log('→', line);
  const r = spawnSync(line, { shell: true, encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 });
  let text = `${r.stdout ?? ''}${r.stderr ?? ''}`.trim();
  if (text.length > MAX) text = text.slice(0, MAX) + `\n...[обрезано, всего ${text.length}]`;
  out += `\n\n######## ${line}\n${text || '(пустой вывод)'}\n`;
}
writeFileSync('astryx-docs-2.txt', out, 'utf8');
console.log(`\nГотово: astryx-docs-2.txt (${Math.round(out.length / 1024)} КБ)`);
