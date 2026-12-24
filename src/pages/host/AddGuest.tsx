import { useRef, useState } from 'react';
import type { GameState, Player } from '@shared/types.ts';
import { useSession, useToast } from '../../lib/session';
import { prepareImage } from '../../lib/util';
import { Avatar, PlayerCard, Sheet } from '../../ui/kit';
import { IconCamera } from '../../ui/icons';
import { $t } from '@shared/i18n.ts';

// Хост записывает в состав того, кто сам зайти на сайт не может («+1» от кого-то из игроков).
export function AddGuestSheet({ s, open, onClose, onDone }: { s: GameState; open: boolean; onClose: () => void; onDone: () => unknown }) {
  const { be } = useSession();
  const toast = useToast();
  const g = s.game;
  const fileInput = useRef<HTMLInputElement>(null);
  const [name, setName] = useState('');
  const [plusOf, setPlusOf] = useState<string | null>(null);
  const [photo, setPhoto] = useState<{ url: string; blob: Blob } | null>(null);
  const [busy, setBusy] = useState(false);

  const roster = s.players.filter((p) => p.status === 'in' || p.status === 'wait');
  const inGame = new Set(roster.map((p) => p.id));
  const sponsors = roster.filter((p) => !p.guest);
  const recent = (s.my_guests ?? []).filter((p) => !inGame.has(p.id));
  const hasRoom = g.status === 'signup' && g.count_in < g.max_players;
  const canAdd = hasRoom || g.waitlist;
  const cta = !canAdd ? $t('Мест нет') : hasRoom ? $t('Добавить в состав · {0}/{1}', [g.count_in + 1, g.max_players]) : $t('В лист ожидания');

  const preview: Player = { id: 'new', name: name.trim() || $t('Гость'), photo: photo?.url ?? null, has_photo: !!photo, xp: 0, tier: 0, guest: true };

  function reset() { setName(''); setPlusOf(null); setPhoto(null); }
  function close() { reset(); onClose(); }

  async function pickFile(f: File | undefined) {
    if (!f) return;
    try {
      const blob = await prepareImage(f);
      setPhoto({ url: URL.createObjectURL(blob), blob });
    } catch (e) {
      toast(e instanceof Error ? e.message : $t('Не удалось открыть фото'), true);
    }
  }

  async function add(args: { p_name?: string; p_guest?: string }, who: string) {
    setBusy(true);
    try {
      const p_photo_url = photo && args.p_name ? await be.uploadPhoto(photo.blob) : undefined;
      const st = await be.rpc<string>('host_add_guest', { p_game: g.id, p_plus_of: plusOf, p_photo_url, ...args });
      toast(st === 'wait' ? $t('{0} в листе ожидания', [who]) : $t('{0} в составе', [who]));
      reset();
      onClose();
      await onDone();
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open={open} onClose={close} title={<>{$t('ДОБАВИТЬ')}<br />{$t('ИГРОКА')}</>}>
      <p className="lede" style={{ fontSize: 14, marginTop: -6 }}>
        {$t('Для друга, который не может записаться сам. Он займёт место в составе — как будто записался по ссылке.')}
      </p>

      <div className="row" style={{ gap: 16 }}>
        <PlayerCard p={preview} w={96} nameBar />
        <div className="col" style={{ gap: 8, alignItems: 'flex-start' }}>
          <span className="small b">{$t('Бронзовая карточка гостя')}</span>
          <input ref={fileInput} type="file" accept="image/png,image/webp,image/jpeg" hidden onChange={(e) => { void pickFile(e.target.files?.[0]); e.target.value = ''; }} />
          <button type="button" className="btn-plain" style={{ minHeight: 44, fontSize: 13 }} onClick={() => fileInput.current?.click()}>
            <IconCamera size={16} /> {photo ? $t('Другое фото') : $t('Загрузить фото')}
          </button>
          <span className="xs muted">{$t('необязательно · лучше без фона')}</span>
        </div>
      </div>

      <form className="col" style={{ gap: 14 }} onSubmit={(e) => { e.preventDefault(); if (name.trim()) void add({ p_name: name.trim() }, name.trim()); }}>
        <div className="field">
          <label htmlFor="guest-name">{$t('Имя на карточке')}</label>
          <input id="guest-name" className="input" maxLength={24} placeholder={$t('Например, Саша')} value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
        </div>

        <div className="field">
          <label id="plus-of">{$t('Чей это +1')}</label>
          <div className="pill-row" role="radiogroup" aria-labelledby="plus-of">
            <button type="button" role="radio" aria-checked={plusOf === null} className={`pill soft${plusOf === null ? ' on' : ''}`} onClick={() => setPlusOf(null)}>{$t('Ничей')}</button>
            {sponsors.map((p) => (
              <button type="button" role="radio" aria-checked={plusOf === p.id} key={p.id} className={`pill${plusOf === p.id ? ' on' : ''}`} onClick={() => setPlusOf(p.id)}>
                {p.id === g.host_id ? $t('{0} (ты)', [p.name]) : p.name}
              </button>
            ))}
          </div>
        </div>

        {recent.length > 0 && (
          <div className="col" style={{ gap: 0 }}>
            <div className="section-title"><span>{$t('Уже играли у тебя')}</span><span>{$t('опыт сохранится')}</span></div>
            {recent.slice(0, 6).map((p) => (
              <div key={p.id} className="list-row tall">
                <Avatar p={p} size={34} />
                <span className="grow" style={{ fontWeight: 600 }}>
                  {p.name}{p.last_plus_of && <span className="xs muted" style={{ fontWeight: 500 }}> {$t('· привёл')} {p.last_plus_of}</span>}
                </span>
                <span className="u" style={{ fontSize: 12 }}>{p.xp} XP</span>
                <button type="button" className="btn-plain" style={{ minHeight: 36, padding: '0 12px', fontSize: 13 }} disabled={busy || !canAdd}
                  onClick={() => void add({ p_guest: p.id }, p.name)}>{$t('Добавить')}</button>
              </div>
            ))}
          </div>
        )}

        <button type="submit" className="btn btn-lime" disabled={busy || !canAdd || !name.trim()}>{cta}</button>
      </form>
    </Sheet>
  );
}
