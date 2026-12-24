import { useRef, useState } from 'react';
import { useAction, useSession } from '../../lib/session';
import { withNick, type SiteUser, type Summary } from '../../lib/stats';
import { mapName } from '@shared/domain.ts';
import { $err, $t } from '@shared/i18n.ts';

const read = async (f: File, cb: (part: number) => void) => (/\.har$/i.test(f.name)
  ? (await import('../../lib/cybershokeStats')).parseHar(await f.text())
  : (await import('../../lib/demoStats')).readDemoFile(f, cb));

/** Загрузка матчей — только для owner и uploader, можно много файлов сразу. */
export function DemoUpload({ onDone }: { onDone: () => Promise<unknown> }) {
  const { be } = useSession();
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [log, setLog] = useState<{ name: string; text: string; ok: boolean }[]>([]);

  async function load(files: File[]) {
    setLog([]);
    for (const [i, f] of files.entries()) {
      const head = files.length > 1 ? `${i + 1}/${files.length} · ` : '';
      const note = (text: string, ok = false) => setLog((l) => [...l, { name: f.name, text, ok }]);
      try {
        setBusy(`${head}${$t('Читаю демку…')}`);
        const demo = await read(f, (p) => setBusy(`${head}${$t('Читаю демку…')} ${Math.round(p * 100)}%`));
        await be.rpc('import_demo', { p_demo: demo });
        note(`${mapName(demo.map)} ${demo.a.score}:${demo.b.score}`, true);
      } catch (e) { note($err(e instanceof Error ? e.message : String(e))); }
    }
    setBusy(null);
    await onDone();
  }

  return (
    <div className="col" style={{ gap: 8 }}>
      <input ref={ref} type="file" hidden multiple accept=".zip,.dem,.har" onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; if (f.length) void load(f); }} />
      <button className="add-row" disabled={!!busy} aria-live="polite" onClick={() => ref.current?.click()}>{busy ?? $t('+ Загрузить матчи (.zip, .dem или .har)')}</button>
      <details className="xs muted">
        <summary>{$t('Нет демки?')}</summary>
        {$t('Открой страницу матча на Cybershoke, нажми F12 → Network, обнови страницу и сохрани файл кнопкой Export HAR (sanitized). Загрузи этот .har сюда: на сайт попадут только числа матча. Никому его не пересылай — внутри данные твоего аккаунта.')}
      </details>
      {log.map((l, i) => <div key={i} className="xs"><b>{l.ok ? '✓' : '✕'} {l.name}</b> — {l.text}</div>)}
    </div>
  );
}

type Players = Map<string, Summary>;
const label = (u: SiteUser, players: Players) => withNick(u.name, u.steam ? players.get(u.steam)?.nick : undefined);

/** Связать игрока из статистики с человеком на сайте — дальше показываем имя с сайта. */
export function LinkPlayer({ steam, users, players, reload }: { steam: string; users: SiteUser[]; players: Players; reload: () => Promise<unknown> }) {
  const { run, busy } = useAction(reload);
  return (
    <label className="row small" style={{ gap: 8 }}>
      <span className="b" style={{ flex: 'none' }}>{$t('Это на сайте')}</span>
      <select className="input soft" style={{ maxWidth: 280 }} disabled={busy} value={users.find((u) => u.steam === steam)?.id ?? ''} onChange={(e) => void run('link_steam', { p_steam: steam, p_user: e.target.value || null }, $t('Сохранено'))}>
        <option value="">{$t('не связан')}</option>
        {users.map((u) => <option key={u.id} value={u.id}>{label(u, players)}</option>)}
      </select>
    </label>
  );
}
