import './lib/lang';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/unbounded/700.css';
import '@fontsource/unbounded/900.css';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import '@fontsource/inter/800.css';
import './styles.css';
import { createBackend } from './lib/backend';
import { App } from './App';
import { Loading } from './ui/kit';
import { $t } from '@shared/i18n.ts';

const root = createRoot(document.getElementById('root')!);
root.render(<Loading />);

createBackend()
  .then((be) => root.render(<StrictMode><App be={be} /></StrictMode>))
  .catch((e) => {
    console.error(e);
    root.render(
      <div className="page">
        <h1 className="display d-xl">{$t('НЕ ЗАГРУЗИЛОСЬ')}</h1>
        <p className="lede">{$t('Обнови страницу. Если не помогло — напиши хосту.')}</p>
        <pre className="xs muted" style={{ whiteSpace: 'pre-wrap' }}>{String(e?.message ?? e)}</pre>
      </div>,
    );
  });
