// Еженедельный отчёт: продолжения того, что смотрел, анонсы под вкус и самые ожидаемые.
import type { Env } from '../env';
import type { AnimeCard, Report, ReportItem } from '../../shared/types';
import { catalog } from './yani';
import { loadTaste } from './ai';
import { now } from './http';

/** «Монолог фармацевта 3 | Часть 2» → «монолог фармацевта» */
export function baseTitle(t: string) {
  return t
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/\|.*$/, '')
    .replace(/[:—–-]\s.*$/, '')
    .replace(/\((?:19|20)\d\d\)/g, '')
    .replace(/\b(?:сезон|часть|фильм|tv|ova|ona)\b/g, '')
    .replace(/\s+\d+\s*$/, '')
    .replace(/[^a-zа-я0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function weekKey(t = Date.now()) {
  const d = new Date(t + 5 * 3600e3); // Ташкент
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day + 3);
  const firstThu = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  const week = 1 + Math.round(((d.getTime() - firstThu.getTime()) / 86400e3 - 3 + ((firstThu.getUTCDay() + 6) % 7)) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

/** Анонсы и свежие онгоинги, общие для всех пользователей (2 запроса к Yummy). */
export async function fetchAnnouncements(): Promise<AnimeCard[]> {
  const ann = new URLSearchParams({ sort: 'views', sort_forward: 'false', limit: '100' });
  ann.append('status', 'announcement');
  const fresh = new URLSearchParams({ sort: 'views', sort_forward: 'false', limit: '50', from_year: String(new Date().getUTCFullYear()) });
  fresh.append('status', 'ongoing');
  const [a, b] = await Promise.all([catalog(ann).catch(() => []), catalog(fresh).catch(() => [])]);
  const seen = new Set<number>();
  return [...a, ...b].filter((x) => (seen.has(x.id) ? false : (seen.add(x.id), true)));
}

export async function buildReport(env: Env, userId: number, pool: AnimeCard[]): Promise<Report> {
  const taste = await loadTaste(env, userId);
  const entries = (await env.DB.prepare('SELECT anime_id, title, status, episode, episodes_total FROM entries WHERE user_id = ?').bind(userId).all<any>()).results;
  const decided = new Set(
    (await env.DB.prepare('SELECT anime_id FROM decisions WHERE user_id = ?').bind(userId).all<any>()).results.map((r: any) => r.anime_id),
  );
  const mine = new Set(entries.map((e: any) => e.anime_id));
  const byBase = new Map<string, any[]>();
  for (const e of entries) {
    const k = baseTitle(e.title);
    if (!k) continue;
    byBase.set(k, [...(byBase.get(k) || []), e]);
  }

  const items: ReportItem[] = [];
  const used = new Set<number>();
  const add = (a: AnimeCard, group: ReportItem['group'], why: string, history: string | null) => {
    if (used.has(a.id)) return;
    used.add(a.id);
    items.push({ id: a.id, url: a.url, title: a.title, poster: a.poster, genres: a.genres.slice(0, 4), year: a.year, kind: a.kind, why, group, history });
  };
  const fresh = pool.filter((a) => !mine.has(a.id) && !decided.has(a.id) && !taste.dismissed.has(a.id));

  // 1. Продолжения просмотренного
  for (const a of fresh) {
    const seen = byBase.get(baseTitle(a.title));
    if (!seen?.length) continue;
    const done = seen.filter((e) => e.status === 'completed');
    const watching = seen.find((e) => e.status === 'watching');
    const history = watching
      ? `Ты смотришь «${watching.title}», дошёл до ${watching.episode}-й серии`
      : done.length
        ? `Ты смотрел ${done.length === 1 ? `«${done[0].title}»` : `${done.length} части франшизы`}`
        : `«${seen[0].title}» у тебя в списке`;
    add(a, 'continuation', 'Продолжение того, что ты смотрел', history);
  }

  // 2. Под вкус: совпадение жанров с любимыми
  const scored = fresh
    .filter((a) => !used.has(a.id))
    .map((a) => {
      let s = 0;
      const top: string[] = [];
      for (const g of a.genres) {
        const w = taste.genreWeight.get(g) || 0;
        s += w;
        if (w > 1 && !['Сёнэн', 'Сэйнэн'].includes(g)) top.push(g);
      }
      return { a, s, top };
    })
    .filter((x) => x.s > 2 && x.top.length >= 2)
    .sort((x, y) => y.s - x.s)
    .slice(0, 6);
  for (const { a, top } of scored) {
    const like = taste.liked.find((l) => top.filter((g) => l.genres.includes(g)).length >= 2);
    add(a, 'taste', like ? `Как «${like.title}»: ${top.slice(0, 3).join(', ').toLowerCase()}` : `Твои жанры: ${top.slice(0, 3).join(', ').toLowerCase()}`, null);
  }

  // 3. Самые ожидаемые (по просмотрам страницы на Yummy)
  let pop = 0;
  for (const a of fresh) {
    if (pop >= 5) break;
    if (used.has(a.id)) continue;
    add(a, 'popular', a.statusAlias === 'ongoing' ? 'Популярный онгоинг этого сезона' : 'В топе ожидаемых на Yummy Anime', null);
    pop++;
  }

  const week = weekKey();
  const data = JSON.stringify(items);
  await env.DB.prepare('INSERT INTO reports (user_id, week, data, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(user_id, week) DO UPDATE SET data = excluded.data, created_at = excluded.created_at')
    .bind(userId, week, data, now())
    .run();
  const row = await env.DB.prepare('SELECT id, created_at FROM reports WHERE user_id = ? AND week = ?').bind(userId, week).first<any>();
  return { id: row.id, week, createdAt: row.created_at, items };
}
