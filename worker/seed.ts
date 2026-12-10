// Загрузка архива владельца в его аккаунт: просмотренное, текущий прогресс, два персональных топа.
import type { Env } from './env';
import { now } from './lib/http';
import top100 from './data/top100.json';
import personal from './data/personal-tops.json';

const https = (p: string | null) => (p && p.startsWith('//') ? 'https:' + p : p);

/** Понравились владельцу, но не входят в отметки топ-100 (из брифа архива). */
const EXTRA_LIKED = [
  { id: 10661, url: 'provozhayushchaya-posledniy-put-friren', title: 'Провожающая в последний путь Фрирен', genres: ['Сёнэн', 'Драма', 'Приключения', 'Фэнтези'], kind: 'ТВ', year: 2023, total: 28, poster: 'https://static.yani.tv/posters/big/1636668991.webp' },
  { id: 5022, url: 'devochka-volshebnica-madoka', title: 'Девочка-волшебница Мадока', genres: ['Махо-сёдзё', 'Драма', 'Психология', 'Триллер'], kind: 'ТВ', year: 2011, total: 12, poster: null },
  { id: 111, url: 'naruto-tv-1', title: 'Наруто', genres: ['Сёнэн', 'Комедия', 'Приключения', 'Экшен'], kind: 'ТВ', year: 2002, total: 220, poster: 'https://static.yani.tv/posters/big/1636691890.webp' },
  { id: 1255, url: '', title: 'Реинкарнация безработного: История о приключениях в другом мире', genres: ['Сэйнэн', 'Драма', 'Приключения', 'Фэнтези'], kind: 'ТВ', year: 2021, total: 11, poster: null },
];

export async function seedOwner(env: Env, userId: number) {
  const t = now();
  const st: D1PreparedStatement[] = [];
  const ins = (id: number, status: string, episode: number, title: string, url: string, poster: string | null, total: number | null, genres: string[], kind: string | null, year: number | null) =>
    env.DB.prepare(
      `INSERT OR IGNORE INTO entries (user_id, anime_id, status, episode, notify, title, url, poster, episodes_total, duration_min, genres, kind, year, started_at, completed_at, updated_at)
       VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, 24, ?, ?, ?, ?, ?, ?)`,
    ).bind(userId, id, status, episode, title, url, poster, total, JSON.stringify(genres), kind, year, t, status === 'completed' ? t : null, t);

  for (const x of top100 as any[]) {
    if (!x.watched) continue;
    st.push(ins(x.id, 'completed', 0, x.title, x.url, https(x.poster), null, x.genres, x.type, x.year));
  }
  const top100ById = new Map((top100 as any[]).map((x) => [x.id, x]));
  for (const x of EXTRA_LIKED) {
    const t1 = top100ById.get(x.id);
    st.push(ins(x.id, 'completed', x.total, x.title, t1?.url || x.url, t1 ? https(t1.poster) : x.poster, x.total, x.genres, x.kind, x.year));
  }
  // Хантер х Хантер (2011): остановился на 23-й серии
  const hxh = top100ById.get(468);
  st.push(ins(468, 'watching', 23, hxh.title, hxh.url, https(hxh.poster), 148, hxh.genres, hxh.type, hxh.year));

  const tops = [
    { name: 'До 150 серий', key: 'variant2_up_to_150_episodes', prompt: 'Что-то в духе моих любимых, но без бесконечных сериалов: максимум 150 серий. Фильмы и то, что я уже смотрел, не предлагай.', rules: ['Похоже на любимые', 'До 150 серий', 'Без фильмов', 'Без просмотренного'] },
    { name: 'С длинными', key: 'variant1_with_long', prompt: 'То же самое, но длинные сериалы тоже можно. Если там много филлеров, посчитай серии без них.', rules: ['Похоже на любимые', 'Длина любая', 'Серии без филлеров', 'Без фильмов', 'Без просмотренного'] },
  ];
  const has = await env.DB.prepare("SELECT COUNT(*) AS n FROM tops WHERE user_id = ? AND source = 'archive'").bind(userId).first<{ n: number }>();
  if (!has?.n) {
    for (const tp of tops) {
      const items = ((personal as any)[tp.key] as any[]).map((i) => ({
        id: i.id,
        url: i.url,
        title: i.yTitle,
        poster: https(i.poster),
        why: i.why,
        mal: i.mal,
        episodes: /^\d+$/.test(i.episodes) ? `${i.episodes} серий` : i.episodes,
        hooks: i.hooks,
      }));
      st.push(env.DB.prepare('INSERT INTO tops (user_id, name, prompt, rules, items, source, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(userId, tp.name, tp.prompt, JSON.stringify(tp.rules), JSON.stringify(items), 'archive', t, t));
    }
  }
  await env.DB.batch(st);
  return { ok: true, entries: st.length };
}
