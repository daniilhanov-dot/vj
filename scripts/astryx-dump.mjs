// Собирает справку Astryx в один файл astryx-docs.txt. Запуск из папки проекта: node scripts/astryx-dump.mjs
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const MAX = 12000; // символов на команду
const q = (s) => (/\s/.test(s) ? `"${s.replace(/"/g, '')}"` : s);

const IDEA =
  'mobile-first dark booking app for a car detailing studio: landing page with hero photo and wide Book button, services list with prices, work gallery, date and time slot picker, booking form, confirmation, my booking page with cancel, bottom navigation';

const commands = [
  ['build', IDEA],
  ['docs'],
  ['docs', 'tokens'],
  ['docs', 'layout'],
  ['docs', 'theme'],
  ['search', 'bottom navigation'],
  ['search', 'bottom sheet drawer'],
  ['search', 'date picker calendar'],
  ['search', 'selectable chip time slot'],
  ['search', 'image hero cover'],
  ['search', 'skeleton loading'],
  ['search', 'empty state'],
  ['search', 'toast alert'],
  ...['Button', 'TextField', 'Card', 'Text', 'Heading', 'Tabs', 'Dialog', 'Drawer', 'Badge', 'Item', 'List'].map((n) => ['component', n]),
];

let out = '';
for (const args of commands) {
  const line = `pnpm exec astryx ${args.map(q).join(' ')}`;
  console.log('→', line.slice(0, 90));
  const r = spawnSync(line, { shell: true, encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 });
  let text = `${r.stdout ?? ''}${r.stderr ?? ''}`.trim();
  if (text.length > MAX) text = text.slice(0, MAX) + `\n...[обрезано, всего ${text.length} символов]`;
  out += `\n\n######## ${line}\n${text || '(пустой вывод)'}\n`;
}
writeFileSync('astryx-docs.txt', out, 'utf8');
console.log(`\nГотово: astryx-docs.txt (${Math.round(out.length / 1024)} КБ). Приложите его к сообщению.`);
