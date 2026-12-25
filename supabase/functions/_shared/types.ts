// Форма данных, которую возвращает get_game / get_me. Общая для сайта и бота.

export type Team = 'a' | 'b' | 'c' | 'd';
export type GameStatus = 'signup' | 'captains' | 'draft' | 'ready' | 'live' | 'finished' | 'cancelled';

export interface Player {
  id: string;
  name: string;
  photo: string | null;
  has_photo: boolean;
  photo_fb?: string | null;   // фото для футбола (или фото CS2, если своего нет)
  has_photo_fb?: boolean;
  xp: number;
  tier: number;
  /** Гость без аккаунта — его записал хост */
  guest?: boolean;
  /** Опыт и уровень за футбол (в футбольной игре сайт подставляет их в xp/tier) */
  xp_fb?: number;
  tier_fb?: number;
  /** Позиция на карточке футболиста и все выбранные (до двух) */
  pos?: Position | null;
  positions?: Position[];
}

export type Sport = 'cs2' | 'football';
export type Position = 'gk' | 'df' | 'mf' | 'fw' | 'uni';

export interface GamePlayer extends Player {
  status: 'in' | 'wait' | 'out';
  team: Team | null;
  pick_no: number | null;
  kicked: boolean;
  joined_at: string;
  /** Кто привёл гостя */
  plus_of?: string | null;
  /** Футбол: в команде на замене */
  sub?: boolean;
  captain_votes: number;
  voted_captains: boolean;
}

export interface Game {
  id: string;
  code: string;
  host_id: string;
  discipline: Sport;
  lang?: 'ru' | 'pl';
  mode: '5x5' | '2x2' | 'football';
  /** Футбол: игроков в команде от/до, максимум команд, гибкий состав, счёт голов */
  team_min: number | null;
  team_max: number | null;
  max_teams: number | null;
  flex: boolean;
  count_goals: boolean;
  starts_at: string;
  tz: string;
  duration_min: number;
  max_players: number;
  waitlist: boolean;
  place_mode: 'fixed' | 'vote';
  place_text: string | null;
  place_hint: string | null;
  place_multi: boolean;
  place_deadline: string | null;
  place_status: 'open' | 'tie' | 'decided';
  status: GameStatus;
  captain_deadline: string | null;
  captain_tie: boolean;
  captain_a: string | null;
  captain_b: string | null;
  captain_c: string | null;
  captain_d: string | null;
  /** Футбол: сколько команд и игроков в основе получилось при закрытии записи; порядок выбора */
  team_count: number | null;
  team_size: number | null;
  pick_order: string | null;
  /** Футбол, матчи: длительность, лимит голов, аренда, кто на поле и кто ждёт */
  match_min: number | null;
  match_goals: number | null;
  rental_from: string | null;
  rental_to: string | null;
  fb_on: string | null;
  fb_queue: string | null;
  server_now?: string;
  first_pick: Team | null;
  draft_deadline: string | null;
  team_a: string | null;
  team_b: string | null;
  team_c: string | null;
  team_d: string | null;
  cancel_reason: string | null;
  tg_chat_title: string | null;
  tg_linked: boolean;
  tg_prefs: Record<string, boolean> | null;
  turn: Team | null;
  count_in: number;
  count_wait: number;
  rev: number;
}

export interface Me {
  id: string;
  status: 'in' | 'wait' | 'out' | null;
  kicked: boolean;
  /** Хост снял бан, а игрок ещё не записался заново */
  unbanned?: boolean;
  team: Team | null;
  is_host: boolean;
  is_captain: boolean;
  captain_team: Team | null;
  wait_pos: number | null;
  place_votes: string[];
  captain_votes: string[];
  map_votes: string[];
}

export interface TacticPos { user: string; x: number; y: number; note?: string }
export interface Tactic { map: string; side: 'ct' | 't' | 'fb'; data: { positions: TacticPos[]; formation?: string | null }; updated_at: string }

export interface Match {
  id: string; n: number; map: string; score_a: number; score_b: number; finished: boolean;
  /** Футбол: какие команды на поле, таймер и почему закончился */
  side_a?: Team; side_b?: Team; started_at?: string | null; paused_at?: string | null; paused_sec?: number;
  finished_at?: string | null; end_reason?: 'time' | 'goals' | 'manual' | null;
}

export interface Result { user_id: string; delta: number; xp_before: number; xp_after: number }

export interface GameState {
  game: Game;
  host: Player;
  me: Me | null;
  players: GamePlayer[];
  place_options: { id: string; name: string; votes: number }[];
  maps: { map: string; votes: number }[];
  tactics: Tactic[];
  matches: Match[];
  results: Result[];
  /** Только для хоста: гости из прошлых игр */
  my_guests?: (Player & { last_plus_of: string | null })[];
  /** Только для хоста: исключённые из этой игры */
  banned?: (Player & { kicked_at: string | null })[];
  /** Статистика из демок (CS2): можно ли смотреть и загружать, у каких матчей есть демка, кому хост разрешил загружать */
  stats?: {
    can_view: boolean; can_upload: boolean;
    demos: { match_id: string; by: string | null; by_name: string | null; can_delete: boolean }[];
    uploaders: string[];
  };
}

export interface Stats { games: number; matches: number; wins: number; draws: number; losses: number }

export interface Profile extends Player {
  tg_linked: boolean;
  tg_token: string;
  stats: Stats;
  stats_fb: Stats;
  history: { code: string; starts_at: string; status: GameStatus; discipline: Sport; team: Team; team_name: string | null;
             won: number; lost: number; drawn: number; delta: number }[];
  games: { code: string; starts_at: string; status: GameStatus; discipline: Sport; is_host: boolean; my_status: string;
           count_in: number; max_players: number; place: string | null }[];
}
