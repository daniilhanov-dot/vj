# Этап 2: конвейер студий

Одна команда превращает папку `tenants/<slug>/` (business.json + фото) в работающую студию в облаке Supabase.
Общий код и база один, у каждой студии свой slug, свои данные, свой владелец.

## Что добавлено

| Файл | Назначение |
|---|---|
| `supabase/migrations/20261207000004_storage.sql` | публичный бакет `tenant-media`, права владельца только на `<tenant_id>/owner/` |
| `scripts/tenant/*.ts` | команды `tenant:new`, `validate`, `publish`, `verify` |
| `scripts/tenant/lib/*.ts` | схема Zod, загрузка, маппинг в таблицы, готовность к live, даты в часовом поясе студии |
| `tenants/graphite`, `tenants/garage-nord` | две демо-студии (повторяют `seed.sql`), фото-заглушки |
| `tests/pipeline/pipeline.test.ts` | тесты схемы, маппинга, дат (без сети и без базы) |

## Установка (один раз)

```bat
pnpm add -D @supabase/supabase-js zod tsx dotenv
pnpm exec supabase db push --linked
```

Вторая команда применит миграцию №4 (хранилище). Если она упадёт, пришлите текст ошибки целиком.

## Файл .env

Скопируйте `.env.example` в `.env` и заполните (Project Settings → API):

```
SUPABASE_URL=https://xxxx.supabase.co
SUPABASE_ANON_KEY=...            публичный ключ (anon / publishable)
SUPABASE_SERVICE_ROLE_KEY=...    секретный ключ, только здесь
```

`.env` в `.gitignore`. Ключ `service_role` никому не отправляйте.

## Команды

```bat
pnpm test:pipeline                      тесты без сети
pnpm tenant:validate --all              проверить все конфиги и фото
pnpm tenant:publish graphite --dry-run  показать, что будет записано, без обращения к базе
pnpm tenant:publish graphite            опубликовать как образец (preview)
pnpm tenant:publish garage-nord
pnpm tenant:verify graphite             проверить результат в облаке
pnpm tenant:verify garage-nord
```

При первой публикации студии скрипт создаёт владельца и **один раз** печатает его пароль. Сохраните его сразу.

## Новая студия (переодевание)

```bat
pnpm tenant:new my-studio --name "Моя студия"
```

1. Положите `tenants/my-studio/photos/hero.jpg` (обложка) и при желании `logo.png`.
2. Заполните `business.json`.
3. `pnpm tenant:validate my-studio`
4. `pnpm tenant:publish my-studio` (образец), затем `pnpm tenant:verify my-studio`.
5. Реальные данные внесены: `pnpm tenant:publish my-studio --live`.

`--live` не сработает, пока в конфиге заглушки (телефон, адрес, email владельца example) и ничего не запишет в базу.

## Поля business.json

| Поле | Правило |
|---|---|
| `slug` | латиница, цифры, дефис; совпадает с именем папки |
| `timezone` | IANA, например `Europe/Moscow` |
| `accent` | цвет `#RRGGBB`, один акцент студии |
| `booking` | `slotMinutes` (шаг начала приёма), `minNoticeMinutes`, `cancelBeforeHours` |
| `resources` | посты, боксы, подъёмники: минимум один, имена уникальны |
| `services` | `price` в рублях (до 2 знаков), `durationMinutes` 5..20160 (до 14 суток), `bufferMinutes` |
| `hours` | `mon`..`sun`: `{open, close}` или `null` для выходного. Часы задают **моменты начала** приёма |
| `daysOff` | `[{date: "ГГГГ-ММ-ДД", note}]` |
| `owner.email` | владелец, аккаунт создаёт только конвейер |
| `images` | `hero` обязательна, `logo` нет; jpg, png или webp до 5 МБ |

## Что гарантирует повторная публикация

- Записи клиентов, платежи и блокировки не удаляются и не меняются.
- Услуга или пост, которых больше нет в конфиге, **отключаются** (`active = false`), а не удаляются: на них ссылаются старые записи. Цена и длительность у существующих записей остаются историческими.
- Фото из конфига лежат в `<tenant_id>/config/` с хешем в имени, старые версии удаляются. Фото владельца в `<tenant_id>/owner/` не трогаются, а выбранная владельцем обложка не заменяется.
- Статус `live` не понижается до `preview` повторным запуском.
- Запись в базу идёт серией запросов, а не одной транзакцией. При обрыве просто запустите команду ещё раз: она идемпотентна.

## Что не проверено (честно)

Я не мог запустить код: в моей среде нет сети и нет `zod`, `@supabase/supabase-js`, Supabase.

- Выполнено у меня: синтаксис всех файлов; логика маппинга, дат и готовности к live на реальных конфигах обеих студий.
- **Не выполнено, нужен ваш запуск:** `pnpm test:pipeline` (в нём проверки схемы Zod), миграция №4, `tenant:publish` и `tenant:verify` в облаке, загрузка фото, создание владельца.
- Если вывод любой команды окажется с ошибкой, пришлите его целиком.
