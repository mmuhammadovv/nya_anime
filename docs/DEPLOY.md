# Как запустить Nya Anime на Cloudflare

Всё работает на одном Worker: он отдаёт сайт и API, хранит данные в D1,
строит топы через Workers AI и сам по расписанию проверяет новые серии.
Команды запускаются из папки проекта на своём компьютере (нужен Node.js 20+).

## 1. Один раз: подготовка

```bash
npm install
```

```bash
npx wrangler login
```

```bash
npx wrangler d1 create nya
```

Команда выведет `database_id`. Вставь его в `wrangler.jsonc` вместо `00000000-…`.

```bash
npm run db:migrate
```

## 2. Telegram-бот

1. В Telegram открой @BotFather, отправь `/newbot`, придумай имя и логин бота. BotFather пришлёт токен.
2. Сохрани токен в Cloudflare (вставишь его, когда команда спросит):

```bash
npx wrangler secret put TELEGRAM_BOT_TOKEN
```

3. Придумай любой длинный пароль из латиницы и цифр (например, 40 символов) и сохрани его как секрет вебхука:

```bash
npx wrangler secret put TELEGRAM_WEBHOOK_SECRET
```

4. Бесплатный ключ Gemini из Google AI Studio. С ним топы и арки гайдов строит Gemini, а не Workers AI.
   Если Gemini не ответит, сайт сам переключится на Workers AI.

```bash
npx wrangler secret put GEMINI_API_KEY
```

5. Необязательно, позже: ключ Claude API. С ним топы и арки гайдов строит Claude вместо Workers AI.

```bash
npx wrangler secret put ANTHROPIC_API_KEY
```

5a. Аватарка бота: в @BotFather отправь `/setuserpic`, выбери бота и пришли картинку
   `public/bot-avatar.png` из папки проекта.

## 3. Выкладка

```bash
npm run deploy
```

В конце wrangler покажет адрес вида `https://nya-anime.<твой-поддомен>.workers.dev`.
Впиши его в `wrangler.jsonc` в `vars.SITE_URL` и выложи ещё раз: этот адрес бот ставит в ссылки.

## 4. Первый вход

1. Открой сайт и зарегистрируйся. **Первый зарегистрированный становится админом**,
   и в его аккаунт сразу загружается архив: просмотренное из Топ-100, «Хантер х Хантер» на 23-й серии
   и два архивных топа.
2. Зайди в «Настройки» → «Админ» → **«Подключить бота к сайту»**. Это привяжет вебхук и меню команд.
3. Там же, в блоке Telegram, нажми «Привязать Telegram» и открой бота по ссылке.

## Разработка у себя

```bash
npm run db:migrate:local
```

```bash
npm run dev:api
```

```bash
npm run dev
```

Сайт откроется на http://localhost:5173, API работает на 8787.
Если wrangler не может достучаться до Yummy Anime (бывает за прокси), запусти `scripts/dev-proxy.mjs`
и пропиши в `.dev.vars` строку `YANI_BASE=http://localhost:8788/yani`.

Проверить расписание локально: запусти `npx wrangler dev --test-scheduled`, затем открой
`http://localhost:8787/cdn-cgi/handler/scheduled?cron=*/30+*+*+*+*` (новые серии)
или `…?cron=0+4+*+*+1` (отчёт).

## Что где

| Что | Где |
| --- | --- |
| API и расписание | `worker/` (`routes.ts`, `index.ts`, `lib/`) |
| Схема базы | `migrations/0001_init.sql` |
| Архив владельца | `worker/data/` (Топ-100, топы, гайды) |
| Сайт | `src/` (`pages/`, `components/`, `styles.css`) |
| Общие типы | `shared/types.ts` |

## Обновление

После `git pull` всегда выполняй обе команды: первая добавляет новые таблицы и поля, если они появились.

```bash
npm run db:migrate
```

```bash
npm run deploy
```
