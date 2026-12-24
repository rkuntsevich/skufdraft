// Разбор .har со страницы матча Cybershoke: ножевой раунд, перепутанная команда, KAST, дуэли.
// Запуск: npm run test:stats
import assert from 'node:assert/strict';
import { parseHar } from '../src/lib/cybershokeStats.ts';

const P = (id, team) => ({ id, name: id, team });
const kill = (killer, victim, s, weapon = 'AK-47', hs = false) => ({ time: `00:00:${String(s).padStart(2, '0')}`, tick: s * 64, killer: P(killer), victim: P(victim), weapon, hs });
const round = (winner, reason, kills) => ({ winner, reason, start_time: '00:00:00', kills });
// d по ошибке числится в team_2, хотя все бои у него против a и b.
const team = { a: 'team_2', b: 'team_2', d: 'team_2', c: 'team_3' };
const line = (id, k, d, dmg, kast) => ({ id, k, d, a: 0, hs_kills: 0, total_damage: dmg, kast, shots_fired: 10, hits: 5, hg_head: '2 (40%)', damage_per_k: 50, team_damage: 0 });
const data = (timeline, a = 2, b = 1) => ({
  id_lobby: 777, match_settings: { map_name: 'de_nuke' }, players: {},
  match_stats: { unixtime_start: 1700000000, base: { team_2: { score: a }, team_3: { score: b } } },
  match_more_stats: { maps: { 1: { stats: {
    tick_rate: 64, teams: { team_2: { name: 'A' }, team_3: { name: 'B' } }, rounds: { timeline }, scoreboard: { team_2: { list: [] }, team_3: { list: [] } },
    players: Object.fromEntries(Object.entries(team).map(([id, t]) => [id, { ...P(id, t), rounds_played: timeline.length }])),
    analytics: { list: [line('a', 3, 1, 300, 100), line('b', 1, 2, 100, 50), line('c', 2, 2, 200, 75), line('d', 1, 2, 90, 50)] },
  } } } },
});
const har = (d, url = 'https://cybershoke.net/api/api/v1/custom-matches/lobbys/info') =>
  JSON.stringify({ log: { entries: [{ request: { url }, response: { content: { text: JSON.stringify({ data: d }) } } }] } });

const timeline = [
  round('team_2', 8, [kill('a', 'c', 5, 'Knife'), kill('b', 'd', 6, 'Knife')]),
  round('team_2', 8, [kill('a', 'c', 10), kill('d', 'a', 12), kill('b', 'd', 14)]),   // b разменял a
  round('team_3', 9, [kill('c', 'b', 20), kill('c', 'a', 30, 'P2000')]),
  round('team_2', 7, [kill('a', 'd', 9, 'AWP', true), kill('a', 'c', 40)]),
];
const m = parseHar(har(data(timeline)));
const p = Object.fromEntries(m.players.map((x) => [x.steam, x]));

assert.deepEqual([m.source, m.map, m.a.score, m.b.score, m.rounds.length], ['cybershoke:777', 'nuke', 2, 1, 3], 'ножевой раунд не считается');
assert.deepEqual(m.rounds.map((r) => r.w + r.by + r.alive), ['cta1', 'tb2', 'cta2']);
assert.deepEqual([p.a.team, p.b.team, p.c.team, p.d.team], ['a', 'a', 'b', 'b'], 'd возвращён в свою команду');
assert.deepEqual(p.a.vs, { c: 2, d: 1 });
assert.equal(p.a.f.kn, undefined, 'ножи из ножевого раунда не в счёт');
assert.deepEqual([p.a.x.r, p.a.x.ok, p.a.x.m2, p.a.x.td, p.b.x.tk, p.a.w.awp.hk], [3, 2, 1, 1, 1, 1]);
assert.deepEqual([p.b.x.cl, p.b.x.c1, p.c.w.usp_p2000.k, p.a.f.fast], [1, 1, 1, 12]);
assert.deepEqual([p.a.t, p.a.ct], [{}, {}], 'стороны неизвестны');

assert.throws(() => parseHar('не json'), /нет статистики/);
assert.throws(() => parseHar(har(data(timeline), 'https://example.com/lobbys/info')), /нет статистики/);
assert.throws(() => parseHar(har(data(timeline, 9, 9))), /не сходится/);
console.log('Разбор .har: все проверки пройдены');
