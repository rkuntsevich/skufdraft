// Прогоняет весь сценарий игры на PGlite (настоящий Postgres в WASM).
// Запуск: node scripts/test-sql.mjs
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const db = new PGlite();
await db.exec(readFileSync(new URL('../supabase/pglite_shim.sql', import.meta.url), 'utf8'));
await db.exec(readFileSync(new URL('../supabase/migrations/0001_init.sql', import.meta.url), 'utf8'));
await db.exec(readFileSync(new URL('../supabase/migrations/0003_guests.sql', import.meta.url), 'utf8'));
await db.exec(readFileSync(new URL('../supabase/migrations/0004_football.sql', import.meta.url), 'utf8'));
await db.exec(readFileSync(new URL('../supabase/migrations/0005_football_draft.sql', import.meta.url), 'utf8'));
await db.exec(readFileSync(new URL('../supabase/migrations/0006_football_matches.sql', import.meta.url), 'utf8'));
await db.exec(readFileSync(new URL('../supabase/migrations/0007_football_duel.sql', import.meta.url), 'utf8'));
await db.exec(readFileSync(new URL('../supabase/migrations/0008_lang.sql', import.meta.url), 'utf8'));
await db.exec(readFileSync(new URL('../supabase/migrations/0009_photos.sql', import.meta.url), 'utf8'));
await db.exec(readFileSync(new URL('../supabase/migrations/0010_kick_reopen.sql', import.meta.url), 'utf8'));
await db.exec(readFileSync(new URL('../supabase/migrations/0011_captains_now.sql', import.meta.url), 'utf8'));
await db.exec(readFileSync(new URL('../supabase/migrations/0012_games_private.sql', import.meta.url), 'utf8'));
await db.exec(readFileSync(new URL('../supabase/migrations/0013_unban.sql', import.meta.url), 'utf8'));
await db.exec(readFileSync(new URL('../supabase/migrations/0014_cs_snake_draft.sql', import.meta.url), 'utf8'));
await db.exec(readFileSync(new URL('../supabase/migrations/0015_match_stats.sql', import.meta.url), 'utf8'));

let current = null;
async function as(uid) { current = uid; }
async function call(fn, args = []) {
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [current ?? '']);
  const ph = args.map((_, i) => `$${i + 1}`).join(', ');
  const r = await db.query(`select public.${fn}(${ph}) as r`, args);
  return r.rows[0]?.r;
}
async function fails(fn, args, re) {
  try { await call(fn, args); } catch (e) { assert.match(e.message, re); return; }
  assert.fail(`${fn} должен был упасть`);
}
async function sql(q, args) { return (await db.query(q, args)).rows; }

const names = ['Рома', 'Дима', 'Артём', 'Саша', 'Макс', 'Илья', 'Влад', 'Женя', 'Костя', 'Паша', 'Олег', 'Миша'];
const U = {};
for (const n of names) {
  const r = await sql(`insert into auth.users (raw_user_meta_data) values ($1) returning id`, [{ full_name: n }]);
  U[n] = r[0].id;
}
const ok = (m) => console.log('  ✓', m);

console.log('Создание игры');
await as(U['Рома']);
const code = await call('create_game', [{
  mode: '5x5', starts_at: new Date(Date.now() + 3 * 86400e3).toISOString(), duration_min: 180, max_players: 10,
  waitlist: true, place_mode: 'vote', place_options: ['Бункер', 'Arena 24', 'Cyber Hall'], place_multi: true,
}]);
assert.equal(code.length, 6);
let s = await call('get_game', [code]);
const gid = s.game.id;
assert.equal(s.game.status, 'signup');
assert.equal(s.players.length, 1);
ok('игра создана, хост в составе, код ' + code);

console.log('Запись');
for (const n of names.slice(1, 10)) { await as(U[n]); assert.equal(await call('join_game', [gid]), 'in'); }
s = await call('get_game', [code]);
assert.equal(s.game.status, 'captains', 'при 10/10 начинаются выборы капитанов');
await as(U['Олег']); assert.equal(await call('join_game', [gid]), 'wait');
await as(U['Миша']); assert.equal(await call('join_game', [gid]), 'wait');
s = await call('get_game', [code]);
assert.equal(s.game.count_in, 10); assert.equal(s.game.count_wait, 2);
assert.equal(s.me.wait_pos, 2);
ok('10/10 → выборы капитанов, двое в листе ожидания');

console.log('Голосование за место (ничья → решает хост)');
const [o1, o2] = s.place_options.map((o) => o.id);
await as(U['Дима']); await call('vote_place', [gid, [o1, o2]]);
await as(U['Артём']); await call('vote_place', [gid, [o1]]);
await as(U['Саша']); await call('vote_place', [gid, [o2]]);
await sql(`update games set place_deadline = now() - interval '1 minute' where id = $1`, [gid]);
await sql(`select private.tick()`);
s = await call('get_game', [code]);
assert.equal(s.game.place_status, 'tie');
await as(U['Дима']); await fails('host_set_place', [gid, o2], /хост/);
await as(U['Рома']); await call('host_set_place', [gid, o2]);
s = await call('get_game', [code]);
assert.equal(s.game.place_text, 'Arena 24');
ok('ничья 2:2, хост выбрал Arena 24');

console.log('Выборы капитанов');
const votes = { 'Рома': ['Дима', 'Артём'], 'Дима': ['Рома', 'Артём'], 'Артём': ['Рома', 'Дима'], 'Саша': ['Рома', 'Дима'],
  'Макс': ['Рома', 'Дима'], 'Илья': ['Рома'], 'Влад': ['Дима'], 'Женя': ['Рома', 'Артём'], 'Костя': ['Дима'] };
for (const [v, c] of Object.entries(votes)) { await as(U[v]); await call('vote_captains', [gid, c.map((x) => U[x])]); }
s = await call('get_game', [code]);
assert.equal(s.game.status, 'captains', 'ещё не все проголосовали');
await as(U['Паша']); await fails('vote_captains', [gid, [U['Рома'], U['Дима'], U['Саша']]], /одного или двух/);
await call('vote_captains', [gid, [U['Паша']]]);
s = await call('get_game', [code]);
assert.equal(s.game.status, 'draft');
assert.equal(s.game.captain_a, U['Рома']); assert.equal(s.game.captain_b, U['Дима']);
assert.equal(s.game.turn, 'b', 'первым выбирает второй капитан');
const notes = await sql(`select kind from notifications where game_id = $1 order by id`, [gid]);
assert.ok(notes.some((n) => n.kind === 'full') && notes.some((n) => n.kind === 'captains') && notes.some((n) => n.kind === 'turn'));
ok('Рома (7) и Дима (7) — капитаны, первым пикает Дима');

console.log('Драфт');
await as(U['Рома']); await fails('draft_pick', [gid, U['Артём']], /не твой ход/);
await as(U['Дима']); await call('draft_pick', [gid, U['Артём']]);
await fails('draft_pick', [gid, U['Саша']], /не твой ход/);
await as(U['Рома']); await fails('draft_pick', [gid, U['Артём']], /уже забрали/);
const order = ['Саша', 'Илья', 'Макс', 'Костя', 'Влад', 'Женя', 'Паша'];
let turns = 'b';
for (const n of order) {
  s = await call('get_game', [code]);
  turns += s.game.turn;
  await as(s.game.turn === 'a' ? U['Рома'] : U['Дима']);
  await call('draft_pick', [gid, U[n]]);
}
s = await call('get_game', [code]);
assert.equal(s.game.status, 'ready');
const teamOf = (n) => s.players.find((p) => p.id === U[n]).team;
assert.equal(s.players.filter((p) => p.team === 'a').length, 5);
assert.equal(s.players.filter((p) => p.team === 'b').length, 5);
assert.equal(teamOf('Артём'), 'b');
assert.equal(turns, 'baabbaab', 'пики 1-2-2-2-1');
ok('команды 5 на 5, порядок 1-2-2-2-1');

console.log('Порядок пиков при неполном составе');
for (const [size, want] of [[4, 'ba'], [6, 'baab'], [7, 'baaba'], [8, 'baabab'], [9, 'baabbaa']]) {
  await as(U['Рома']);
  const c = await call('create_game', [{ mode: '5x5', starts_at: new Date(Date.now() + 86400e3).toISOString(),
    max_players: size, place_mode: 'fixed', place_text: 'Клуб' }]);
  let st = await call('get_game', [c]); const id = st.game.id;
  for (const n of names.slice(1, size)) { await as(U[n]); await call('join_game', [id]); }
  await as(U['Рома']); await call('host_set_captains', [id, U['Рома'], U['Дима']]);
  let seq = '';
  while ((st = await call('get_game', [c])).game.status === 'draft') {
    seq += st.game.turn;
    await as(st.game.turn === 'a' ? U['Рома'] : U['Дима']);
    await call('draft_pick', [id, st.players.find((p) => p.status === 'in' && !p.team).id]);
  }
  assert.equal(seq, want, `${size} игроков`);
  await as(U['Рома']); await call('host_cancel', [id, 'тест']);
}
ok('первый капитан не получает предпоследний пик');

console.log('Названия, карты, тактика');
await as(U['Рома']); await call('set_team_name', [gid, 'Барсы']);
await as(U['Дима']); await call('set_team_name', [gid, 'Без шансов']);
await as(U['Саша']); await fails('set_team_name', [gid, 'Хаха'], /капитан/);
await call('vote_maps', [gid, ['mirage', 'inferno', 'dust2']]);
await fails('vote_maps', [gid, ['mirage', 'inferno', 'dust2', 'nuke']], /до трёх/);
await as(U['Рома']);
await call('save_tactics', [gid, 'mirage', 'ct', { positions: [{ user: U['Саша'], x: 0.3, y: 0.7, note: 'A плент' }] }]);
await as(U['Саша']); s = await call('get_game', [code]);
assert.equal(s.tactics.length, teamOf('Саша') === 'a' ? 1 : 0);
await as(U['Артём']); s = await call('get_game', [code]);
assert.equal(s.tactics.length, 0, 'соперник не видит чужую тактику');
assert.equal(s.game.team_a, 'Барсы');
ok('названия команд, голос за карты, тактику видит только своя команда');

console.log('Выбыл после драфта → замена из листа ожидания');
await as(U['Илья']); await call('leave_game', [gid]);
s = await call('get_game', [code]);
const ilya = s.players.find((p) => p.id === U['Илья']);
assert.equal(ilya.status, 'out'); assert.ok(ilya.team);
await as(U['Рома']); await call('host_replace', [gid, U['Илья'], U['Олег']]);
s = await call('get_game', [code]);
assert.equal(s.players.find((p) => p.id === U['Олег']).team, ilya.team);
assert.equal(s.players.find((p) => p.id === U['Илья']), undefined);
ok('Олег встал на место Ильи');

console.log('Счёт и опыт');
await as(U['Рома']);
let m1 = await call('host_add_match', [gid, 'mirage']);
await fails('host_add_match', [gid, 'inferno'], /заверши/);
await call('host_set_score', [m1, 13, 13]);
await fails('host_finish_match', [m1], /Ничьей/);
await call('host_set_score', [m1, 13, 9]);
await call('host_finish_match', [m1]);
const m2 = await call('host_add_match', [gid, 'inferno']);
await call('host_set_score', [m2, 11, 13]); await call('host_finish_match', [m2]);
const m3 = await call('host_add_match', [gid, 'dust2']);
await call('host_set_score', [m3, 13, 7]); await call('host_finish_match', [m3]);
await call('host_finish_game', [gid]);
s = await call('get_game', [code]);
assert.equal(s.game.status, 'finished');
const xp = Object.fromEntries((await sql(`select name, xp from profiles`)).map((r) => [r.name, r.xp]));
// Команда A: выиграла 1 и 3 матчи: 0+10 → 3 (10−7) → 13. Команда B: 0 → 0 (не ниже нуля) → 10 → 3.
const a = s.players.filter((p) => p.team === 'a' && p.status === 'in').map((p) => p.name);
const b = s.players.filter((p) => p.team === 'b' && p.status === 'in').map((p) => p.name);
for (const n of a) assert.equal(xp[n], 13, n);
for (const n of b) assert.equal(xp[n], 3, n);
const res = Object.fromEntries(s.results.map((r) => [r.user_id, r]));
assert.equal(res[U['Рома']].delta, 13); assert.equal(res[U['Рома']].xp_before, 0);
ok(`команда A +13, команда B +3 (опыт не уходит ниже нуля)`);

console.log('Исправление счёта задним числом');
await call('host_set_score', [m1, 9, 13]);
const xp2 = Object.fromEntries((await sql(`select name, xp from profiles`)).map((r) => [r.name, r.xp]));
// A: 0 → 0 → 0 → 10; B: 10 → 20 → 13
for (const n of a) assert.equal(xp2[n], 10, n);
for (const n of b) assert.equal(xp2[n], 13, n);
await call('host_set_score', [m1, 13, 9]);
ok('опыт пересчитался');

console.log('Профиль');
await as(U['Рома']);
const me = await call('get_me');
assert.equal(me.stats.matches, 3); assert.equal(me.stats.wins, 2);
assert.equal(me.history.length, 1); assert.equal(me.history[0].delta, 13);
ok('статистика и история');

console.log('Ничья капитанов по голосам и уровню → хост; автопик по дедлайну');
await as(U['Саша']);
const code2 = await call('create_game', [{ mode: '2x2', starts_at: new Date(Date.now() + 86400e3).toISOString(),
  max_players: 4, place_mode: 'fixed', place_text: 'Бункер' }]);
s = await call('get_game', [code2]); const g2 = s.game.id;
for (const n of ['Олег', 'Миша', 'Костя']) { await as(U[n]); await call('join_game', [g2]); }
for (const n of ['Саша', 'Олег', 'Миша', 'Костя']) { await as(U[n]); await call('vote_captains', [g2, [U[n]]]); }
s = await call('get_game', [code2]);
// Голоса 1:1:1:1. Уровни: Саша 13 (серебро), Костя 3, Олег 13 (серебро), Миша 0 → Саша и Олег, без ничьей
assert.equal(s.game.status, 'draft');
assert.deepEqual([s.game.captain_a, s.game.captain_b].sort(), [U['Саша'], U['Олег']].sort());
await sql(`update games set draft_deadline = now() - interval '1 minute' where id = $1`, [g2]);
await sql(`select private.tick()`);
s = await call('get_game', [code2]);
assert.equal(s.game.status, 'ready');
ok('уровень карточки разрешил ничью, автопик собрал команды');

await as(U['Миша']);
const code3 = await call('create_game', [{ mode: '2x2', starts_at: new Date(Date.now() + 86400e3).toISOString(),
  max_players: 4, place_mode: 'fixed', place_text: 'Дом' }]);
s = await call('get_game', [code3]); const g3 = s.game.id;
for (const n of ['Паша', 'Женя', 'Влад']) { await as(U[n]); await call('join_game', [g3]); }
// Миша 0, Паша 0, Женя 0, Влад 0 xp → все бронза → ничья на границе
await sql(`update profiles set xp = 0 where id = any($1)`, [[U['Миша'], U['Паша'], U['Женя'], U['Влад']]]);
for (const n of ['Миша', 'Паша', 'Женя', 'Влад']) { await as(U[n]); await call('vote_captains', [g3, [U[n]]]); }
s = await call('get_game', [code3]);
assert.equal(s.game.captain_tie, true);
await as(U['Миша']); await call('host_set_captains', [g3, U['Паша'], U['Женя']]);
s = await call('get_game', [code3]);
assert.equal(s.game.status, 'draft');
ok('равные голоса и уровни → хост назначил капитанов');

console.log('Исключение, отмена');
await call('host_kick', [g3, U['Влад']]);
await as(U['Влад']); await fails('join_game', [g3], /исключил/);
await as(U['Миша']); await call('host_cancel', [g3, 'Клуб закрыт']);
s = await call('get_game', [code3]);
assert.equal(s.game.status, 'cancelled');
ok('исключённый не может вернуться, игра отменена');

console.log('Напоминание за час');
await sql(`update games set starts_at = now() + interval '40 minutes', status = 'ready', reminded = false where id = $1`, [g2]);
await sql(`select private.tick()`);
assert.equal((await sql(`select count(*)::int n from notifications where game_id = $1 and kind = 'remind'`, [g2]))[0].n, 1);
ok('напоминание поставлено в очередь');

console.log('Гости');
await as(U['Дима']);
const code4 = await call('create_game', [{ mode: '2x2', starts_at: new Date(Date.now() + 86400e3).toISOString(),
  max_players: 4, place_mode: 'fixed', place_text: 'Дом' }]);
s = await call('get_game', [code4]); const g4 = s.game.id;
await as(U['Артём']); await call('join_game', [g4]);
await fails('host_add_guest', [g4, 'Брат', null, null, null], /только хост/);
await as(U['Дима']);
assert.equal(await call('host_add_guest', [g4, 'Брат Артёма', null, U['Артём'], null]), 'in');
s = await call('get_game', [code4]);
const bro = s.players.find((p) => p.name === 'Брат Артёма');
assert.equal(bro.guest, true); assert.equal(bro.plus_of, U['Артём']); assert.equal(bro.tier, 0);
assert.equal(s.my_guests.length, 1); assert.equal(s.my_guests[0].last_plus_of, 'Артём');
await fails('host_add_guest', [g4, null, bro.id, null, null], /уже записан/);
await as(U['Артём']); s = await call('get_game', [code4]); assert.equal(s.my_guests, undefined);
await as(U['Дима']);
await fails('host_set_captains', [g4, U['Дима'], bro.id], /Гость не может быть капитаном/);
assert.equal(await call('host_add_guest', [g4, 'Вова', null, null, null]), 'in');
s = await call('get_game', [code4]);
assert.equal(s.game.status, 'captains', 'гость занял последнее место → выборы капитанов');
// Голосуют только игроки с аккаунтом; голос за гостя не засчитывается
await fails('vote_captains', [g4, [bro.id]], /Гость не может быть капитаном/);
await call('vote_captains', [g4, [U['Артём']]]);
await as(U['Артём']); await call('vote_captains', [g4, [U['Дима'], U['Артём']]]);
s = await call('get_game', [code4]);
assert.equal(s.game.status, 'draft', 'двух голосов хватило — гостей не ждём');
assert.deepEqual([s.game.captain_a, s.game.captain_b].sort(), [U['Дима'], U['Артём']].sort());
const capA = s.game.captain_a === U['Дима'] ? 'Дима' : 'Артём';
const capB = capA === 'Дима' ? 'Артём' : 'Дима';
await as(U[capB]); await call('draft_pick', [g4, bro.id]);
s = await call('get_game', [code4]);
const vova = s.players.find((p) => p.name === 'Вова');
await as(U[capA]); await call('draft_pick', [g4, vova.id]);
s = await call('get_game', [code4]);
assert.equal(s.game.status, 'ready');
await as(U['Дима']);
const m4 = await call('host_add_match', [g4, 'mirage']);
await call('host_set_score', [m4, 13, 7]); await call('host_finish_match', [m4]);
s = await call('get_game', [code4]);
const broAfter = s.players.find((p) => p.id === bro.id);
assert.equal(broAfter.xp, 0, 'брат в команде B проиграл, опыт не ниже нуля');
assert.equal(s.players.find((p) => p.id === vova.id).xp, 10, 'Вова в команде A выиграл');
// Убрать гостя и вернуть снова
await call('host_finish_game', [g4]);
const code5 = await call('create_game', [{ mode: '2x2', starts_at: new Date(Date.now() + 86400e3).toISOString(),
  max_players: 4, place_mode: 'fixed', place_text: 'Дом' }]);
s = await call('get_game', [code5]); const g5 = s.game.id;
assert.equal(s.my_guests.length, 2);
await call('host_add_guest', [g5, null, vova.id, null, null]);
await call('host_kick', [g5, vova.id]);
assert.equal(await call('host_add_guest', [g5, null, vova.id, null, null]), 'in');
s = await call('get_game', [code5]);
assert.equal(s.players.find((p) => p.id === vova.id).xp, 10, 'опыт гостя сохранился между играми');
ok('хост записал гостей, гость не капитан и не голосует, его драфтят, опыт копится');

console.log('Футбол: создание и запись');
const soon = new Date(Date.now() + 3 * 86400e3).toISOString();
await as(U['Рома']);
const fc = await call('create_game', [{ discipline: 'football', flex: true, team_min: 3, team_max: 4, max_teams: 3,
  starts_at: soon, place_mode: 'fixed', place_text: 'Манеж', count_goals: true, max_players: 99 }]);
let f = await call('get_game', [fc]);
assert.equal(f.game.discipline, 'football');
assert.equal(f.game.max_players, 12, 'максимум = 4 в команде × 3 команды, клиентское значение игнорируется');
assert.equal(f.game.team_min, 3); assert.equal(f.game.count_goals, true); assert.equal(f.game.mode, 'football');
await fails('create_game', [{ discipline: 'football', flex: true, team_min: 6, team_max: 5, max_teams: 3,
  starts_at: soon, place_mode: 'fixed', place_text: 'Манеж' }], /от 3 до 11/);
await fails('create_game', [{ discipline: 'football', team_max: 5, max_teams: 5,
  starts_at: soon, place_mode: 'fixed', place_text: 'Манеж' }], /от 2 до 4/);
// Строгий: размер = максимум, команд ровно столько
const sc = await call('create_game', [{ discipline: 'football', flex: false, team_min: 3, team_max: 5, max_teams: 2,
  starts_at: soon, place_mode: 'fixed', place_text: 'Манеж' }]);
let st5 = await call('get_game', [sc]);
assert.equal(st5.game.max_players, 10); assert.equal(st5.game.team_min, 5, 'в строгом режиме минимум = максимум');

// Позиции: до двух, порядок сохраняется, на карточке «универсал» важнее
await as(U['Дима']);
await call('set_positions', [['df', 'uni']]);
await fails('set_positions', [['gk', 'df', 'fw']], /до двух/);
await call('join_game', [f.game.id]);
f = await call('get_game', [fc]);
let dima = f.players.find((p) => p.id === U['Дима']);
assert.equal(dima.pos, 'uni'); assert.deepEqual(dima.positions, ['df', 'uni']);
await call('set_positions', [['fw', 'mf']]);
f = await call('get_game', [fc]);
assert.equal(f.players.find((p) => p.id === U['Дима']).pos, 'fw', 'без универсала — первая выбранная');
assert.equal(dima.xp_fb, 0); assert.equal(dima.tier_fb, 0);

// Закрыть вручную можно только когда хватает на две команды минимального размера
await as(U['Рома']);
await fails('host_close_signup', [f.game.id], /минимум 6/);
for (const n of ['Артём', 'Саша', 'Макс', 'Илья']) { await as(U[n]); await call('join_game', [f.game.id]); }
await as(U['Рома']);
await call('host_close_signup', [f.game.id]);
f = await call('get_game', [fc]);
assert.equal(f.game.status, 'captains');
await sql(`select private.tick()`);
f = await call('get_game', [fc]);
assert.equal(f.game.status, 'captains', 'до дедлайна капитанов тик ничего не решает');

// Набрали максимум — запись закрылась сама
const fc2 = await call('create_game', [{ discipline: 'football', flex: false, team_max: 3, max_teams: 2,
  starts_at: soon, place_mode: 'fixed', place_text: 'Двор' }]);
let f2 = await call('get_game', [fc2]);
for (const n of ['Дима', 'Артём', 'Саша', 'Макс', 'Илья']) { await as(U[n]); await call('join_game', [f2.game.id]); }
f2 = await call('get_game', [fc2]);
assert.equal(f2.game.status, 'captains', '6 из 6 → запись закрыта');

// За 2 часа до игры: хватает — закрывается, не хватает — пишем хосту
await as(U['Рома']);
const in90 = new Date(Date.now() + 90 * 60e3).toISOString();
const fc3 = await call('create_game', [{ discipline: 'football', flex: true, team_min: 3, team_max: 4, max_teams: 3,
  starts_at: in90, place_mode: 'fixed', place_text: 'Двор' }]);
const fc4 = await call('create_game', [{ discipline: 'football', flex: true, team_min: 3, team_max: 4, max_teams: 3,
  starts_at: in90, place_mode: 'fixed', place_text: 'Двор' }]);
let f3 = await call('get_game', [fc3]); let f4 = await call('get_game', [fc4]);
for (const n of ['Дима', 'Артём', 'Саша', 'Макс', 'Илья', 'Влад', 'Женя']) { await as(U[n]); await call('join_game', [f3.game.id]); }
await as(U['Дима']); await call('join_game', [f4.game.id]);
await sql(`select private.tick()`);
await as(U['Рома']);
f3 = await call('get_game', [fc3]); f4 = await call('get_game', [fc4]);
assert.equal(f3.game.status, 'captains', '8 человек при минимуме 6 → закрыли');
assert.equal(f4.game.status, 'signup', '2 человека — запись остаётся открытой');
const ne = await sql(`select payload from public.notifications where game_id = $1 and kind = 'not_enough'`, [f4.game.id]);
assert.equal(ne.length, 1); assert.equal(ne[0].payload.need, 4);
await sql(`select private.tick()`);
assert.equal((await sql(`select count(*)::int c from public.notifications where game_id = $1 and kind = 'not_enough'`, [f4.game.id]))[0].c, 1, 'хосту пишем один раз');

// Профиль: отдельные карточки и статистика
await as(U['Дима']);
const meP = await call('get_me');
assert.equal(meP.xp_fb, 0); assert.ok(meP.stats_fb); assert.equal(meP.stats_fb.matches, 0);
assert.ok(meP.games.some((x) => x.discipline === 'football'));
ok('футбол: гибкий и строгий состав, позиции, автозакрытие по максимуму и за 2 часа, отдельный опыт');

// Опыт за футбол не смешивается с CS2 (матчи футбола появятся в части 3 — пока проверяем пересчёт напрямую)
const before = (await sql(`select xp, xp_fb from public.profiles where id = $1`, [U['Дима']]))[0];
await sql(`update public.participants set team = 'a' where game_id = $1 and user_id = $2`, [f.game.id, U['Дима']]);
await sql(`update public.games set team_count = 3 where id = $1`, [f.game.id]); // 3+ команд: +10 / −7
const mid = (await sql(`insert into public.matches (game_id, n, map, score_a, score_b, finished, finished_at)
                        values ($1, 1, 'football', 2, 1, true, now()) returning id`, [f.game.id]))[0].id;
await sql(`insert into public.match_players (match_id, user_id, team) values ($1, $2, 'a')`, [mid, U['Дима']]);
await sql(`select private.recalc_xp($1)`, [U['Дима']]);
let after = (await sql(`select xp, xp_fb from public.profiles where id = $1`, [U['Дима']]))[0];
assert.equal(after.xp, before.xp, 'CS2-опыт не изменился'); assert.equal(after.xp_fb, 10);
await sql(`update public.matches set score_b = 2 where id = $1`, [mid]);
await sql(`select private.recalc_xp($1)`, [U['Дима']]);
after = (await sql(`select xp_fb from public.profiles where id = $1`, [U['Дима']]))[0];
assert.equal(after.xp_fb, 0, 'ничья — 0 опыта');
ok('опыт за футбол считается отдельно, ничья — 0');

console.log('Футбол: капитаны и драфт');
async function fbGame(opts, who) {
  await as(U['Рома']);
  const c = await call('create_game', [{ discipline: 'football', starts_at: new Date(Date.now() + 3 * 86400e3).toISOString(),
    place_mode: 'fixed', place_text: 'Манеж', ...opts }]);
  let st = await call('get_game', [c]);
  for (const n of who) { await as(U[n]); await call('join_game', [st.game.id]); }
  return c;
}
const all = names.filter((n) => n !== 'Рома');
// 10 игроков, от 3 до 4 в команде, до 3 команд → 3×3 +1 замена
const d1 = await fbGame({ flex: true, team_min: 3, team_max: 4, max_teams: 3 }, all.slice(0, 9));
await as(U['Рома']);
let s1 = await call('get_game', [d1]);
await call('host_close_signup', [s1.game.id]);
s1 = await call('get_game', [d1]);
assert.equal(s1.game.status, 'captains'); assert.equal(s1.game.team_count, 3); assert.equal(s1.game.team_size, 3);
assert.ok(s1.game.captain_deadline, 'у футбола теперь есть срок выбора капитанов');
// Голосуют все: лидеры Рома (10), Дима (9), Артём (8)
const ppl = ['Рома', ...all.slice(0, 9)];
for (const n of ppl) { await as(U[n]); await call('vote_captains', [s1.game.id, [U['Рома'], U['Дима'], U['Артём']]]); }
s1 = await call('get_game', [d1]);
assert.equal(s1.game.status, 'draft');
assert.deepEqual([s1.game.captain_a, s1.game.captain_b, s1.game.captain_c], [U['Рома'], U['Дима'], U['Артём']]);
assert.equal(s1.game.pick_order, 'cba'); assert.equal(s1.game.turn, 'c', 'первым выбирает капитан с наименьшим числом голосов');
await as(U['Рома']); await fails('draft_pick', [s1.game.id, U['Саша']], /не твой ход/);
const order1 = [];
const pool = () => s1.players.filter((p) => p.status === 'in' && !p.team).map((p) => p.id);
const capOf = { a: 'Рома', b: 'Дима', c: 'Артём' };
while (s1.game.status === 'draft') {
  const t = s1.game.turn; order1.push(t);
  await as(U[capOf[t]]); await call('draft_pick', [s1.game.id, pool()[0]]);
  s1 = await call('get_game', [d1]);
}
assert.equal(order1.join(''), 'cbaabc', 'змейка: C→B→A→A→B→C');
assert.equal(s1.game.status, 'ready');
const byTeam = (t) => s1.players.filter((p) => p.status === 'in' && p.team === t);
assert.deepEqual(['a', 'b', 'c'].map((t) => byTeam(t).length), [3, 3, 4]);
assert.equal(byTeam('c').filter((p) => p.sub).length, 1, 'оставшийся ушёл заменой в команду, выбиравшую последней');
ok('3 команды: капитаны по голосам, змейка, замена — последней выбиравшей команде');

// 2 команды, 11 игроков, от 3 до 5 → 5×5 +1. Последним в основу выбирает B — замена тоже ей.
const d2 = await fbGame({ flex: true, team_min: 3, team_max: 6, max_teams: 2 }, all.slice(0, 10));
await as(U['Рома']);
let s2 = await call('get_game', [d2]);
await call('host_set_captains_fb', [s2.game.id, [U['Влад'], U['Женя']]]);
s2 = await call('get_game', [d2]);
assert.equal(s2.game.status, 'draft'); assert.equal(s2.game.team_count, 2); assert.equal(s2.game.team_size, 5);
await fails('host_set_captains_fb', [s2.game.id, [U['Влад'], U['Женя']]], /уже выбраны/);
const caps2 = { a: 'Влад', b: 'Женя' }; const seq2 = [];
while (s2.game.status === 'draft') {
  const t = s2.game.turn; seq2.push(t);
  const free = s2.players.filter((p) => p.status === 'in' && !p.team).map((p) => p.id);
  await as(U[caps2[t]]); await call('draft_pick', [s2.game.id, free[0]]);
  s2 = await call('get_game', [d2]);
}
assert.equal(seq2.join(''), 'baabbaab');

const b2 = s2.players.filter((p) => p.team === 'b');
assert.equal(b2.length, 6); assert.equal(b2.filter((p) => p.sub).length, 1);
assert.equal(s2.players.filter((p) => p.team === 'a').length, 5);
ok('2 команды: 5×5 +1, замена уходит той, кто выбирал последней');

// Ничья на границе капитанов → решает хост; гость не капитан
const d3 = await fbGame({ flex: false, team_max: 3, max_teams: 2 }, ['Дима', 'Артём', 'Саша', 'Макс', 'Илья']);
await as(U['Рома']);
let s3 = await call('get_game', [d3]);
assert.equal(s3.game.status, 'captains');
for (const n of ['Рома', 'Дима', 'Артём', 'Саша', 'Макс', 'Илья']) { await as(U[n]); await call('vote_captains', [s3.game.id, [U['Дима']]]); }
s3 = await call('get_game', [d3]);
assert.equal(s3.game.captain_tie, true, 'второе место поделили пятеро с нулём голосов и бронзой');
await as(U['Рома']);
await fails('vote_captains', [s3.game.id, [U['Дима'], U['Саша'], U['Макс']]], /закрыто/);
await call('host_set_captains_fb', [s3.game.id, [U['Дима'], U['Саша']]]);
s3 = await call('get_game', [d3]);
assert.equal(s3.game.status, 'draft');
// Время драфта вышло — сайт добирает сам
await sql(`update public.games set draft_deadline = now() - interval '1 minute' where id = $1`, [s3.game.id]);
await sql(`select private.tick()`);
s3 = await call('get_game', [d3]);
assert.equal(s3.game.status, 'ready'); assert.equal(s3.players.filter((p) => p.team).length, 6);
// Тактика: только своя схема на поле
await as(U['Саша']);
await call('save_tactics', [s3.game.id, 'football', 'fb', { positions: [{ user: U['Саша'], x: 0.5, y: 0.9 }], formation: '1-1' }]);
await fails('save_tactics', [s3.game.id, 'mirage', 'ct', { positions: [] }], /Неизвестная схема/);
s3 = await call('get_game', [d3]);
assert.equal(s3.tactics.length, 1); assert.equal(s3.tactics[0].map, 'football');
await fails('set_team_name', [s3.game.id, 'Ракеты'], /цвету манишек/);
// Перезапуск драфта
await as(U['Рома']); await call('host_redraft', [s3.game.id]);
s3 = await call('get_game', [d3]);
assert.equal(s3.game.status, 'draft'); assert.deepEqual([s3.game.captain_a, s3.game.captain_b], [U['Дима'], U['Саша']]);
ok('ничья на границе → хост, автопик по таймеру, тактика на поле, перезапуск драфта');

console.log('Футбол: матчи вечера');
// s1 — 3 команды по 3 (+1 замена у C), драфт завершён
await as(U['Рома']);
const fgid = s1.game.id;
await fails('host_fb_start_match', [fgid], /настрой/);
const fFrom = new Date().toISOString(), fTo = new Date(Date.now() + 2 * 3600e3).toISOString();
await call('host_fb_setup', [fgid, fFrom, fTo, 10, 2, null]);
s1 = await call('get_game', [d1]);
assert.equal(s1.game.status, 'live'); assert.equal(s1.game.fb_on, 'ab'); assert.equal(s1.game.fb_queue, 'c');
assert.equal(s1.game.match_min, 10); assert.equal(s1.game.match_goals, 2);
await call('host_fb_set_on', [fgid, 'ca']);
s1 = await call('get_game', [d1]);
assert.equal(s1.game.fb_on, 'ca'); assert.equal(s1.game.fb_queue, 'b');
await call('host_fb_set_on', [fgid, 'ab']);
const fbXpOf = async (n) => (await sql(`select xp_fb from public.profiles where id = $1`, [U[n]]))[0].xp_fb;
const fbTeamOf = (st, t) => st.players.filter((p) => p.team === t && p.status === 'in').map((p) => p.name);
// Матч 1: A 2:1 B (по голам) → A остаётся, B в очередь, заходит C
let fb_m1 = await call('host_fb_start_match', [fgid]);
await fails('host_fb_start_match', [fgid], /уже идёт/);
await call('host_fb_pause', [fb_m1, true]); await call('host_fb_pause', [fb_m1, false]);
await call('host_set_score', [fb_m1, 2, 1]);
const fb_cBefore = await Promise.all(fbTeamOf(s1, 'c').map(fbXpOf));
await call('host_fb_finish_match', [fb_m1, 'goals', null]);
s1 = await call('get_game', [d1]);
assert.equal(s1.game.fb_on, 'ac'); assert.equal(s1.game.fb_queue, 'b');
assert.equal(s1.matches[0].end_reason, 'goals'); assert.equal(s1.matches[0].side_a, 'a');
for (const n of fbTeamOf(s1, 'a')) assert.ok((await fbXpOf(n)) >= 10, `${n} выиграл`);
assert.deepEqual(await Promise.all(fbTeamOf(s1, 'c').map(fbXpOf)), fb_cBefore, 'отдыхавшие без опыта');
// Матч 2: A 1:1 C, ничья: A на поле дольше → уходит A, остаётся C, заходит B
const fb_m2 = await call('host_fb_start_match', [fgid]);
await call('host_set_score', [fb_m2, 1, 1]);
await call('host_fb_finish_match', [fb_m2, 'time', null]);
s1 = await call('get_game', [d1]);
assert.equal(s1.game.fb_on, 'cb', 'ничья — уходит та, что дольше на поле'); assert.equal(s1.game.fb_queue, 'a');
assert.equal(s1.matches[1].score_a, 1); assert.equal(s1.matches[1].finished, true);
// Отмена последнего результата возвращает очередь
await call('host_fb_undo_last', [fgid]);
s1 = await call('get_game', [d1]);
assert.equal(s1.game.fb_on, 'ac'); assert.equal(s1.matches.length, 1);
const fb_m2b = await call('host_fb_start_match', [fgid]);
await call('host_set_score', [fb_m2b, 0, 3]);
await call('host_fb_finish_match', [fb_m2b, 'goals', null]);
s1 = await call('get_game', [d1]);
assert.equal(s1.game.fb_on, 'cb'); assert.equal(s1.game.fb_queue, 'a');
await call('host_finish_game', [fgid]);
s1 = await call('get_game', [d1]);
assert.equal(s1.game.status, 'finished');
const fbRs = s1.results.find((r) => r.user_id === U['Рома']);
assert.ok(fbRs, 'итоги по опыту есть');
const fb_me1 = await (async () => { const r = await call('get_me'); return r; })();
assert.equal(fb_me1.stats_fb.matches, 2); assert.ok(fb_me1.stats_fb.wins >= 1);
ok('3 команды: победитель остаётся, ничья — уходит дольше стоявшая, отмена результата, опыт только игравшим');

// 2 команды: без настроек, одна игра на всё время, опыт — по голам
let fb_s2b = await call('get_game', [d2]);
await as(U['Рома']);
assert.equal(fb_s2b.game.status, 'ready');
const fb_aBefore = await Promise.all(fbTeamOf(fb_s2b, 'a').map(fbXpOf));
const fb_bBefore = await Promise.all(fbTeamOf(fb_s2b, 'b').map(fbXpOf));
const fb_q1 = await call('host_fb_start_match', [fb_s2b.game.id]);
fb_s2b = await call('get_game', [d2]);
assert.equal(fb_s2b.game.status, 'live'); assert.equal(fb_s2b.game.fb_on, 'ab'); assert.ok(fb_s2b.game.rental_to, 'конец игры известен');
await call('host_set_score', [fb_q1, 8, 5]);
await call('host_fb_finish_match', [fb_q1, 'manual', null]);
const fb_aAfter = await Promise.all(fbTeamOf(fb_s2b, 'a').map(fbXpOf));
const fb_bAfter = await Promise.all(fbTeamOf(fb_s2b, 'b').map(fbXpOf));
fb_aAfter.forEach((x, i) => assert.equal(x - fb_aBefore[i], 8, 'забили 8 — по 8 опыта'));
fb_bAfter.forEach((x, i) => assert.equal(x - fb_bBefore[i], 5, 'проиграли, но забили 5 — по 5 опыта'));
await fails('host_add_match', [fb_s2b.game.id, 'mirage'], /Начать игру/);
await call('host_finish_game', [fb_s2b.game.id]);
ok('2 команды: без настроек матча, опыт каждому — по голам своей команды');

// Язык игры
{
  await as(U['Рома']);
  let lg = await call('get_game', [d2]);
  assert.equal(lg.game.lang, 'ru', 'по умолчанию русский');
  await call('host_set_lang', [d2.toUpperCase(), 'pl']);
  lg = await call('get_game', [d2]);
  assert.equal(lg.game.lang, 'pl');
  await fails('host_set_lang', [d2, 'de'], /языка нет/);
  await as(U['Дима']);
  await fails('host_set_lang', [d2, 'ru'], /хост/);
  await as(U['Рома']);
  ok('язык игры: хост переключает ru/pl, остальным нельзя');
}

// Фото: своё на каждую дисциплину, хост может поставить игроку, последнее изменение побеждает
{
  await as(U['Дима']);
  await call('set_photo', ['cs2', 'https://x/cs.png']);
  let me = await call('get_me');
  assert.equal(me.photo, 'https://x/cs.png'); assert.equal(me.photo_fb, 'https://x/cs.png', 'без футбольного — показываем фото CS2');
  assert.equal(me.has_photo_fb, false);
  await as(U['Рома']);
  const fbg = (await call('get_game', [d2])).game.id;  // футбольная игра Ромы, Дима в ней
  await call('host_set_photo', [fbg, U['Дима'], 'https://x/fb-by-host.png']);
  await as(U['Дима']);
  me = await call('get_me');
  assert.equal(me.photo_fb, 'https://x/fb-by-host.png'); assert.equal(me.photo, 'https://x/cs.png', 'CS2-фото не тронуто');
  await call('set_photo', ['football', 'https://x/fb-own.png']);
  me = await call('get_me');
  assert.equal(me.photo_fb, 'https://x/fb-own.png', 'игрок может поменять после хоста');
  await fails('host_set_photo', [fbg, U['Рома'], 'https://x/z.png'], /хост/);
  await as(U['Рома']);
  await fails('host_set_photo', [fbg, U['Рома'], 'javascript:alert(1)'], /фото/);
  await call('host_set_photo', [fbg, U['Дима'], null, true]);
  await as(U['Дима']);
  me = await call('get_me');
  assert.equal(me.has_photo_fb, false);
  await as(U['Рома']);
  ok('фото: отдельно для CS2 и футбола, хост ставит игроку, игрок меняет после');
}

// Исключение после закрытия записи откатывает игру; название команды — до конца игры
{
  const mk = async () => {
    await as(U['Рома']);
    const c = await call('create_game', [{ mode: '5x5', starts_at: new Date(Date.now() + 86400e3).toISOString(),
      max_players: 10, waitlist: true, place_mode: 'fixed', place_text: 'Клуб' }]);
    const st = await call('get_game', [c]);
    for (const n of names.slice(1, 10)) { await as(U[n]); await call('join_game', [st.game.id]); }
    await as(U['Рома']);
    return { c, id: st.game.id };
  };
  // 1) выборы капитанов, листа ожидания нет → снова запись, голоса сброшены
  let k = await mk();
  let st = await call('get_game', [k.c]);
  assert.equal(st.game.status, 'captains');
  await as(U['Дима']); await call('vote_captains', [k.id, [U['Артём']]]);
  await as(U['Рома']); await call('host_kick', [k.id, U['Паша']]);
  st = await call('get_game', [k.c]);
  assert.equal(st.game.status, 'signup'); assert.equal(st.game.count_in, 9);
  assert.equal((await sql(`select count(*)::int n from captain_votes where game_id = $1`, [k.id]))[0].n, 0, 'голоса сброшены');
  await as(U['Олег']); assert.equal(await call('join_game', [k.id]), 'in');
  st = await call('get_game', [k.c]);
  assert.equal(st.game.status, 'captains', '10-й записался — выборы заново');
  // 2) драфт и лист ожидания → первый из очереди встаёт, выборы заново, составы и названия сброшены
  await as(U['Миша']); assert.equal(await call('join_game', [k.id]), 'wait');
  await as(U['Рома']); await call('host_set_captains', [k.id, U['Дима'], U['Артём']]);
  st = await call('get_game', [k.c]);
  assert.equal(st.game.status, 'draft');
  await as(U['Дима']); await call('set_team_name', [k.id, 'Барсы']);
  await as(U['Рома']); await call('host_kick', [k.id, U['Саша']]);
  st = await call('get_game', [k.c]);
  assert.equal(st.game.status, 'captains'); assert.equal(st.game.count_in, 10); assert.equal(st.game.count_wait, 0);
  assert.equal(st.players.find((p) => p.id === U['Миша']).status, 'in', 'Миша из очереди в составе');
  assert.equal(st.game.captain_a, null); assert.equal(st.game.team_a, null);
  assert.ok(st.players.every((p) => !p.team), 'составы сброшены');
  // 3) команды готовы → кик → запись; название меняется после драфта, но не после игры
  await call('host_set_captains', [k.id, U['Дима'], U['Артём']]);
  await sql(`update games set draft_deadline = now() - interval '1 minute' where id = $1`, [k.id]);
  await sql(`select private.tick()`);
  st = await call('get_game', [k.c]);
  assert.equal(st.game.status, 'ready');
  await as(U['Дима']); await call('set_team_name', [k.id, 'Новые Барсы']);
  st = await call('get_game', [k.c]);
  assert.ok([st.game.team_a, st.game.team_b].includes('Новые Барсы'), 'название поменяли после драфта');
  await as(U['Рома']); await call('host_kick', [k.id, U['Макс']]);
  st = await call('get_game', [k.c]);
  assert.equal(st.game.status, 'signup'); assert.equal(st.game.count_in, 9);
  // 4) матчи уже идут → как раньше: команда без игрока
  k = await mk();
  await call('host_set_captains', [k.id, U['Дима'], U['Артём']]);
  await sql(`update games set draft_deadline = now() - interval '1 minute' where id = $1`, [k.id]);
  await sql(`select private.tick()`);
  const mm = await call('host_add_match', [k.id, 'mirage']);
  await call('host_kick', [k.id, U['Макс']]);
  st = await call('get_game', [k.c]);
  assert.equal(st.game.status, 'live', 'идёт игра — не откатываем');
  await call('host_set_score', [mm, 13, 5]); await call('host_finish_match', [mm]);
  await call('host_finish_game', [k.id]);
  await as(U['Дима']); await fails('set_team_name', [k.id, 'Поздно'], /закончилась/);
  await as(U['Рома']);
  // футбол: набрали максимум → капитаны; кик → снова запись
  await as(U['Рома']);
  const fk = await call('create_game', [{ discipline: 'football', flex: false, team_min: 3, team_max: 3, max_teams: 2,
    starts_at: new Date(Date.now() + 3 * 86400e3).toISOString(), place_mode: 'fixed', place_text: 'Манеж' }]);
  let fs = await call('get_game', [fk]);
  for (const n of names.slice(1, 6)) { await as(U[n]); await call('join_game', [fs.game.id]); }
  fs = await call('get_game', [fk]);
  assert.equal(fs.game.status, 'captains');
  await as(U['Рома']); await call('host_kick', [fs.game.id, U['Саша']]);
  fs = await call('get_game', [fk]);
  assert.equal(fs.game.status, 'signup'); assert.equal(fs.game.count_in, 5);
  await as(U['Олег']); await call('join_game', [fs.game.id]);
  fs = await call('get_game', [fk]);
  assert.equal(fs.game.status, 'captains', 'футбол: снова набрали — выборы заново');
  await as(U['Рома']);
  ok('кик после закрытия записи: очередь → выборы заново, иначе запись; название до конца игры; футбол так же');
}

{
  // хост подводит итоги выборов досрочно
  await as(U['Рома']);
  const c = await call('create_game', [{ mode: '5x5', starts_at: new Date(Date.now() + 86400e3).toISOString(),
    max_players: 10, place_mode: 'fixed', place_text: 'Клуб' }]);
  let st = await call('get_game', [c]);
  const id = st.game.id;
  for (const n of names.slice(1, 10)) { await as(U[n]); await call('join_game', [id]); }
  await as(U['Рома']);
  st = await call('get_game', [c]);
  assert.equal(st.game.status, 'captains');
  await fails('host_finish_captains', [id], /никто не проголосовал/);
  await as(U['Дима']); await fails('host_finish_captains', [id], /хост|host/i);
  await call('vote_captains', [id, [U['Артём'], U['Саша']]]);
  await as(U['Илья']); await call('vote_captains', [id, [U['Артём'], U['Саша']]]);
  await as(U['Рома']); await call('host_finish_captains', [id]);
  st = await call('get_game', [c]);
  assert.equal(st.game.status, 'draft', 'итоги досрочно → драфт');
  assert.deepEqual([st.game.captain_a, st.game.captain_b].sort(), [U['Артём'], U['Саша']].sort());
  await fails('host_finish_captains', [id], /закрыто/);
  ok('хост подводит итоги выборов капитанов досрочно');
}

{
  // таблицу игр напрямую видят только хост и участники
  await db.exec(`grant usage on schema public to anon, authenticated; grant select on public.games to anon, authenticated`);
  const visible = async (uid, role = 'authenticated') => {
    await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [uid ?? '']);
    await db.exec(`set role ${role}`);
    try { return (await db.query(`select id from public.games`)).rows.map((r) => r.id); } finally { await db.exec('reset role'); }
  };
  await as(U['Рома']);
  const c = await call('create_game', [{ mode: '5x5', starts_at: new Date(Date.now() + 86400e3).toISOString(),
    max_players: 10, place_mode: 'fixed', place_text: 'Секретный подвал' }]);
  const gid = (await call('get_game', [c])).game.id;
  await as(U['Дима']); await call('join_game', [gid]);
  assert.ok((await visible(U['Рома'])).includes(gid), 'хост видит свою игру');
  assert.ok((await visible(U['Дима'])).includes(gid), 'участник видит игру');
  assert.ok(!(await visible(U['Миша'])).includes(gid), 'посторонний не видит игру');
  assert.equal((await visible(null, 'anon')).length, 0, 'без входа таблица игр закрыта');
  await as(U['Миша']);
  assert.equal((await call('get_game', [c])).game.id, gid, 'по коду приглашения игра открывается');
  ok('таблица игр закрыта от посторонних, по ссылке-приглашению всё работает');
}

{
  // хост снимает бан на повторную запись
  await as(U['Рома']);
  const c = await call('create_game', [{ mode: '5x5', starts_at: new Date(Date.now() + 86400e3).toISOString(),
    max_players: 10, place_mode: 'fixed', place_text: 'Клуб' }]);
  const gid = (await call('get_game', [c])).game.id;
  await as(U['Дима']); await call('join_game', [gid]);
  await as(U['Олег']); await call('join_game', [gid]);
  await as(U['Рома']); await call('host_kick', [gid, U['Дима']]);
  let st = await call('get_game', [c]);
  assert.equal(st.banned.length, 1, 'хост видит исключённого');
  assert.equal(st.banned[0].id, U['Дима']);
  assert.ok(st.banned[0].kicked_at, 'время исключения сохранено');
  await as(U['Олег']); assert.equal((await call('get_game', [c])).banned.length, 0, 'не хост список не видит');
  await fails('host_unban', [gid, U['Дима']], /хост/);
  await as(U['Дима']); await fails('join_game', [gid], /исключил/);
  assert.equal((await call('get_game', [c])).me.unbanned, false);
  await as(U['Рома']);
  await fails('host_unban', [gid, U['Олег']], /не исключён/);
  await call('host_unban', [gid, U['Дима']]);
  st = await call('get_game', [c]);
  assert.equal(st.banned.length, 0, 'после снятия бана список пуст');
  assert.ok(!st.players.some((p) => p.id === U['Дима'] && p.status === 'in'), 'в состав сам не возвращается');
  const notes = await sql(`select kind, user_id, payload from public.notifications where game_id = $1 and kind like 'unbanned%' order by id`, [gid]);
  assert.deepEqual(notes.map((n) => n.kind), ['unbanned', 'unbanned_chat'], 'уведомления в личку и в чат');
  assert.equal(notes[0].user_id, U['Дима']); assert.equal(notes[1].payload.name, 'Дима');
  await as(U['Дима']);
  let me = (await call('get_game', [c])).me;
  assert.equal(me.kicked, false); assert.equal(me.unbanned, true, 'у игрока плашка «запись снова открыта»');
  assert.equal(await call('join_game', [gid]), 'in', 'снова записался');
  me = (await call('get_game', [c])).me;
  assert.equal(me.unbanned, false, 'после записи плашка пропадает');
  await as(U['Рома']); await call('host_kick', [gid, U['Дима']]);
  assert.equal((await call('get_game', [c])).banned.length, 1, 'можно исключить снова');
  ok('хост снимает бан: игрок снова может записаться, уведомления в личку и чат');
}

{
  // статистика матчей из демок
  console.log('Статистика матчей');
  await as(U['Рома']);
  const c = await call('create_game', [{ mode: '5x5', starts_at: new Date(Date.now() + 86400e3).toISOString(),
    max_players: 10, waitlist: true, place_mode: 'fixed', place_text: 'Клуб' }]);
  const gid = (await call('get_game', [c])).game.id;
  const ten = names.slice(0, 10);
  for (const n of ten.slice(1)) { await as(U[n]); await call('join_game', [gid]); }
  await as(U['Олег']); assert.equal(await call('join_game', [gid]), 'wait');
  for (const [i, n] of ten.entries()) await sql(`update participants set team = $1 where game_id = $2 and user_id = $3`, [i < 5 ? 'a' : 'b', gid, U[n]]);
  await sql(`update games set status = 'ready' where id = $1`, [gid]);
  const steam = (i) => String(76561198000000000n + BigInt(i));
  // Демка: команда a демки = первые пятеро (если flip — наоборот), счёт a:b
  const demo = (map, sa, sb, salt = 0, flip = false) => ({
    source: `file:${map}${salt}`, playedAt: new Date(Date.now() - 3600e3 + salt * 60e3).toISOString(), map,
    a: { name: '', score: sa }, b: { name: '', score: sb },
    rounds: Array.from({ length: sa + sb }, (_, i) => ({ w: i % 2 ? 't' : 'ct', by: i < sa ? 'a' : 'b', why: String(7 + (i % 3)), alive: 1 + ((i + salt) % 4) })),
    players: ten.map((n, i) => ({ steam: steam(i), name: 'nick' + i, team: (i < 5) !== flip ? 'a' : 'b',
      t: { r: sa + sb, k: 10 + i + salt, d: 12 - (i % 5), dmg: 1500 + i * 10 }, ct: {}, f: { fast: 3 + i }, w: { ak47: { s: 100, h: 30, hh: 8, d: 900, k: 6, hk: 2 } }, vs: {}, tk: {}, tb: {} })),
  });
  const mapAll = Object.fromEntries(ten.map((n, i) => [steam(i), U[n]]));

  // права
  await as(U['Дима']);
  await fails('attach_demos', [gid, [{ match: null, demo: demo('mirage', 13, 9) }], mapAll], /Нет прав/);
  await as(U['Рома']);
  await fails('host_set_stat_uploader', [gid, U['Олег'], true], /нет в составе/);
  await call('host_set_stat_uploader', [gid, U['Дима'], true]);
  await as(U['Дима']); await fails('host_set_stat_uploader', [gid, U['Артём'], true], /хост/);
  let st = await call('get_game', [c]);
  assert.equal(st.stats.can_upload, true); assert.deepEqual(st.stats.uploaders, [], 'список прав видит только хост');
  await as(U['Рома']); assert.deepEqual((await call('get_game', [c])).stats.uploaders, [U['Дима']]);
  ok('загружать может хост и тот, кому он разрешил; право выдаёт только хост');

  // пачка демок: матчи создаются сами, одна карта дважды, демка с перевёрнутыми командами
  await as(U['Дима']);
  await fails('attach_demos', [gid, [{ match: null, demo: demo('mirage', 13, 9) }], {}], /хотя бы одного/);
  await fails('attach_demos', [gid, [{ match: null, demo: demo('mirage', 13, 9) }], { [steam(0)]: U['Олег'] }], /нет в составе/);
  const res = await call('attach_demos', [gid, [
    { match: null, demo: demo('inferno', 11, 13, 2) },
    { match: null, demo: demo('mirage', 13, 9, 1) },
    { match: null, demo: demo('mirage', 7, 13, 3, true) },
  ], mapAll]);
  assert.deepEqual(res.map((r) => r.n), [1, 2, 3], 'матчи по порядку игры');
  st = await call('get_game', [c]);
  assert.equal(st.game.status, 'live');
  assert.deepEqual(st.matches.map((m) => [m.n, m.map, m.score_a, m.score_b, m.finished]),
    [[1, 'mirage', 13, 9, true], [2, 'inferno', 11, 13, true], [3, 'mirage', 13, 7, true]], 'счёт развёрнут под команды игры');
  assert.equal(st.stats.demos.length, 3);
  const xp = (await sql(`select xp from profiles where id = $1`, [U['Рома']]))[0].xp;
  assert.equal(xp > 0, true, 'опыт за созданные матчи начислен');
  ok('пачка демок создаёт матчи со счётом и победителем, одна карта дважды — разные матчи');

  // повтор той же демки
  await fails('attach_demos', [gid, [{ match: null, demo: { ...demo('mirage', 13, 9, 1), source: 'file:renamed' } }], mapAll], /прикреплена к матчу номер 1/);
  ok('повтор демки узнаём по содержимому: ошибка с номером матча');

  // матч, записанный вручную: идущий нельзя, другой счёт и карта — по выбору
  await as(U['Рома']);
  const m4 = await call('host_add_match', [gid, 'nuke']);
  await as(U['Дима']);
  await fails('attach_demos', [gid, [{ match: m4, demo: demo('nuke', 13, 4, 4) }], mapAll], /заверши матч/);
  await as(U['Рома']); await call('host_set_score', [m4, 13, 5]); await call('host_finish_match', [m4]);
  const before = (await sql(`select xp from profiles where id = $1`, [U['Макс']]))[0].xp;
  await as(U['Дима']);
  await fails('attach_demos', [gid, [{ match: m4, demo: demo('ancient', 5, 13, 4) }], mapAll], /другая карта/);
  await fails('attach_demos', [gid, [{ match: m4, demo: demo('nuke', 5, 13, 4) }], mapAll], /Счёт в демке другой/);
  await call('attach_demos', [gid, [{ match: m4, demo: demo('nuke', 5, 13, 4), score: 'demo' }], mapAll]);
  st = await call('get_game', [c]);
  const mm = st.matches.find((m) => m.id === m4);
  assert.deepEqual([mm.score_a, mm.score_b], [5, 13], 'счёт исправлен по демке');
  const after = (await sql(`select xp from profiles where id = $1`, [U['Макс']]))[0].xp;
  assert.notEqual(after, before, 'опыт пересчитан');
  ok('демка к матчу хоста: только после завершения, счёт по демке с пересчётом опыта');

  // удаление: загрузивший и хост, другой назначенный — нет
  await as(U['Рома']); await call('host_set_stat_uploader', [gid, U['Артём'], true]);
  await as(U['Артём']); await fails('delete_match_demo', [m4], /загрузил/);
  await fails('attach_demos', [gid, [{ match: m4, demo: demo('nuke', 5, 13, 5), score: 'keep' }], mapAll], /Заменить/);
  await as(U['Дима']); await call('delete_match_demo', [m4]);
  await as(U['Рома']); await call('host_set_stat_uploader', [gid, U['Артём'], false]);
  await as(U['Артём']); await fails('attach_demos', [gid, [{ match: m4, demo: demo('nuke', 5, 13, 5) }], mapAll], /Нет прав/);
  ok('удалить демку может загрузивший и хост; право можно забрать');

  // просмотр: состав и хост — да, лист ожидания и посторонние — нет
  await as(U['Олег']); await fails('get_game_stats', [gid], /только те, кто играл/);
  assert.deepEqual((await call('get_game', [c])).stats.demos, []);
  await as(U['Миша']); await fails('get_game_stats', [gid], /только те, кто играл/);
  await as(U['Паша']);
  const gs = await call('get_game_stats', [gid]);
  assert.equal(gs.matches.length, 3); assert.equal(gs.canUpload, false);
  assert.equal(gs.matches[2].players.find((p) => p.steam === steam(0)).team, 'a', 'перевёрнутая демка развёрнута под команды игры');
  assert.equal(gs.matches[2].players.find((p) => p.steam === steam(0)).user, U['Рома']);
  assert.ok(gs.people[U['Рома']].name);
  ok('статистику видят только состав и хост');

  // связки Steam запоминаются и подставляются в следующей игре
  await as(U['Рома']);
  const c2 = await call('create_game', [{ mode: '5x5', starts_at: new Date(Date.now() + 86400e3).toISOString(),
    max_players: 10, place_mode: 'fixed', place_text: 'Клуб' }]);
  const g2 = (await call('get_game', [c2])).game.id;
  await as(U['Дима']); await call('join_game', [g2]);
  await as(U['Рома']);
  const links = await call('get_steam_links', [g2, [steam(0), steam(1), steam(2)]]);
  assert.deepEqual(links.links, { [steam(0)]: U['Рома'], [steam(1)]: U['Дима'] }, 'подставляем только людей этого состава');
  assert.equal(links.known, 3);
  await as(U['Дима']); await fails('get_steam_links', [g2, [steam(0)]], /Нет прав/);
  await as(U['Дима']);
  await call('set_demo_mapping', [res[0].match, { [steam(9)]: null }]);
  const gs2 = await call('get_game_stats', [gid]);
  assert.equal(gs2.matches[0].players.find((p) => p.steam === steam(9)).user, null, 'связку матча можно поправить');
  ok('связка Steam → человек запоминается, в новой игре подставляются только люди из состава');

  // мой прогресс — только свои данные
  await as(U['Паша']);
  const pr = await call('get_my_progress', []);
  assert.equal(pr.length, 1); assert.equal(pr[0].code, c); assert.equal(pr[0].matches.length, 2, 'матч, где связку убрали, не считается');
  assert.ok(pr[0].matches.every((m) => m.p.steam === steam(9)), 'только свои строки');
  await as(U['Миша']); assert.deepEqual(await call('get_my_progress', []), []);
  ok('«Мой прогресс» отдаёт только свои строки');
}

console.log('\nВсе проверки пройдены');
