// Клиент к публичному API Yummy Anime (api.yani.tv) с кэшем Cloudflare.
import type { AnimeCard, AnimeFull, ScheduleItem, ViewingItem } from '../../shared/types';

let API = 'https://api.yani.tv';

/** Для локальной разработки: YANI_BASE в .dev.vars */
export const setYaniBase = (base?: string) => {
  if (base) API = base.replace(/\/$/, '');
};

/** Жанры, которых не будет на сайте ни в каком виде (эротика). */
export const BANNED_GENRES = new Set(['Эротика', 'Хентай']);
export const BANNED_GENRE_IDS = ['100'];

/** GET к Yummy с кэшем на ttl секунд. */
export async function yani<T = any>(path: string, ttl = 3600): Promise<T> {
  const url = API + path;
  const cache = (globalThis as any).caches?.default as Cache | undefined;
  const key = new Request(url);
  if (cache && ttl > 0) {
    const hit = await cache.match(key);
    if (hit) return (await hit.json() as any).response as T;
  }
  const res = await fetch(url, { headers: { accept: 'application/json', 'user-agent': 'nya-anime/1.0' } });
  if (!res.ok) throw new Error(`Yummy API ${res.status} на ${path}`);
  const text = await res.text();
  if (cache && ttl > 0) {
    await cache.put(key, new Response(text, { headers: { 'content-type': 'application/json', 'cache-control': `public, max-age=${ttl}` } }));
  }
  return JSON.parse(text).response as T;
}

const abs = (u: string) => (u.startsWith('//') ? 'https:' + u : u);

/** Постер для карточек: лёгкий webp вместо полноразмерного jpg (фронт откатится на jpg при ошибке). */
const light = (u: string) => u.replace(/\/posters\/full\/(\d+)\.jpg$/, '/posters/big/$1.webp');

const pick = (p: any, ...keys: string[]) => {
  if (!p) return null;
  for (const k of keys) if (p[k]) return k === 'fullsize' ? abs(p[k]) : light(abs(p[k]));
  return null;
};

const num = (v: any) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(v * 100) / 100 : null);

export function isBanned(a: any) {
  return (a?.genres || []).some((g: any) => BANNED_GENRES.has(g.title));
}

export function toCard(a: any): AnimeCard {
  const e = a.episodes;
  return {
    id: a.anime_id,
    url: a.anime_url,
    title: a.title,
    poster: pick(a.poster, 'big', 'medium', 'small', 'fullsize'),
    year: a.year || null,
    kind: a.type?.shortname ?? null,
    kindAlias: a.type?.alias ?? null,
    status: a.anime_status?.title ?? null,
    statusAlias: a.anime_status?.alias ?? null,
    rating: num(a.rating?.average),
    genres: (a.genres || []).map((g: any) => g.title),
    episodes: e ? { count: e.count || 0, aired: e.aired || 0, next: e.next_date || null, prev: e.prev_date || null } : null,
  };
}

export function toFull(a: any): AnimeFull {
  const card = toCard(a);
  const order: ViewingItem[] = (a.viewing_order || []).map((v: any) => ({
    id: v.anime_id,
    url: v.anime_url,
    title: v.title,
    poster: pick(v.poster, 'big', 'medium', 'small'),
    year: v.year || null,
    kind: v.type?.shortname ?? null,
    note: v.data?.text ?? null,
    current: v.anime_id === a.anime_id,
  }));
  if (order.length && !order.some((o) => o.current)) {
    order.unshift({ id: a.anime_id, url: a.anime_url, title: a.title, poster: card.poster, year: card.year, kind: card.kind, note: null, current: true });
  }
  const r = a.rating || {};
  // duration приходит в секундах на весь тайтл; делим на число серий
  const eps = a.episodes?.count || a.episodes?.aired || 0;
  const durationMin = a.duration && eps ? Math.max(1, Math.round(a.duration / eps / 60)) : null;
  return {
    ...card,
    otherTitles: a.other_titles || [],
    description: (a.description || '').trim(),
    posterFull: pick(a.poster, 'fullsize', 'big'),
    ratings: { mal: num(r.myanimelist_rating), shikimori: num(r.shikimori_rating), yummy: num(r.average) },
    studios: (a.studios || []).map((s: any) => s.title),
    minAge: a.min_age?.title ?? null,
    durationMin,
    malId: a.remote_ids?.myanimelist_id || null,
    shikimoriId: a.remote_ids?.shikimori_id || null,
    viewingOrder: order,
  };
}

export async function getAnime(idOrUrl: string | number): Promise<AnimeFull> {
  const a = await yani(`/anime/${encodeURIComponent(String(idOrUrl))}`, 6 * 3600);
  if (isBanned(a)) throw new Error('banned');
  return toFull(a);
}

export async function search(q: string, limit = 20): Promise<AnimeCard[]> {
  const r = await yani<any[]>(`/search?q=${encodeURIComponent(q)}&limit=${limit}`, 1800);
  return r.filter((a) => !isBanned(a)).map(toCard);
}

/** Каталог /anime с фильтрами (параметры уже проверены вызывающим кодом). */
export async function catalog(params: URLSearchParams): Promise<AnimeCard[]> {
  const p = new URLSearchParams(params);
  for (const g of BANNED_GENRE_IDS) p.append('exclude_genres', g);
  const r = await yani<any[]>(`/anime?${p.toString()}`, 1800);
  return r.filter((a) => !isBanned(a)).map(toCard);
}

export async function schedule(): Promise<ScheduleItem[]> {
  const r = await yani<any[]>('/anime/schedule', 900);
  return r
    .filter((a) => a.episodes?.next_date)
    .map((a) => ({
      id: a.anime_id,
      url: a.anime_url,
      title: a.title,
      poster: pick(a.poster, 'big', 'medium', 'small'),
      next: a.episodes.next_date,
      episode: (a.episodes.aired || 0) + 1,
      total: a.episodes.count || 0,
    }));
}

export async function recommendations(id: number): Promise<AnimeCard[]> {
  try {
    const r = await yani<any[]>(`/anime/${id}/recommendations`, 24 * 3600);
    return (Array.isArray(r) ? r : []).filter((a) => a && a.anime_id && !isBanned(a)).map(toCard);
  } catch {
    return [];
  }
}

export const GENRES: { id: number; title: string }[] = [
  { id: 63, title: 'Экшен' }, { id: 32, title: 'Приключения' }, { id: 15, title: 'Драма' },
  { id: 42, title: 'Фэнтези' }, { id: 16, title: 'Комедия' }, { id: 14, title: 'Детектив' },
  { id: 35, title: 'Триллер' }, { id: 37, title: 'Фантастика' }, { id: 25, title: 'Меха' },
  { id: 86, title: 'Повседневность' }, { id: 33, title: 'Романтика' }, { id: 91, title: 'Спорт' },
  { id: 31, title: 'Мистика' }, { id: 36, title: 'Ужасы' }, { id: 98, title: 'Психология' },
  { id: 103, title: 'Сверхъестественное' }, { id: 106, title: 'Исэкай' }, { id: 80, title: 'Исторический' },
  { id: 95, title: 'Школьная жизнь' }, { id: 79, title: 'Музыка' }, { id: 8, title: 'Сёнэн' }, { id: 10, title: 'Сэйнэн' },
];
