# SKUFDRAFT — собери катку с друзьями

Сайт, чтобы заранее записаться на игру в CS2, выбрать клуб, капитанов, поделиться на команды драфтом, расставить тактику и вести счёт. Игроки — карточки бронза / серебро / золото / платина, уровень растёт от опыта: **+10 за победу в матче, −7 за поражение** (не ниже нуля). Серебро с 10, золото с 40, платина со 100.

Что поменялось — в [CHANGELOG.md](CHANGELOG.md).

**Хочешь помочь?** Как запустить проект у себя и прислать правку — в [CONTRIBUTING.md](CONTRIBUTING.md). Правки принимаются только через pull request.

## Как устроено

| Часть | Что это | Где |
|---|---|---|
| Сайт | React + TypeScript (Vite), мобильный в первую очередь | `src/` |
| База и все правила игры | Postgres-функции: запись, голосования, ничьи, драфт, замены, счёт, опыт, дедлайны | `supabase/migrations/0001_init.sql` |
| Supabase-часть | фото игроков, realtime, задачи раз в минуту | `supabase/migrations/0002_supabase.sql` |
| Telegram-бот | привязка чата к игре и рассылка | `supabase/functions/telegram-*` |
| Тексты бота, справочники | общие для сайта и бота | `supabase/functions/_shared/` |
| Статистика CS2 | разбор демок прямо в браузере ([cs2parser](https://www.npmjs.com/package/cs2parser), MPL-2.0), в базе только числа | `src/lib/demoStats.ts`, `src/pages/stats/` |
| Радары карт | извлечены из файлов CS2 (проект [cs-hud](https://github.com/drweissbrot/cs-hud), ISC); картинки принадлежат Valve | `public/maps/` |

**Демо-режим.** Без настроек сайт запускается в демо: та же база Postgres работает прямо в браузере (PGlite), остальные 11 игроков — боты. Справа есть вкладка «ДЕМО»: переключиться на любого игрока, заполнить игру ботами, промотать дедлайн, посмотреть, что написал бы Telegram-бот.

```bash
npm install
npm run dev          # демо на http://localhost:5173
npm run test:sql     # прогон всех правил игры на настоящем Postgres
npm run test:stats   # разбор статистики со страницы матча
```

## Запуск по-настоящему (всё бесплатно)

### 1. Supabase — база, вход, фото

1. Зарегистрируйтесь на [supabase.com](https://supabase.com) → **New project** (регион — Frankfurt). Запомните пароль базы.
2. **SQL Editor** → вставьте и выполните `supabase/migrations/0001_init.sql`, затем `0002_supabase.sql`.
3. **Project Settings → API**: скопируйте `Project URL` и ключ `anon public` — это `VITE_SUPABASE_URL` и `VITE_SUPABASE_ANON_KEY`.

> На бесплатном плане проект засыпает после недели без активности — разбудить можно одной кнопкой в панели Supabase.

### 2. Вход через Google

1. [Google Cloud Console](https://console.cloud.google.com) → создайте проект → **APIs & Services → OAuth consent screen**: тип *External*, название «Skufdraft», ваша почта. Области доступа — только стандартные (email, profile).
2. **Credentials → Create credentials → OAuth client ID** → *Web application*.
   В **Authorized redirect URIs** вставьте адрес из Supabase: **Authentication → Providers → Google** (вида `https://xxxx.supabase.co/auth/v1/callback`).
3. Скопируйте Client ID и Client secret в Supabase: **Authentication → Providers → Google → Enable**.
4. **Authentication → URL Configuration**: *Site URL* — адрес сайта (например `https://draft-katka.netlify.app`), в *Redirect URLs* добавьте его же с `/**` на конце.

### 3. Telegram-бот

1. В Telegram откройте **@BotFather** → `/newbot` → имя и ник (например `DraftCatkaBot`). Получите токен.
2. Там же: `/setjoingroups` → Enable (бота можно добавлять в группы).
3. Установите [Supabase CLI](https://supabase.com/docs/guides/cli) и выполните в папке проекта:

```bash
supabase login
supabase link --project-ref <id проекта из URL>
supabase secrets set TELEGRAM_BOT_TOKEN=<токен> \
  TELEGRAM_WEBHOOK_SECRET=<любая длинная строка> \
  NOTIFY_SECRET=<другая длинная строка> \
  SITE_URL=https://draft-katka.netlify.app
supabase functions deploy telegram-webhook --no-verify-jwt
supabase functions deploy telegram-notify --no-verify-jwt
```

4. Скажите Telegram, куда слать сообщения — откройте в браузере:
   `https://api.telegram.org/bot<токен>/setWebhook?url=https://<id>.supabase.co/functions/v1/telegram-webhook&secret_token=<TELEGRAM_WEBHOOK_SECRET>`
5. В **SQL Editor** сохраните адрес проекта и секрет для рассылки (их использует задача раз в минуту):

```sql
select vault.create_secret('https://<id>.supabase.co', 'project_url');
select vault.create_secret('<NOTIFY_SECRET>', 'notify_secret');
```

Как это работает для хоста: в панели игры «Подключить Telegram-чат» → открывается Telegram с выбором группы → бот добавляется и сразу пишет приглашение. Дальше сам сообщает о наборе состава, капитанах, командах, напоминает за час и присылает итоги. Игрок может подключить бота в личку из профиля — тогда получит «твой ход в драфте» и «освободилось место».

### 4. Публикация сайта на Netlify

1. Загрузите проект в GitHub, на [netlify.com](https://netlify.com) → **Add new site → Import from Git**.
2. Build command: `npm run build`, Publish directory: `dist`.
3. **Environment variables**: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_TG_BOT` (ник бота без @).
4. Адрес сайта впишите в Supabase (*Site URL*) и в `SITE_URL` бота.

### Статистика матчей CS2

Смотреть её может любой, кто вошёл, а загружать — только люди с правом. Владельца назначают один раз: войдите на сайт через Google и выполните в **SQL Editor** (со своей почтой):

```sql
update public.profiles set stats_role = 'owner'
where id = (select id from auth.users where email = 'ВАША_ПОЧТА');
```

Дальше всё на сайте: **Статистика → Матчи** — загрузка демок и страница «Кто может загружать», где владелец раздаёт права; на странице игрока — «Это на сайте», чтобы вместо ника показывалось имя с сайта.

## Правила, зашитые в базу

- Запись открыта, пока не набран максимум; дальше — лист ожидания. Отписался до драфта — место занимает первый из очереди.
- Место: конкретное или голосование (можно разрешить несколько вариантов). Ничья по дедлайну — решает хост.
- Набран состав (или хост закрыл запись) → выборы капитанов: каждый отмечает одного-двух. Итоги — когда проголосовали все или по таймеру. Ничья → выше уровень карточки; если и уровни равны — решает хост. Хост может назначить капитанов вручную.
- Драфт в CS2: 1-2-2-2-1 — второй капитан берёт одного, дальше капитаны берут по два, последний игрок достаётся тому, кто начинал. Не успели до дедлайна — автопик по опыту. Капитаны дают командам названия.
- После драфта: голосование за карты (до трёх), тактика для каждой карты и стороны — видит только своя команда, афиша из портретов.
- Выбыл игрок после драфта → хост ставит замену из листа ожидания или перезапускает драфт. Ушёл капитан → снова выборы капитанов.
- Хост ведёт счёт по матчам; ничьей быть не может. Опыт начисляется за каждый матч, исправление счёта задним числом пересчитывает опыт.
- Хост может исключить игрока, закрыть запись, отменить игру.
