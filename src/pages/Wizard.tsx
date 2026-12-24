import { useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useSession, useToast } from '../lib/session';
import { Radio, Segments, Toggle } from '../ui/kit';
import { IconBack, IconCheck, IconClose, IconMinus, IconPlus, IconShare, IconSend } from '../ui/icons';
import { copyText, inviteUrl, shareOrCopy } from '../lib/util';
import { footballLayout, modeLabel } from '@shared/domain.ts';
import type { Sport } from '@shared/types.ts';
import { $t, getLang, locale } from '@shared/i18n.ts';

interface Draft {
  sport: Sport;
  mode: '5x5' | '2x2';
  // футбол
  flex: boolean;
  tmin: number;
  tmax: number;
  teams: number;
  goals: boolean;
  day: string;            // YYYY-MM-DD (местное)
  time: string;           // HH:MM
  customTime: boolean;
  hours: number;
  max: number;
  waitlist: boolean;
  placeMode: 'fixed' | 'vote';
  placeText: string;
  placeHint: string;
  options: string[];
  multi: boolean;
  deadline: string;       // YYYY-MM-DDTHH:MM (местное)
}

const KEY = 'draft-wizard-2';
const FB_SIZES = [5, 6, 7, 8, 11];
const TIMES = ['18:00', '19:00', '20:00', '21:00', '22:00', '23:00', '00:00'];
const MONTHS = [$t('Январь'), $t('Февраль'), $t('Март'), $t('Апрель'), $t('Май'), $t('Июнь'), $t('Июль'), $t('Август'), $t('Сентябрь'), $t('Октябрь'), $t('Ноябрь'), $t('Декабрь')];
const MONTHS_GEN = [$t('января'), $t('февраля'), $t('марта'), $t('апреля'), $t('мая'), $t('июня'), $t('июля'), $t('августа'), $t('сентября'), $t('октября'), $t('ноября'), $t('декабря')];
const WD = [$t('вс'), $t('пн'), $t('вт'), $t('ср'), $t('чт'), $t('пт'), $t('сб')];

const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseDay = (s: string) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };

function nextFriday() {
  const d = new Date();
  d.setDate(d.getDate() + ((5 - d.getDay() + 7) % 7 || 7));
  return ymd(d);
}

function startsAt(dr: Draft) {
  const [h, m] = dr.time.split(':').map(Number);
  const d = parseDay(dr.day);
  if (h < 6) d.setDate(d.getDate() + 1); // «00:00» в пятницу — это ночь на субботу
  d.setHours(h, m, 0, 0);
  return d;
}

function defaultDeadline(dr: Draft) {
  const s = startsAt(dr);
  const d = new Date(s);
  d.setDate(d.getDate() - 1);
  d.setHours(23, 59, 0, 0);
  const latest = new Date(s.getTime() - 2 * 3600e3);
  const pick = d > new Date() ? d : latest;
  return `${ymd(pick)}T${pad(pick.getHours())}:${pad(pick.getMinutes())}`;
}

function initial(): Draft {
  try {
    const saved = sessionStorage.getItem(KEY);
    if (saved) return JSON.parse(saved);
  } catch { /* ignore */ }
  const d: Draft = {
    sport: 'cs2', flex: true, tmin: 5, tmax: 6, teams: 3, goals: false,
    mode: '5x5', day: nextFriday(), time: '21:00', customTime: false, hours: 3, max: 10, waitlist: true,
    placeMode: 'vote', placeText: '', placeHint: '', options: ['', ''], multi: true, deadline: '',
  };
  d.deadline = defaultDeadline(d);
  return d;
}

export function Wizard() {
  const { uid, be, refreshProfile } = useSession();
  const toast = useToast();
  const nav = useNavigate();
  const [step, setStep] = useState(1);
  const [dr, setDr] = useState<Draft>(initial);
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<string | null>(null);

  useEffect(() => { try { sessionStorage.setItem(KEY, JSON.stringify(dr)); } catch { /* ignore */ } }, [dr]);
  useEffect(() => { window.scrollTo(0, 0); }, [step]);

  const set = (p: Partial<Draft>) => setDr((d) => ({ ...d, ...p }));
  const start = useMemo(() => startsAt(dr), [dr]);
  const end = new Date(start.getTime() + dr.hours * 3600e3);
  const when = `${WD[start.getDay()]}, ${start.getDate()} ${MONTHS_GEN[start.getMonth()]} · ${dr.time}`;
  const opts = dr.options.map((o) => o.trim()).filter(Boolean);
  const fb = dr.sport === 'football';
  const fbMin = dr.flex ? dr.tmin : dr.tmax;
  const fbMax = dr.tmax * dr.teams;
  const maxPlayers = fb ? fbMax : dr.max;
  const sportName = fb ? $t('Футбол') : 'CS2';
  const modeText = fb
    ? modeLabel({ discipline: 'football', mode: 'football', team_min: fbMin, team_max: dr.tmax, max_teams: dr.teams, flex: dr.flex })
    : dr.mode === '5x5' ? '5×5' : '2×2';

  if (!uid) return <Navigate to="/login?next=/new" replace />;

  const problem =
    step === 2 && start <= new Date() ? $t('Это время уже прошло') :
    step === 4 && dr.placeMode === 'fixed' && !dr.placeText.trim() ? $t('Укажи клуб или адрес') :
    step === 4 && dr.placeMode === 'vote' && opts.length < 2 ? $t('Нужно минимум два варианта') :
    step === 4 && dr.placeMode === 'vote' && new Date(dr.deadline) >= start ? $t('Голосование должно закончиться до игры') :
    null;

  async function create() {
    setBusy(true);
    try {
      const code = await be.rpc<string>('create_game', {
        p: {
          discipline: dr.sport, mode: dr.mode, flex: dr.flex, team_min: fbMin, team_max: dr.tmax, max_teams: dr.teams,
          count_goals: dr.goals,
          starts_at: start.toISOString(), tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
          duration_min: dr.hours * 60, max_players: maxPlayers, waitlist: dr.waitlist,
          place_mode: dr.placeMode, place_text: dr.placeText, place_hint: dr.placeHint,
          place_options: opts, place_multi: dr.multi,
          place_deadline: dr.placeMode === 'vote' ? new Date(dr.deadline).toISOString() : null,
        },
      });
      // Игра на языке хоста: на нём придут сообщения бота и откроется ссылка-приглашение.
      await be.rpc('host_set_lang', { p_code: code, p_lang: getLang() }).catch(() => undefined);
      sessionStorage.removeItem(KEY);
      setCreated(code);
      void refreshProfile();
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), true);
    } finally {
      setBusy(false);
    }
  }

  if (created) return <Created code={created} when={when} sport={dr.sport} onOpen={() => nav(`/g/${created}`)} />;

  return (
    <div className="page">
      <div className="col" style={{ gap: 12 }}>
        <div className="row between" style={{ minHeight: 44 }}>
          {step === 1
            ? <Link to="/" className="icon-btn" aria-label={$t('Назад')}><IconBack /></Link>
            : <button className="icon-btn" aria-label={$t('Назад')} onClick={() => setStep(step - 1)}><IconBack /></button>}
          <span className="kicker">{step === 5 ? $t('Предпросмотр') : step === 1 ? $t('Новая игра') : $t('Новая игра · {0}', [sportName])}</span>
          <span className="kicker" style={{ width: 44, textAlign: 'right' }}>{step}/5</span>
        </div>
        <Segments total={5} done={step} />
      </div>

      {step === 1 && (
        <>
          <h1 className="display d-xl">{$t('ВО ЧТО')}<br />{$t('ИГРАЕМ?')}</h1>
          <div className="grid2" style={{ gap: 8 }}>
            {([['cs2', 'CS2', 'Counter-Strike 2'], ['football', $t('ФУТБОЛ'), $t('мини-футбол')]] as const).map(([id, name, sub]) => (
              <button key={id} className={`option${dr.sport === id ? ' on' : ''}`} aria-pressed={dr.sport === id}
                style={{ minHeight: 88, borderRadius: 20, ...(dr.sport === id ? { background: 'var(--lime)' } : {}) }}
                onClick={() => set({ sport: id })}>
                <span className="col grow" style={{ gap: 4 }}>
                  <span className="u9" style={{ fontSize: id === 'cs2' ? 30 : 22, lineHeight: 1, letterSpacing: '-0.04em' }}>{name}</span>
                  <span className="xs b" style={{ fontWeight: 600 }}>{sub}</span>
                </span>
              </button>
            ))}
          </div>
          <div className="grid2" style={{ gap: 8 }}>
            {['Dota 2', 'Valorant'].map((x) => (
              <div key={x} className="col center" style={{ minHeight: 52, border: '2px dashed #ABABA7', borderRadius: 16, justifyContent: 'center', gap: 0, color: '#5E5E5E' }}>
                <span className="u" style={{ fontSize: 12 }}>{x}</span><span className="xs b" style={{ fontWeight: 600 }}>{$t('скоро')}</span>
              </div>
            ))}
          </div>
          {!fb ? (
            <div className="col">
              <div className="section-title"><span>{$t('Режим')}</span></div>
              {([['5x5', $t('Соревновательный'), $t('Две команды по пять, драфт капитанов'), 10], ['2x2', $t('Напарники'), $t('Две команды по двое'), 4]] as const).map(([id, name, sub, max]) => (
                <button key={id} className={`option${dr.mode === id ? ' on' : ''}`} onClick={() => set({ mode: id, max })}>
                  <Radio on={dr.mode === id} />
                  <span className="col grow" style={{ gap: 0 }}><span className="b" style={{ fontSize: 16 }}>{name}</span><span className="xs muted">{sub}</span></span>
                  <span className="u9" style={{ fontSize: 18 }}>{id === '5x5' ? '5×5' : '2×2'}</span>
                </button>
              ))}
            </div>
          ) : (
            <FootballSetup dr={dr} set={set} />
          )}
        </>
      )}

      {step === 2 && (
        <>
          <h1 className="display d-xl">{$t('КОГДА?')}</h1>
          <Calendar value={dr.day} onChange={(day) => set({ day, deadline: defaultDeadline({ ...dr, day }) })} />
          <div className="col">
            <div className="section-title"><span>{$t('Начало')}</span></div>
            <div className="grid4">
              {TIMES.map((t) => (
                <button key={t} className="btn-plain" style={{ minHeight: 44, padding: 0, fontFamily: 'var(--display)', ...(t === dr.time && !dr.customTime ? { background: 'var(--ink)', color: 'var(--lime)' } : { borderColor: 'var(--line)' }) }}
                  onClick={() => set({ time: t, customTime: false, deadline: defaultDeadline({ ...dr, time: t }) })}>{t}</button>
              ))}
              <button className="btn-plain" style={{ minHeight: 44, padding: 0, ...(dr.customTime ? { background: 'var(--ink)', color: 'var(--lime)' } : { borderColor: 'var(--line)' }) }}
                onClick={() => set({ customTime: true })}>{$t('Другое')}</button>
            </div>
            {dr.customTime && (
              <div className="field">
                <label htmlFor="time">{$t('Своё время')}</label>
                <input id="time" type="time" className="input" value={dr.time} onChange={(e) => e.target.value && set({ time: e.target.value })} />
              </div>
            )}
          </div>
        </>
      )}

      {step === 3 && (
        <>
          <h1 className="display d-xl">{$t('НАДОЛГО')}<br />{$t('И СКОЛЬКО?')}</h1>
          <div className="col">
            <div className="section-title"><span>{$t('Продолжительность')}</span><span className="b" style={{ color: 'var(--ink)' }}>{dr.time} – {pad(end.getHours())}:{pad(end.getMinutes())}</span></div>
            <div className="grid3" style={{ gap: 8 }}>
              {[1, 2, 3, 4, 5, 6].map((h) => (
                <button key={h} className="btn-plain" style={{ minHeight: 52, fontFamily: 'var(--display)', fontSize: 15, ...(h === dr.hours ? { background: 'var(--ink)', color: 'var(--lime)' } : { borderColor: 'var(--line)' }) }}
                  onClick={() => set({ hours: h })}>{h} {$t('ч')}</button>
              ))}
            </div>
          </div>
          <div className="col">
            <div className="section-title"><span>{$t('Максимум игроков')}</span></div>
            {fb ? (
              <div className="box row between">
                <span className="col" style={{ gap: 0 }}>
                  <span className="b" style={{ fontSize: 16 }}>{dr.teams} {$t('команды по')} {dr.tmax}</span>
                  <span className="xs muted">{dr.flex ? $t('игра состоится от {0} человек', [fbMin * 2]) : $t('запись закроется, когда наберётся состав')}</span>
                </span>
                <span className="u9" style={{ fontSize: 48, lineHeight: 1, letterSpacing: '-0.04em' }}>{fbMax}</span>
              </div>
            ) : (
              <div className="box row between">
                <button className="icon-btn" style={{ width: 56, height: 56, background: 'var(--bg)' }} aria-label={$t('Меньше игроков')} onClick={() => set({ max: Math.max(2, dr.max - 2) })}><IconMinus /></button>
                <div className="col center" style={{ gap: 0 }}>
                  <span className="u9" style={{ fontSize: 64, lineHeight: 1, letterSpacing: '-0.04em' }}>{dr.max}</span>
                  <span className="small muted b" style={{ fontWeight: 600 }}>{$t('две команды по')} {dr.max / 2}</span>
                </div>
                <button className="icon-btn" style={{ width: 56, height: 56, background: 'var(--lime)' }} aria-label={$t('Больше игроков')} onClick={() => set({ max: Math.min(20, dr.max + 2) })}><IconPlus /></button>
              </div>
            )}
            <Toggle on={dr.waitlist} onChange={(waitlist) => set({ waitlist })} title={$t('Лист ожидания')} sub={$t('Кто не влез — встанет в очередь на замену')} />
            {fb && <div className="xs muted">{$t('Запись закроется сама за 2 часа до игры, когда наберётся максимум, или когда ты закроешь её вручную.')}</div>}
          </div>
        </>
      )}

      {step === 4 && (
        <>
          <h1 className="display d-xl">{$t('ГДЕ?')}</h1>
          <div className="seg-switch">
            <button className={dr.placeMode === 'fixed' ? 'on' : ''} onClick={() => set({ placeMode: 'fixed' })}>{$t('Конкретное место')}</button>
            <button className={dr.placeMode === 'vote' ? 'on' : ''} onClick={() => set({ placeMode: 'vote' })}>{$t('Голосование')}</button>
          </div>
          {dr.placeMode === 'fixed' ? (
            <div className="col">
              <div className="field">
                <label htmlFor="place">{$t('Клуб или адрес')}</label>
                <input id="place" className="input" placeholder={$t('Клуб «Бункер»')} value={dr.placeText} onChange={(e) => set({ placeText: e.target.value })} />
              </div>
              <div className="field">
                <label htmlFor="hint">{$t('Как найти (необязательно)')}</label>
                <input id="hint" className="input soft" placeholder={$t('вход со двора, 2 этаж')} value={dr.placeHint} onChange={(e) => set({ placeHint: e.target.value })} />
              </div>
              <p className="small muted" style={{ margin: 0 }}>{$t('Игроки сразу увидят место в приглашении и в событии календаря.')}</p>
            </div>
          ) : (
            <div className="col" style={{ gap: 8 }}>
              <div className="section-title"><span>{$t('Варианты')}</span><span>{$t('минимум 2')}</span></div>
              {dr.options.map((o, i) => (
                <div key={i} className="row" style={{ gap: 8 }}>
                  <span className="u9" style={{ width: 26, fontSize: 13 }}>{pad(i + 1)}</span>
                  <input className="input" style={{ minHeight: 48, borderRadius: 14 }} aria-label={$t('Вариант {0}', [i + 1])} placeholder={$t('Название клуба')}
                    value={o} onChange={(e) => set({ options: dr.options.map((x, j) => (j === i ? e.target.value : x)) })} />
                  <button className="icon-btn ghost" aria-label={$t('Удалить вариант {0}', [i + 1])} disabled={dr.options.length <= 2}
                    onClick={() => set({ options: dr.options.filter((_, j) => j !== i) })}><IconClose size={16} /></button>
                </div>
              ))}
              {dr.options.length < 6 && (
                <button className="btn-plain" style={{ borderStyle: 'dashed', margin: '0 52px 0 34px' }} onClick={() => set({ options: [...dr.options, ''] })}>{$t('+ Добавить вариант')}</button>
              )}
              <Toggle on={dr.multi} onChange={(multi) => set({ multi })} title={$t('Несколько вариантов сразу')} sub={$t('Игрок может отметить все клубы, куда ему удобно')} />
              <div className="field" style={{ borderTop: '1px solid var(--line)', paddingTop: 10 }}>
                <label htmlFor="dl">{$t('Голосование до')}</label>
                <input id="dl" type="datetime-local" className="input" value={dr.deadline} onChange={(e) => set({ deadline: e.target.value })} />
                <span className="xs muted">{$t('Если будет ничья — место выберешь ты.')}</span>
              </div>
            </div>
          )}
        </>
      )}

      {step === 5 && (
        <>
          <div className="dark col" style={{ gap: 12 }}>
            <div className="row between" style={{ alignItems: 'flex-start' }}>
              <span className="u9" style={{ fontSize: fb ? 46 : 76, lineHeight: 0.8, letterSpacing: '-0.06em', color: 'var(--lime)' }}>{fb ? $t('ФУТБОЛ') : 'CS2'}</span>
              <span className="u" style={{ fontSize: 13, textAlign: 'right', lineHeight: 1.35 }}>
                {WD[start.getDay()].toUpperCase()} {pad(start.getDate())}.{pad(start.getMonth() + 1)}<br />
                {dr.time}–{pad(end.getHours())}:{pad(end.getMinutes())}<br />{modeText}
              </span>
            </div>
            <span className="small muted">{fb ? $t('{0} · до {1} команд{2}', [dr.flex ? $t('Гибкий состав') : $t('Строгий состав'), dr.teams, dr.goals ? $t(' · считаем голы') : '']) : $t('{0} · драфт капитанов', [dr.mode === '5x5' ? $t('Соревновательный режим') : $t('Напарники')])}</span>
          </div>
          <div className="box p0">
            {[
              [$t('ДИСЦИПЛИНА'), `${sportName} · ${modeText}`, 1],
              [$t('КОГДА'), $t('{0}, {1} ч', [when, dr.hours]), 2],
              [$t('ИГРОКИ'), $t('до {0}{1}', [maxPlayers, dr.waitlist ? $t(' · лист ожидания') : '']), 3],
            ].map(([k, v, s]) => (
              <div key={k as string} className="list-row tall" style={{ borderColor: 'var(--line-2)' }}>
                <span className="label" style={{ width: 96 }}>{k}</span>
                <span className="b grow" style={{ fontSize: 15 }}>{v}</span>
                <button className="btn-text" style={{ textDecoration: 'none', fontSize: 13 }} onClick={() => setStep(s as number)}>{$t('Изменить')}</button>
              </div>
            ))}
            <div className="list-row" style={{ alignItems: 'flex-start', padding: '14px 0' }}>
              <span className="label" style={{ width: 96, paddingTop: 2 }}>{$t('МЕСТО')}</span>
              <span className="col grow" style={{ gap: 4 }}>
                {dr.placeMode === 'fixed' ? (
                  <><span className="b" style={{ fontSize: 15 }}>{dr.placeText}</span>{dr.placeHint && <span className="small muted">{dr.placeHint}</span>}</>
                ) : (
                  <>
                    <span className="b" style={{ fontSize: 15 }}>{$t('Голосование до')} {new Date(dr.deadline).toLocaleString(locale(), { weekday: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                    <span className="small muted">{opts.join(' · ')}{dr.multi ? $t(' · можно несколько') : ''}</span>
                  </>
                )}
              </span>
              <button className="btn-text" style={{ textDecoration: 'none', fontSize: 13, minHeight: 0, paddingTop: 2 }} onClick={() => setStep(4)}>{$t('Изменить')}</button>
            </div>
          </div>
          <div className="dashed">{$t('Ты как хост сразу в составе. Ссылку на запись получишь после создания.')}</div>
        </>
      )}

      <div className="col push" style={{ gap: 8 }}>
        {problem && <div className="small b center" style={{ color: 'var(--danger)' }}>{problem}</div>}
        {step < 5 ? (
          <button className="btn btn-ink" disabled={!!problem} onClick={() => setStep(step + 1)}>
            {step === 4 ? $t('К предпросмотру') : $t('Далее')}
          </button>
        ) : (
          <button className="btn btn-lime btn-big" disabled={busy} onClick={create}>
            {$t('Создать игру')}
          </button>
        )}
      </div>
    </div>
  );
}

function Calendar({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const sel = parseDay(value);
  const [cursor, setCursor] = useState(new Date(sel.getFullYear(), sel.getMonth(), 1));
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const first = new Date(cursor);
  const offset = (first.getDay() + 6) % 7;
  const daysIn = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0).getDate();
  const cells: (Date | null)[] = [...Array(offset).fill(null), ...Array.from({ length: daysIn }, (_, i) => new Date(cursor.getFullYear(), cursor.getMonth(), i + 1))];
  while (cells.length % 7) cells.push(null);
  const canPrev = cursor > new Date(today.getFullYear(), today.getMonth(), 1);

  return (
    <div className="box" style={{ padding: 14 }}>
      <div className="row between" style={{ marginBottom: 10 }}>
        <button className="icon-btn" style={{ width: 40, height: 40, border: 0, background: '#F0F0EE' }} aria-label={$t('Предыдущий месяц')} disabled={!canPrev}
          onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1))}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>
        </button>
        <span className="u" style={{ fontSize: 15 }}>{MONTHS[cursor.getMonth()].toUpperCase()} {cursor.getFullYear()}</span>
        <button className="icon-btn" style={{ width: 40, height: 40, border: 0, background: '#F0F0EE' }} aria-label={$t('Следующий месяц')}
          onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1))}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
        </button>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 2, textAlign: 'center' }}>
        {[$t('ПН'), $t('ВТ'), $t('СР'), $t('ЧТ'), $t('ПТ'), $t('СБ'), $t('ВС')].map((d) => <span key={d} className="xs b muted" style={{ paddingBottom: 4 }}>{d}</span>)}
        {cells.map((d, i) => {
          if (!d) return <span key={i} />;
          const past = d < today;
          const on = ymd(d) === value;
          return (
            <button key={i} disabled={past} onClick={() => onChange(ymd(d))} aria-pressed={on}
              style={{ height: 40, border: 0, borderRadius: 20, padding: 0, fontSize: 14,
                       fontWeight: on || +d === +today ? 800 : 500, background: on ? 'var(--lime)' : 'transparent',
                       color: past ? '#A6A6A2' : 'var(--ink)', boxShadow: on ? 'inset 0 0 0 2px var(--ink)' : 'none' }}>
              {d.getDate()}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Created({ code, when, sport, onOpen }: { code: string; when: string; sport: Sport; onOpen: () => void }) {
  const toast = useToast();
  const url = inviteUrl(code, getLang());
  const text = sport === 'football' ? $t('Собираю футбол — {0}. Записывайся:', [when]) : $t('Собираю катку CS2 — {0}. Записывайся:', [when]);
  return (
    <div className="page">
      <div className="row" style={{ gap: 12, paddingTop: 6 }}>
        <span style={{ width: 48, height: 48, borderRadius: '50%', background: 'var(--lime)', border: '3px solid var(--ink)', display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}>
          <IconCheck size={22} />
        </span>
        <div>
          <h1 className="display d-m">{$t('ИГРА СОЗДАНА')}</h1>
          <div className="small b muted" style={{ marginTop: 4 }}>{when}</div>
        </div>
      </div>
      <p className="lede">{$t('Отправь ссылку друзьям в чат. Каждый зайдёт, отметится и проголосует.')}</p>
      <div className="row between box" style={{ padding: '6px 6px 6px 18px', borderRadius: 28 }}>
        <span className="small b nowrap">{url.replace(/^https?:\/\//, '')}</span>
        <button className="btn-plain filled" style={{ minHeight: 40 }} onClick={async () => { await copyText(url); toast($t('Ссылка скопирована')); }}>{$t('Копировать')}</button>
      </div>
      <button className="btn btn-lime btn-big" style={{ fontSize: 15 }} onClick={async () => {
        const r = await shareOrCopy(url, text);
        if (r === 'copied') toast($t('Приглашение скопировано — вставь в чат'));
      }}><IconShare size={20} /> {$t('Поделиться приглашением')}</button>
      <Link to={`/g/${code}/host/telegram`} className="alert white">
        <IconSend size={22} />
        <span className="col grow" style={{ gap: 0 }}><span className="b">{$t('Подключить Telegram-чат')}</span><span className="xs muted">{$t('бот сам напомнит и позовёт голосовать')}</span></span>
      </Link>
      <button className="btn btn-ink push" onClick={onOpen}>{$t('Открыть игру')}</button>
    </div>
  );
}

function Stepper({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <div className="col" style={{ gap: 6 }}>
      <span className="small b">{label}</span>
      <div className="row between" style={{ padding: 4, border: '2px solid var(--ink)', borderRadius: 999, background: 'var(--white)' }}>
        <button className="icon-btn" style={{ width: 40, height: 40, border: 0, background: 'var(--bg)' }} aria-label={$t('{0}: меньше', [label])} disabled={value <= min} onClick={() => onChange(value - 1)}><IconMinus size={16} /></button>
        <span className="u9" style={{ fontSize: 20 }}>{value}</span>
        <button className="icon-btn" style={{ width: 40, height: 40, border: 0, background: 'var(--bg)' }} aria-label={$t('{0}: больше', [label])} disabled={value >= max} onClick={() => onChange(value + 1)}><IconPlus size={16} /></button>
      </div>
    </div>
  );
}

// Футбол: гибкий состав (от/до в команде, до N команд) или строгий формат.
function FootballSetup({ dr, set }: { dr: Draft; set: (p: Partial<Draft>) => void }) {
  const min = dr.flex ? dr.tmin : dr.tmax;
  const rows: { from: number; to: number; label: string; note: string }[] = [];
  for (let n = min * 2; n <= dr.tmax * dr.teams; n++) {
    const l = footballLayout(n, min, dr.tmax, dr.teams);
    if (!l) continue;
    const label = Array(l.teams).fill(l.size).join(' × ');
    const note = l.subs ? `+${l.subs} ${l.subs === 1 ? $t('замена') : l.subs < 5 ? $t('замены') : $t('замен')}` : l.teams > 2 ? $t('{0} команды', [l.teams]) : '';
    const last = rows[rows.length - 1];
    // Подряд идущие «тот же состав, растут замены» схлопываем в одну строку: 16–17 → 5×5×5 +1–2
    if (last && last.label === label && l.subs > 0 && last.to === n - 1 && last.note.startsWith('+')) {
      last.to = n;
      const first = Number(last.note.match(/\+(\d+)/)?.[1] ?? l.subs);
      last.note = $t('+{0}–{1} замены', [first, l.subs]);
    } else rows.push({ from: n, to: n, label, note });
  }
  if (rows.length) rows[rows.length - 1].note = $t('максимум');
  return (
    <>
      <div className="col" style={{ gap: 8 }}>
        <div className="section-title"><span>{$t('Состав команд')}</span></div>
        <div className="seg-switch">
          <button className={dr.flex ? 'on' : ''} onClick={() => set({ flex: true })}>{$t('Гибкий')}</button>
          <button className={!dr.flex ? 'on' : ''} onClick={() => set({ flex: false })}>{$t('Строгий')}</button>
        </div>
        <span className="xs muted">{dr.flex
          ? $t('Сколько придёт — заранее не знаем. Сайт сам соберёт команды под число записавшихся.')
          : $t('Формат фиксированный: как только наберётся состав, запись закроется.')}</span>
      </div>
      {dr.flex ? (
        <div className="grid2" style={{ gap: 10 }}>
          <Stepper label={$t('В команде от')} value={dr.tmin} min={3} max={dr.tmax} onChange={(tmin) => set({ tmin })} />
          <Stepper label={$t('до')} value={dr.tmax} min={dr.tmin} max={11} onChange={(tmax) => set({ tmax })} />
        </div>
      ) : (
        <div className="col" style={{ gap: 8 }}>
          <span className="small b">{$t('Формат')}</span>
          <div className="pill-row">
            {FB_SIZES.map((n) => <button key={n} className={`pill${dr.tmax === n ? ' on' : ''}`} onClick={() => set({ tmax: n, tmin: Math.min(dr.tmin, n) })}>{n} × {n}</button>)}
          </div>
        </div>
      )}
      <div className="col" style={{ gap: 8 }}>
        <span className="small b">{dr.flex ? $t('Команд максимум') : $t('Команд')}</span>
        <div className="pill-row">
          {[2, 3, 4].map((n) => <button key={n} className={`pill${dr.teams === n ? ' on' : ''}`} style={{ minWidth: 52 }} onClick={() => set({ teams: n })}>{n}</button>)}
        </div>
      </div>
      {dr.flex && (
        <div className="dark col" style={{ gap: 2 }}>
          <div className="row between" style={{ paddingBottom: 6 }}>
            <span className="xs b" style={{ color: 'var(--lime)' }}>{$t('КАК СОБЕРУТСЯ КОМАНДЫ')}</span>
            <span className="xs" style={{ color: '#CFCFCF' }}>{$t('записались → играем')}</span>
          </div>
          {rows.map((r) => (
            <div key={r.from} className="row" style={{ minHeight: 30, borderBottom: '1px solid #2E2E2E', gap: 8 }}>
              <span className="u" style={{ fontSize: 13, color: '#CFCFCF', width: 48 }}>{r.from === r.to ? r.from : `${r.from}–${r.to}`}</span>
              <span className="u9 grow" style={{ fontSize: 13 }}>{r.label}</span>
              <span className="xs b" style={{ color: 'var(--lime)' }}>{r.note}</span>
            </div>
          ))}
          <span className="xs" style={{ color: '#CFCFCF', paddingTop: 8 }}>{$t('Меньше')} {min * 2} {$t('— ждём ещё. С')} {dr.tmax * dr.teams + 1}{$t('-го — лист ожидания.')}</span>
        </div>
      )}
      <Toggle on={dr.goals} onChange={(goals) => set({ goals })} title={$t('Вести счёт голов')} sub={$t('Для 3–4 команд: выключено — хост просто отмечает, кто выиграл. Если соберётся 2 команды, голы считаем всегда — опыт начисляется по ним')} />
    </>
  );
}
