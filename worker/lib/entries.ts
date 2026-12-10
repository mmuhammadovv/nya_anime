import type { Env } from '../env';
import type { AnimeFull, Entry, Status } from '../../shared/types';
import { now } from './http';

export interface EntryRow {
  anime_id: number;
  status: Status;
  episode: number;
  score: number | null;
  drop_reason: string | null;
  notify: number;
  title: string;
  url: string;
  poster: string | null;
  episodes_total: number | null;
  episodes_aired: number | null;
  duration_min: number | null;
  genres: string | null;
  kind: string | null;
  year: number | null;
  completed_at?: number | null;
  updated_at: number;
}

export const toEntry = (r: EntryRow): Entry => ({
  animeId: r.anime_id,
  status: r.status,
  episode: r.episode,
  score: r.score,
  dropReason: r.drop_reason,
  notify: !!r.notify,
  title: r.title,
  url: r.url,
  poster: r.poster,
  episodesTotal: r.episodes_total,
  episodesAired: r.episodes_aired,
  durationMin: r.duration_min,
  genres: r.genres ? JSON.parse(r.genres) : [],
  kind: r.kind,
  year: r.year,
  updatedAt: r.updated_at,
});

export async function getEntry(env: Env, userId: number, animeId: number) {
  return env.DB.prepare('SELECT * FROM entries WHERE user_id = ? AND anime_id = ?').bind(userId, animeId).first<EntryRow>();
}

export async function listEntries(env: Env, userId: number, status?: Status) {
  const q = status
    ? env.DB.prepare('SELECT * FROM entries WHERE user_id = ? AND status = ? ORDER BY updated_at DESC').bind(userId, status)
    : env.DB.prepare('SELECT * FROM entries WHERE user_id = ? ORDER BY updated_at DESC').bind(userId);
  const r = await q.all<EntryRow>();
  return r.results;
}

export interface EntryPatch {
  status?: Status;
  episode?: number;
  score?: number | null;
  dropReason?: string | null;
  notify?: boolean;
}

/**
 * Создаёт или меняет запись трекера. Данные тайтла берутся из `a`,
 * чтобы список открывался без запросов к Yummy.
 */
export async function upsertEntry(env: Env, userId: number, a: Pick<AnimeFull, 'id' | 'url' | 'title' | 'poster' | 'episodes' | 'durationMin' | 'genres' | 'kind' | 'year'>, patch: EntryPatch) {
  const prev = await getEntry(env, userId, a.id);
  const t = now();
  const total = a.episodes?.count || null;
  let status: Status = patch.status ?? prev?.status ?? 'planned';
  let episode = patch.episode ?? prev?.episode ?? 0;
  if (total && episode > total) episode = total;
  if (episode < 0) episode = 0;
  // Досмотрел последнюю серию вышедшего тайтла: отмечаем «Просмотрено»
  if (patch.episode !== undefined && total && episode >= total && a.episodes && a.episodes.aired >= total) status = 'completed';
  if (patch.status === 'completed' && total) episode = Math.max(episode, total);
  if (patch.episode !== undefined && !patch.status && episode > 0 && (status === 'planned' || status === 'paused')) status = 'watching';
  const score = patch.score === undefined ? prev?.score ?? null : patch.score;
  const dropReason = patch.dropReason === undefined ? prev?.drop_reason ?? null : patch.dropReason;
  const notify = patch.notify === undefined ? (prev ? prev.notify : 1) : patch.notify ? 1 : 0;

  await env.DB.prepare(
    `INSERT INTO entries (user_id, anime_id, status, episode, score, drop_reason, notify, title, url, poster, episodes_total, episodes_aired, duration_min, genres, kind, year, started_at, completed_at, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19)
     ON CONFLICT(user_id, anime_id) DO UPDATE SET
       status = ?3, episode = ?4, score = ?5, drop_reason = ?6, notify = ?7, title = ?8, url = ?9, poster = ?10,
       episodes_total = ?11, episodes_aired = ?12, duration_min = ?13, genres = ?14, kind = ?15, year = ?16,
       started_at = COALESCE(entries.started_at, ?17), completed_at = ?18, updated_at = ?19`,
  )
    .bind(
      userId, a.id, status, episode, score, dropReason, notify, a.title, a.url, a.poster,
      total, a.episodes?.aired ?? null, a.durationMin ?? null, JSON.stringify(a.genres || []), a.kind, a.year,
      status === 'watching' || episode > 0 ? t : null,
      status === 'completed' ? (prev?.status === 'completed' ? prev.completed_at ?? t : t) : null,
      t,
    )
    .run();

  // Каждая новая серия идёт в историю для статистики
  const prevEp = prev?.episode ?? 0;
  if (episode > prevEp) {
    const mins = a.durationMin || 24;
    const stmts = [];
    for (let e = prevEp + 1; e <= episode && e - prevEp <= 500; e++) {
      stmts.push(env.DB.prepare('INSERT INTO watch_log (user_id, anime_id, episode, minutes, at) VALUES (?, ?, ?, ?, ?)').bind(userId, a.id, e, mins, t));
    }
    if (stmts.length) await env.DB.batch(stmts);
  }
  return toEntry((await getEntry(env, userId, a.id))!);
}

/** Карточка тайтла из записи трекера: для операций, где не нужен свежий запрос к Yummy. */
export const entryAsAnime = (r: EntryRow) => ({
  id: r.anime_id,
  url: r.url,
  title: r.title,
  poster: r.poster,
  episodes: r.episodes_total || r.episodes_aired ? { count: r.episodes_total || 0, aired: r.episodes_aired || 0, next: null, prev: null } : null,
  durationMin: r.duration_min,
  genres: r.genres ? JSON.parse(r.genres) : [],
  kind: r.kind,
  year: r.year,
});
