import { useParams } from 'react-router-dom';
import { useGame } from '../../lib/session';
import { Loading, NotFound } from '../../ui/kit';
import { Cancelled, Invite, Joined, Kicked, Waitlist } from './Signup';
import { CaptainVote } from './CaptainVote';
import { DraftCaptain, DraftViewer } from './Draft';
import { Teams } from './Teams';
import { Results } from './Results';
import { FootballDraft, FootballTeams } from './FootballDraft';
import { FootballLive } from './FootballMatch';

export function GamePage() {
  const { code } = useParams();
  const { state: s, reload } = useGame(code);
  if (s === undefined) return <Loading />;
  if (s === null) return <NotFound />;

  const me = s.me;
  const g = s.game;
  if (g.status === 'cancelled') return <Cancelled s={s} />;
  if (me?.kicked) return <Kicked s={s} />;

  const joined = me?.status === 'in';
  if (g.status === 'finished') return <Results s={s} />;
  if (!joined && me?.status === 'wait') return <Waitlist s={s} reload={reload} />;
  const fb = g.discipline === 'football';
  if (!joined && (g.status === 'ready' || g.status === 'live') && !me?.is_host) return fb ? (g.status === 'live' ? <FootballLive s={s} reload={reload} /> : <FootballTeams s={s} />) : <Teams s={s} reload={reload} />;
  if (!joined) return <Invite s={s} reload={reload} />;

  if (fb && g.status === 'draft') return <FootballDraft s={s} reload={reload} />;
  if (fb && g.status === 'live') return <FootballLive s={s} reload={reload} />;
  if (fb && g.status === 'ready') return <FootballTeams s={s} />;

  switch (g.status) {
    case 'signup': return <Joined s={s} reload={reload} />;
    case 'captains': return <CaptainVote s={s} reload={reload} />;
    case 'draft': return me?.is_captain ? <DraftCaptain s={s} reload={reload} /> : <DraftViewer s={s} reload={reload} />;
    default: return <Teams s={s} reload={reload} />;
  }
}
