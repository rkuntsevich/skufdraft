// Проходит весь сценарий в демо-режиме в браузере и сохраняет скриншоты экранов.
// Запуск: npx vite preview --port 4173 & node scripts/e2e-demo.cjs <папка для скриншотов>
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const BASE = process.env.BASE || 'http://localhost:4173';
const OUT = process.argv[2] || 'shots';
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', timezoneId: 'Europe/Warsaw' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('dialog', (d) => d.accept(d.type() === 'prompt' ? 'Клуб закрыли на ремонт' : undefined));

  let n = 0;
  const shot = async (name, full = false) => {
    await page.waitForTimeout(350);
    const file = path.join(OUT, `${String(++n).padStart(2, '0')}-${name}.png`);
    await page.screenshot({ path: file, fullPage: full });
    console.log('  📸', file);
  };
  const demo = (fn, ...args) => page.evaluate(([fn, args]) => window.__draftDemo[fn](...args), [fn, args]);
  const state = (code) => page.evaluate((c) => window.__draftDemo.rpc('get_game', { p_code: c }), code);
  const waitFor = async (code, pred, label, ms = 60000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      const s = await state(code);
      if (pred(s)) return s;
      await page.waitForTimeout(500);
    }
    throw new Error('timeout: ' + label);
  };
  const asUser = async (name) => {
    await page.evaluate((nm) => { const d = window.__draftDemo; d.switchUser(d.users.find((u) => u.name === nm).id); }, name);
    await page.waitForTimeout(400);
  };

  // Чистый старт, боты пока выключены
  await page.goto(BASE + '/');
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem('draft-demo-bots', '0'); });
  await page.goto(BASE + '/');
  await page.waitForSelector('text=Захостить игру');
  await shot('home');

  await page.click('text=Захостить игру');
  await page.waitForSelector('text=ВОЙДИ');
  await shot('login');
  await page.click('.grid3 button:has-text("Рома")');

  await page.waitForSelector('text=ВО ЧТО');
  await shot('wizard-1-discipline');
  await page.click('button:has-text("Далее")');
  await page.waitForSelector('text=КОГДА?');
  await shot('wizard-2-date');
  await page.click('button:has-text("Далее")');
  await shot('wizard-3-size');
  await page.click('button:has-text("Далее")');
  await page.fill('input[aria-label="Вариант 1"]', 'Клуб «Бункер»');
  await page.fill('input[aria-label="Вариант 2"]', 'Arena 24');
  await page.click('button:has-text("Добавить вариант")');
  await page.fill('input[aria-label="Вариант 3"]', 'Cyber Hall');
  await shot('wizard-4-place');
  await page.click('button:has-text("К предпросмотру")');
  await shot('wizard-5-preview');
  await page.click('button:has-text("Создать игру")');
  await page.waitForSelector('text=ИГРА СОЗДАНА');
  await shot('created');
  await page.click('button:has-text("Открыть игру")');
  await page.waitForURL(/\/g\/[a-z0-9]+$/);
  const code = page.url().split('/g/')[1];
  console.log('  код игры', code);
  let s = await state(code);
  const gid = s.game.id;
  await page.click('.pick-row:has-text("Arena 24")');
  await page.waitForTimeout(500);
  await shot('host-joined');

  // Игрок по ссылке до записи
  await page.evaluate(() => window.__draftDemo.switchUser(null));
  await page.goto(`${BASE}/g/${code}`);
  await page.waitForSelector('text=Я иду');
  await shot('invite-logged-out');
  await page.click('button:has-text("Я иду")');
  await page.waitForSelector('text=ВОЙДИ');
  await shot('login-with-game');
  await page.click('.grid3 button:has-text("Влад")');
  await page.waitForSelector('text=Я ИДУ', { timeout: 15000 }).catch(() => {});
  await page.click('button:has-text("Я иду")');
  await page.waitForSelector('text=В ДЕЛЕ');
  await shot('player-joined-needs-vote');
  await page.click('.pick-row:has-text("Клуб «Бункер»")');
  await page.click('.pick-row:has-text("Arena 24")');
  await page.waitForTimeout(500);
  await shot('player-waiting', true);
  await page.click('text=+ Фото для афиши');
  await shot('photo-sheet');
  await page.keyboard.press('Escape');

  // Набираем состав ботами → выборы капитанов
  await demo('fillWithBots', gid);
  s = await waitFor(code, (x) => x.game.status === 'captains', 'captains');
  await page.reload();
  await page.waitForSelector('text=КАПИТАНОВ');
  await shot('captain-vote');
  const cards = page.locator('.vote-card');
  await cards.nth(0).click();
  await cards.nth(1).click();
  await shot('captain-vote-selected');
  await page.click('button:has-text("Проголосовать")');
  await page.waitForSelector('text=ТВОЙ ГОЛОС УЧТЁН');
  await shot('captain-voted', true);

  // Лист ожидания глазами того, кто не влез
  const waiter = s.players.find((p) => p.status === 'wait');
  if (waiter) { await asUser(waiter.name); await shot('waitlist'); }

  // Боты голосуют → драфт (за себя бот не голосует, поэтому переключаемся на того, кто уже проголосовал)
  await asUser('Влад');
  await demo('setBots', true);
  s = await waitFor(code, (x) => x.game.status === 'draft' || x.game.captain_tie, 'draft');
  if (s.game.captain_tie) {
    console.log('  ничья на выборах капитанов — решает хост');
    await demo('setBots', false);
    await asUser('Рома');
    await page.goto(`${BASE}/g/${code}/host/captains`);
    await page.waitForSelector('text=Начать драфт');
    await shot('host-captains-tie');
    await page.click('button:has-text("Начать драфт")');
    s = await waitFor(code, (x) => x.game.status === 'draft', 'draft');
  }
  const capA = s.players.find((p) => p.id === s.game.captain_a).name;
  const capB = s.players.find((p) => p.id === s.game.captain_b).name;
  console.log('  капитаны', capA, capB);
  await demo('setBots', false);
  // Капитан, чей ход
  const turnCap = s.game.turn === 'a' ? capA : capB;
  await asUser(turnCap);
  await page.waitForSelector('text=НАЗВАНИЕ ТВОЕЙ КОМАНДЫ');
  await page.fill('#team', 'Барсы');
  await page.locator('#team').blur();
  await page.waitForTimeout(500);
  await shot('draft-captain-turn');
  // Обычный игрок в пуле
  const pooled = s.players.find((p) => p.status === 'in' && !p.team);
  await asUser(pooled.name);
  await shot('draft-viewer');
  // Ход капитана: пикнуть
  await asUser(turnCap);
  await page.locator('button[aria-label^="Забрать"]').first().click();
  await page.waitForTimeout(600);
  await shot('draft-captain-waiting');
  await asUser(s.players.find((p) => p.status === 'in' && p.id !== s.game.captain_a && p.id !== s.game.captain_b).name);
  await demo('setBots', true);
  s = await waitFor(code, (x) => x.game.status === 'ready', 'ready');
  await demo('setBots', false);

  // Команды готовы
  await asUser('Рома');
  await page.goto(`${BASE}/g/${code}`);
  await page.waitForSelector('text=Афиша');
  await shot('teams', true);

  // Тактика: капитан расставляет
  await asUser(capA);
  await page.goto(`${BASE}/g/${code}/tactics`);
  await page.waitForSelector('.board');
  const box = await page.locator('.board').boundingBox();
  const spots = [[0.25, 0.3], [0.3, 0.72], [0.5, 0.5], [0.8, 0.35], [0.7, 0.75]];
  for (const [x, y] of spots) {
    await page.mouse.click(box.x + box.width * x, box.y + box.height * y);
    await page.waitForTimeout(120);
  }
  await page.fill('input[aria-label="Задача игрока"]', 'держит B, флеш на заход');
  await shot('tactics-editor', true);
  await page.click('button:has-text("Показать команде")');
  await page.waitForTimeout(600);
  // Игрок команды A смотрит
  s = await state(code);
  const mate = s.players.find((p) => p.team === 'a' && p.id !== s.game.captain_a && p.status === 'in');
  await asUser(mate.name);
  await page.goto(`${BASE}/g/${code}/tactics`);
  await page.waitForSelector('.board');
  await shot('tactics-viewer', true);

  // Афиша
  await page.goto(`${BASE}/g/${code}/poster`);
  await page.waitForTimeout(800);
  await shot('poster', true);

  // Кто-то выбыл после драфта → хост ставит замену
  const leaver = s.players.find((p) => p.id !== s.game.host_id && p.id !== s.game.captain_a && p.id !== s.game.captain_b && p.team && p.status === 'in');
  await asUser(leaver.name);
  await page.evaluate((g) => window.__draftDemo.rpc('leave_game', { p_game: g }), gid);
  await asUser('Рома');
  await page.goto(`${BASE}/g/${code}/host`);
  await page.waitForSelector('text=Ты хост');
  await shot('host-panel-dropped', true);
  await page.goto(`${BASE}/g/${code}/host/replace`);
  await page.waitForSelector('text=ВЫБЫЛ');
  await shot('host-replace');
  await page.click('button:has-text("На замену")');
  await page.waitForTimeout(600);

  // Telegram
  await page.goto(`${BASE}/g/${code}/host/telegram`);
  await page.waitForSelector('text=ПОДКЛЮЧИ');
  await shot('tg-connect');
  await page.click('button:has-text("Открыть Telegram")');
  await page.waitForSelector('text=ЧАТ ПОДКЛЮЧЁН');
  await shot('tg-connected', true);

  // Счёт
  await page.goto(`${BASE}/g/${code}/score`);
  await page.waitForSelector('text=+ Матч');
  const results = [[13, 9], [11, 13], [13, 7]];
  for (const [a, b] of results) {
    await page.click('button:has-text("+ Матч")');
    await page.waitForSelector('text=Завершить матч, text=Ничьей быть не может', { timeout: 5000 }).catch(() => {});
    s = await state(code);
    const m = s.matches.find((x) => !x.finished);
    await page.evaluate(([id, a, b]) => window.__draftDemo.rpc('host_set_score', { p_match: id, p_a: a, p_b: b }), [m.id, a, b]);
    await page.waitForTimeout(400);
    if (a === 11) await shot('score-live', true);
    await page.click('button:has-text("Завершить матч")');
    await page.waitForTimeout(500);
  }
  await shot('score-done', true);
  await page.click('button:has-text("Завершить игру")');
  await page.waitForSelector('h1:has-text("ПОБЕДА")');
  await shot('results', true);

  // Профиль
  await page.goto(`${BASE}/me`);
  await page.waitForSelector('text=История');
  await shot('profile', true);

  // Демо-пульт с сообщениями бота
  await page.goto(`${BASE}/g/${code}`);
  await page.click('.demo-pill');
  await page.waitForTimeout(400);
  await shot('demo-panel', true);
  await page.keyboard.press('Escape');

  // Отмена другой игры
  const code2 = await page.evaluate(() => window.__draftDemo.rpc('create_game', { p: {
    mode: '5x5', starts_at: new Date(Date.now() + 3 * 86400e3).toISOString(), place_mode: 'fixed', place_text: 'Клуб «Бункер»' } }));
  const s2 = await state(code2);
  await page.evaluate((g) => window.__draftDemo.rpc('host_cancel', { p_game: g, p_reason: 'Клуб закрыли на ремонт. Перенесём на следующую пятницу.' }), s2.game.id);
  await page.goto(`${BASE}/g/${code2}`);
  await page.waitForSelector('text=ОТМЕНЕНА');
  await shot('cancelled');

  console.log(errors.length ? '\nОшибки в браузере:\n' + errors.join('\n') : '\nОшибок в консоли нет');
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
