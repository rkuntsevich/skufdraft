import { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import type { Backend } from './lib/backend';
import { SessionProvider, ToastProvider } from './lib/session';
import { Loading, NotFound } from './ui/kit';
import { Home } from './pages/Home';
import { Login } from './pages/Login';
import { Profile } from './pages/Profile';
import { Wizard } from './pages/Wizard';
import { GamePage } from './pages/game/GamePage';
import { HostPanel } from './pages/host/HostPanel';
import { HostPlace } from './pages/host/HostPlace';
import { HostCaptains } from './pages/host/HostCaptains';
import { HostReplace } from './pages/host/HostReplace';
import { HostTelegram } from './pages/host/HostTelegram';
import { Score } from './pages/host/Score';
import { Tactics } from './pages/game/Tactics';
import { Poster } from './pages/game/Poster';
import { DemoPanel } from './demo/DemoPanel';
import { $t } from '@shared/i18n.ts';

// Статистика и разбор демок — отдельными кусками, грузятся только когда нужны.
const DemoUpload = lazy(() => import('./pages/stats/DemoUpload').then((m) => ({ default: m.DemoUpload })));
const GameStats = lazy(() => import('./pages/stats/GameStats').then((m) => ({ default: m.GameStats })));
const PlayerEvening = lazy(() => import('./pages/stats/PlayerEvening').then((m) => ({ default: m.PlayerEvening })));
const lz = (el: React.ReactNode) => <Suspense fallback={<Loading />}>{el}</Suspense>;

export function App({ be }: { be: Backend }) {
  return (
    <BrowserRouter>
      <SessionProvider be={be}>
        <ToastProvider>
          <div className="app">
            <Routes>
              <Route path="/" element={<Home />} />
              <Route path="/login" element={<Login />} />
              <Route path="/me" element={<Profile />} />
              <Route path="/new" element={<Wizard />} />
              <Route path="/g/:code" element={<GamePage />} />
              <Route path="/g/:code/tactics" element={<Tactics />} />
              <Route path="/g/:code/poster" element={<Poster />} />
              <Route path="/g/:code/host" element={<HostPanel />} />
              <Route path="/g/:code/host/place" element={<HostPlace />} />
              <Route path="/g/:code/host/captains" element={<HostCaptains />} />
              <Route path="/g/:code/host/replace" element={<HostReplace />} />
              <Route path="/g/:code/host/telegram" element={<HostTelegram />} />
              <Route path="/g/:code/score" element={<Score />} />
              <Route path="/g/:code/demos" element={lz(<DemoUpload />)} />
              <Route path="/g/:code/demos/:matchId" element={lz(<DemoUpload />)} />
              <Route path="/g/:code/stats" element={lz(<GameStats />)} />
              <Route path="/g/:code/stats/p/:key" element={lz(<PlayerEvening />)} />
              <Route path="*" element={<NotFound text={$t('Нет такой страницы')} />} />
            </Routes>
          </div>
          {be.demo && <DemoPanel />}
        </ToastProvider>
      </SessionProvider>
    </BrowserRouter>
  );
}
