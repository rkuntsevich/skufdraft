// Числа одного матча из демки. Нули не храним: нет ключа — значит 0.
export type Counters = Record<string, number>;

/** s — выстрелы, h — попадания, hh — в голову, d — урон, k — убийства, hk — из них в голову */
export interface WeaponStat { s: number; h: number; hh: number; d: number; k: number; hk: number }

export interface DemoPlayer {
  steam: string; name: string; team: 'a' | 'b';
  /** Счётчики по сторонам: r раунды, k d a hs dmg kast surv, ok/od первые убийства/смерти, tk/td размены,
   *  m2–m5 мультикиллы, cl клатч-ситуации, c1–c5 выигранные клатчи, fl/flt ослеплено врагов/секунд, fa, ud,
   *  gr гранаты, fb флешки, sh/hit/hh выстрелы/попадания/в голову, fs/fh первые выстрелы/попадания ими */
  t: Counters; ct: Counters;
  /** Матч без демки: те же счётчики за весь матч, стороны неизвестны (t и ct пустые) */
  x?: Counters;
  /** Курьёзы: td tk урон/убийства своих, tbn tbt ослеплено своих/секунд, sb себя, fast самая быстрая смерть,
   *  kn zs ns wb sm bk nk виды убийств, far дальность, sui bomb fall selfd, pl df бомба, mvp cash */
  f: Counters;
  w: Record<string, WeaponStat>;
  /** steam → убил раз / убил своего раз / ослепил своего секунд */
  vs: Record<string, number>; tk: Record<string, number>; tb: Record<string, number>;
}
/** w — сторона, by — команда, why — чем закончился, alive — сколько осталось в живых у победителя */
export interface RoundInfo { w: 't' | 'ct'; by: 'a' | 'b'; why: string; alive: number }
export interface DemoMatch {
  source: string; playedAt: string; map: string;
  a: { name: string; score: number }; b: { name: string; score: number };
  rounds: RoundInfo[]; players: DemoPlayer[];
}
