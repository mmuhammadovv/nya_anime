// Типы, общие для фронта и Worker.

export type Status = 'watching' | 'planned' | 'completed' | 'paused' | 'dropped';

export const STATUS_LABEL: Record<Status, string> = {
  watching: 'Смотрю',
  planned: 'В планах',
  completed: 'Просмотрено',
  paused: 'На паузе',
  dropped: 'Брошено',
};

export const STATUS_ORDER: Status[] = ['watching', 'planned', 'completed', 'paused', 'dropped'];

/** Карточка тайтла в коротком виде (список, сетка, календарь). */
export interface AnimeCard {
  id: number;
  url: string;
  title: string;
  poster: string | null;
  year: number | null;
  kind: string | null;          // ТВ, п/ф, OVA...
  kindAlias: string | null;     // tv, movie, ova...
  status: string | null;        // вышел, онгоинг, анонс
  statusAlias: string | null;   // released, ongoing, announcement
  rating: number | null;        // средняя на Yummy
  genres: string[];
  episodes: { count: number; aired: number; next: number | null; prev: number | null } | null;
}

export interface ViewingItem {
  id: number;
  url: string;
  title: string;
  poster: string | null;
  year: number | null;
  kind: string | null;
  note: string | null;          // «продолжение», «фильм» и т. п.
  current: boolean;
}

/** Полная страница тайтла. */
export interface AnimeFull extends AnimeCard {
  otherTitles: string[];
  description: string;
  posterFull: string | null;
  ratings: { mal: number | null; shikimori: number | null; yummy: number | null };
  studios: string[];
  minAge: string | null;
  durationMin: number | null;   // одна серия, минуты
  malId: number | null;
  shikimoriId: number | null;
  viewingOrder: ViewingItem[];
}

export interface Entry {
  animeId: number;
  status: Status;
  episode: number;
  score: number | null;
  dropReason: string | null;
  notify: boolean;
  title: string;
  url: string;
  poster: string | null;
  episodesTotal: number | null;
  episodesAired: number | null;
  durationMin: number | null;
  genres: string[];
  kind: string | null;
  year: number | null;
  updatedAt: number;
}

export interface User {
  id: number;
  login: string;
  name: string;
  role: 'admin' | 'user';
  telegram: { linked: boolean; username: string | null };
  notifyEpisodes: boolean;
  notifyReports: boolean;
}

export interface TopItem {
  id: number;
  url: string;
  title: string;
  poster: string | null;
  why: string;
  mal: number | null;       // оценка MyAnimeList (из архива)
  rating?: number | null;   // средняя оценка на Yummy Anime
  episodes: string | null;
  hooks: 'Да' | 'Средне' | 'Нет' | null;
}

export interface Top {
  id: number;
  name: string;
  prompt: string;
  rules: string[];
  items: TopItem[];
  source: 'ai' | 'archive' | 'manual';
  createdAt: number;
  updatedAt: number;
}

export interface Arc {
  name: string;
  from: number;
  to: number;
  note?: string;
}

export interface Guide {
  animeId: number;
  title?: string;
  url?: string;
  poster?: string | null;
  total: number | null;
  arcs: Arc[];
  fillers: { ep: number; kind: 'filler' | 'recap'; note?: string }[];
  order: { title: string; id?: number; url?: string; poster?: string | null; note?: string | null; current?: boolean }[];
  notes: string[];
  source: string;          // archive | auto | ai
  arcsApprox: boolean;     // арки собраны автоматически и могут быть неточны
  updatedAt: number;
}

export interface ScheduleItem {
  id: number;
  url: string;
  title: string;
  poster: string | null;
  next: number;            // unix seconds
  episode: number;         // номер следующей серии
  total: number;           // 0 = неизвестно
}

export interface ReportItem {
  id: number;
  url: string;
  title: string;
  poster: string | null;
  genres: string[];
  year: number | null;
  kind: string | null;
  why: string;
  group: 'continuation' | 'taste' | 'popular';
  history: string | null;  // «Ты смотрел 1–3 сезоны» и т. п.
}

export interface Report {
  id: number;
  week: string;
  createdAt: number;
  items: ReportItem[];
}

export interface Top100Item {
  rank: number;
  id: number;
  url: string;
  title: string;
  year: number | null;
  type: string;
  poster: string;
  genres: string[];
  mal: number;
  hooks: 'Да' | 'Средне' | 'Нет';
  watched: boolean;
  why: string;
  episodes: string;
  malId: number | null;
  note: string | null;
}

export const yummyLink = (url: string) => `https://ru.yummy-ani.me/catalog/item/${url}`;

export const posterUrl = (p: string | null | undefined) =>
  !p ? null : p.startsWith('//') ? 'https:' + p : p;
