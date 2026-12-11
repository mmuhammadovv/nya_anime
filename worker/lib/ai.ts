// ИИ: разбор запроса и сборка персонального топа.
// Основной путь — Cloudflare Workers AI. Если задан ANTHROPIC_API_KEY, используется Claude.
// Без ИИ топ всё равно собирается: по жанрам любимых тайтлов и оценкам.
import type { Env } from '../env';
import type { AnimeCard, TopItem } from '../../shared/types';
import { HttpError } from './http';
import type { UserRow } from './auth';
import { catalog, recommendations, GENRES } from './yani';
import top100 from '../data/top100.json';
import { baseTitle } from './titles';

const CF_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
const CLAUDE_MODEL = 'claude-sonnet-5-5';

export interface Rules {
  maxEpisodes?: number | null;
  minEpisodes?: number | null;
  genres?: string[];
  excludeGenres?: string[];
  kinds?: ('tv' | 'movie' | 'ova' | 'ona')[];
  excludeMovies?: boolean;
  likeTitles?: string[];
  fromYear?: number | null;
  toYear?: number | null;
  hooksFirstEpisode?: boolean;
  count?: number;
}

export function rulesToChips(r: Rules): string[] {
  const out: string[] = [];
  if (r.likeTitles?.length) out.push('Похоже на: ' + r.likeTitles.slice(0, 3).join(', '));
  else out.push('Похоже на любимые');
  if (r.maxEpisodes) out.push(`До ${r.maxEpisodes} серий`);
  if (r.minEpisodes) out.push(`От ${r.minEpisodes} серий`);
  if (r.genres?.length) out.push(r.genres.join(', '));
  for (const g of r.excludeGenres || []) out.push('Без жанра «' + g + '»');
  if (r.excludeMovies) out.push('Без фильмов');
  if (r.kinds?.length === 1 && r.kinds[0] === 'movie') out.push('Только фильмы');
  if (r.fromYear) out.push(`С ${r.fromYear} года`);
  if (r.toYear) out.push(`До ${r.toYear} года`);
  if (r.hooksFirstEpisode) out.push('Цепляет с 1-й серии');
  out.push('Без просмотренного');
  return out;
}

const GENRE_WORDS: [RegExp, string][] = [
  [/экшен|боев|драк/i, 'Экшен'], [/приключ/i, 'Приключения'], [/драм/i, 'Драма'], [/фэнтез|магия|магич/i, 'Фэнтези'],
  [/комеди|смешн|юмор/i, 'Комедия'], [/детектив|расслед/i, 'Детектив'], [/триллер|напряж/i, 'Триллер'],
  [/фантаст|космос|sci-?fi/i, 'Фантастика'], [/меха|робот/i, 'Меха'], [/повседнев|уютн|спокойн|слайс/i, 'Повседневность'],
  [/романт|любов/i, 'Романтика'], [/спорт/i, 'Спорт'], [/мистик/i, 'Мистика'], [/ужас|хоррор/i, 'Ужасы'],
  [/психолог/i, 'Психология'], [/ис[еэ]ка|другой мир|попаданц/i, 'Исэкай'], [/истори/i, 'Исторический'], [/школ/i, 'Школьная жизнь'],
];

/** Разбор запроса без ИИ: числа серий, «без фильмов», «без исэкаев», жанры. */
export function parseRulesSimple(prompt: string): Rules {
  const p = prompt.toLowerCase();
  const r: Rules = {};
  const max = p.match(/(?:до|максимум|не больше|меньше)\s*(\d{1,4})\s*сер/);
  if (max) r.maxEpisodes = +max[1];
  const min = p.match(/(?:от|больше|минимум)\s*(\d{1,4})\s*сер/);
  if (min) r.minEpisodes = +min[1];
  if (/без\s+фильм|не\s+фильм|только\s+сериал/.test(p)) r.excludeMovies = true;
  if (/только\s+фильм|полнометраж/.test(p)) r.kinds = ['movie'];
  if (/коротк/.test(p) && !r.maxEpisodes) r.maxEpisodes = 13;
  if (/цепля|с первой серии|с 1/.test(p)) r.hooksFirstEpisode = true;
  r.genres = [];
  r.excludeGenres = [];
  for (const [re, g] of GENRE_WORDS) {
    const m = p.match(new RegExp('(без|кроме|не)\\s+[а-яё\\s-]{0,12}?(' + re.source + ')', 'i'));
    if (m) r.excludeGenres.push(g);
    else if (re.test(p)) r.genres.push(g);
  }
  const year = p.match(/(?:после|с|новее)\s*(\d{4})/);
  if (year) r.fromYear = +year[1];
  const like = [...prompt.matchAll(/(?:как|похож\w* на|в духе)\s+«?([А-ЯЁA-Z][^,.;«»]{2,40})/g)].map((m) => m[1].trim());
  if (like.length) r.likeTitles = like;
  return r;
}

function extractJson(text: string): any {
  const s = text.indexOf('{');
  const a = text.indexOf('[');
  const start = s === -1 ? a : a === -1 ? s : Math.min(s, a);
  if (start < 0) throw new Error('no json');
  const open = text[start];
  const close = open === '{' ? '}' : ']';
  const end = text.lastIndexOf(close);
  return JSON.parse(text.slice(start, end + 1));
}

async function askClaude(env: Env, system: string, user: string): Promise<string> {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': env.ANTHROPIC_API_KEY!, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model: CLAUDE_MODEL, max_tokens: 4000, system, messages: [{ role: 'user', content: user }] }),
  });
  if (!res.ok) throw new Error('Claude API ' + res.status);
  const j: any = await res.json();
  return (j.content || []).map((c: any) => c.text || '').join('');
}

/** Порядок: Claude (если есть ключ) → Gemini (если есть ключ) → Workers AI. Сбой Gemini не ломает топ. */
export async function askAI(env: Env, system: string, user: string): Promise<string> {
  if (env.ANTHROPIC_API_KEY) return askClaude(env, system, user);
  if (env.GEMINI_API_KEY) {
    try {
      return await askGemini(env, system, user);
    } catch (e) {
      console.log('Gemini недоступен, переключаюсь на Workers AI:', String(e));
    }
  }
  return askWorkersAI(env, system, user);
}

async function askGemini(env: Env, system: string, user: string): Promise<string> {
  const model = env.GEMINI_MODEL || 'gemini-2.5-flash';
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY! },
    body: JSON.stringify({
      system_instruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: user }] }],
      generationConfig: { temperature: 0.3, maxOutputTokens: 4000 },
    }),
  });
  if (!res.ok) throw new Error(`Gemini ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const j: any = await res.json();
  const text = (j?.candidates?.[0]?.content?.parts || []).map((p: any) => p.text || '').join('');
  if (!text) throw new Error('Gemini вернул пустой ответ');
  return text;
}

async function askWorkersAI(env: Env, system: string, user: string): Promise<string> {
  const r: any = await env.AI.run(CF_MODEL as any, {
    messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
    max_tokens: 3000,
    temperature: 0.3,
  } as any);
  return typeof r === 'string' ? r : r?.response ?? JSON.stringify(r);
}

/** Дневной лимит ИИ на пользователя. Админа не ограничиваем. */
export async function takeAiQuota(env: Env, u: UserRow) {
  if (u.role === 'admin') return;
  const day = new Date(Date.now() + 5 * 3600e3).toISOString().slice(0, 10);
  const limit = Number(env.AI_DAILY_LIMIT || 30);
  const used = u.ai_day === day ? u.ai_used : 0;
  if (used >= limit) throw new HttpError(429, `Лимит ИИ на сегодня исчерпан (${limit}). Завтра можно снова, а пока есть кнопка «Скопировать запрос для Claude».`);
  await env.DB.prepare('UPDATE users SET ai_day = ?, ai_used = ? WHERE id = ?').bind(day, used + 1, u.id).run();
}

export async function parseRules(env: Env, prompt: string, useAi: boolean): Promise<Rules> {
  const simple = parseRulesSimple(prompt);
  if (!useAi || !prompt.trim()) return simple;
  try {
    const sys =
      'Ты разбираешь запрос пользователя к подборке аниме. Ответь ТОЛЬКО JSON без пояснений. Поля: ' +
      'maxEpisodes (число или null), minEpisodes, genres (массив из: ' + GENRES.map((g) => g.title).join(', ') + '), ' +
      'excludeGenres (тот же список), excludeMovies (bool), kinds (массив из tv, movie, ova, ona или пустой), ' +
      'likeTitles (названия аниме, на которые должно быть похоже), fromYear, toYear, hooksFirstEpisode (bool: «цепляет с первой серии»).';
    const out = extractJson(await askAI(env, sys, prompt));
    const allowed = new Set(GENRES.map((g) => g.title));
    return {
      ...simple,
      ...out,
      genres: (out.genres || []).filter((g: string) => allowed.has(g)),
      excludeGenres: (out.excludeGenres || []).filter((g: string) => allowed.has(g)),
    };
  } catch {
    return simple;
  }
}

interface Taste {
  liked: { title: string; genres: string[]; score: number | null; id: number }[];
  dropped: { title: string; reason: string | null }[];
  seen: Set<number>;
  dismissed: Set<number>;
  genreWeight: Map<string, number>;
  likedBases: string[];
}

export async function loadTaste(env: Env, userId: number): Promise<Taste> {
  const rows = (
    await env.DB.prepare('SELECT anime_id, status, score, title, genres, drop_reason FROM entries WHERE user_id = ?').bind(userId).all<any>()
  ).results;
  const dis = (await env.DB.prepare("SELECT anime_id FROM dismissed WHERE user_id = ? AND kind IN ('top','report')").bind(userId).all<any>()).results;
  const liked: Taste['liked'] = [];
  const dropped: Taste['dropped'] = [];
  const seen = new Set<number>();
  const w = new Map<string, number>();
  for (const r of rows) {
    if (r.status !== 'planned') seen.add(r.anime_id);
    const g: string[] = r.genres ? JSON.parse(r.genres) : [];
    if (r.status === 'dropped') {
      dropped.push({ title: r.title, reason: r.drop_reason });
      for (const x of g) w.set(x, (w.get(x) || 0) - 0.5);
      continue;
    }
    if (r.status === 'completed' || r.status === 'watching') {
      if (r.score !== null && r.score < 6) continue;
      const k = r.score ? r.score / 7 : 1;
      liked.push({ title: r.title, genres: g, score: r.score, id: r.anime_id });
      for (const x of g) w.set(x, (w.get(x) || 0) + k);
    }
  }
  // Демографические «жанры» почти ничего не говорят о вкусе
  for (const x of ['Сёнэн', 'Сэйнэн', 'Сёдзё', 'Дзёсэй']) if (w.has(x)) w.set(x, (w.get(x) || 0) * 0.3);
  const likedBases = rows.filter((r: any) => r.status !== 'dropped' && r.status !== 'planned').map((r: any) => baseTitle(r.title)).filter(Boolean);
  return { liked, dropped, seen, dismissed: new Set(dis.map((d: any) => d.anime_id)), genreWeight: w, likedBases };
}

const HOOKS = new Map((top100 as any[]).map((t) => [t.id, t.hooks]));

export const isSequel = (t: string) => /\s(?:[2-9]|1\d)(?:\s|$|[:|.])|част[ьи]\s*[2-9]|сезон\s*[2-9]|\b(?:II|III|IV)\b/i.test(t);

function epCount(a: AnimeCard) {
  return a.episodes?.count || a.episodes?.aired || 0;
}

/** Ищет кандидатов в каталоге Yummy под правила и вкус. */
export async function candidates(env: Env, rules: Rules, taste: Taste): Promise<AnimeCard[]> {
  const base = new URLSearchParams({ sort: 'top', limit: '100' });
  if (rules.maxEpisodes) base.set('ep_to', String(rules.maxEpisodes));
  if (rules.minEpisodes) base.set('ep_from', String(rules.minEpisodes));
  if (rules.fromYear) base.set('from_year', String(rules.fromYear));
  if (rules.toYear) base.set('to_year', String(rules.toYear));
  const ids = (names: string[] | undefined) => (names || []).map((n) => GENRES.find((g) => g.title === n)?.id).filter(Boolean) as number[];
  for (const g of ids(rules.excludeGenres)) base.append('exclude_genres', String(g));
  if (rules.kinds?.length) for (const k of rules.kinds) base.append('types', k);
  else if (rules.excludeMovies) for (const k of ['tv', 'ona', 'ova']) base.append('types', k);

  const reqs: Promise<AnimeCard[]>[] = [];
  const inc = ids(rules.genres);
  if (inc.length) {
    // По одному запросу на жанр: фильтр Yummy по нескольким жанрам требует все сразу
    for (const g of inc.slice(0, 3)) {
      const p = new URLSearchParams(base);
      p.append('genres', String(g));
      reqs.push(catalog(p).catch(() => []));
    }
  } else {
    reqs.push(catalog(base).catch(() => []));
    const p2 = new URLSearchParams(base);
    p2.set('offset', '100');
    reqs.push(catalog(p2).catch(() => []));
  }
  // Рекомендации Yummy к самым любимым тайтлам
  const best = [...taste.liked].sort((a, b) => (b.score || 7) - (a.score || 7)).slice(0, 4);
  for (const l of best) reqs.push(recommendations(l.id));
  const all = (await Promise.all(reqs)).flat();
  const seen = new Set<number>();
  const franchises = new Set<string>();
  const out: AnimeCard[] = [];
  // Первые сезоны раньше продолжений: в топе одна строка на франшизу
  all.sort((x, y) => (x.year || 9999) - (y.year || 9999));
  for (const a of all) {
    if (seen.has(a.id) || taste.seen.has(a.id) || taste.dismissed.has(a.id)) continue;
    seen.add(a.id);
    if (a.statusAlias === 'announcement' || a.statusAlias === 'announce') continue;
    const n = epCount(a);
    if (rules.maxEpisodes && n > rules.maxEpisodes) continue;
    if (rules.minEpisodes && n && n < rules.minEpisodes) continue;
    if (rules.excludeGenres?.some((g) => a.genres.includes(g))) continue;
    if (rules.excludeMovies && a.kindAlias === 'movie') continue;
    if (rules.hooksFirstEpisode && HOOKS.has(a.id) && HOOKS.get(a.id) !== 'Да') continue;
    const fr = baseTitle(a.title);
    if (fr && [...franchises].some((f) => f.startsWith(fr) || fr.startsWith(f))) continue;
    // Второй сезон без первого не предлагаем, если первый не смотрел
    if (isSequel(a.title) && !taste.likedBases.some((b) => fr.startsWith(b) || b.startsWith(fr))) continue;
    if (fr) franchises.add(fr);
    out.push(a);
  }
  return out;
}

export function score(a: AnimeCard, taste: Taste, rules: Rules) {
  let s = (a.rating || 7) * 1.2;
  for (const g of a.genres) s += Math.min(3, taste.genreWeight.get(g) || 0) * 0.6;
  for (const g of rules.genres || []) if (a.genres.includes(g)) s += 2.5;
  if (HOOKS.get(a.id) === 'Да') s += 1.5;
  return s;
}

/** Объяснение без ИИ: на какие любимые тайтлы похоже. */
export function simpleWhy(a: AnimeCard, taste: Taste): string {
  const fr = baseTitle(a.title);
  const cont = taste.liked.find((l) => {
    const b = baseTitle(l.title);
    return b && (fr.startsWith(b) || b.startsWith(fr));
  });
  if (cont) return `Продолжение «${cont.title}», которое тебе понравилось`;
  let best: { t: string; n: number; common: string[] } | null = null;
  for (const l of taste.liked) {
    const common = a.genres.filter((g) => l.genres.includes(g) && !['Сёнэн', 'Сэйнэн'].includes(g));
    if (!best || common.length > best.n) best = { t: l.title, n: common.length, common };
  }
  if (best && best.n >= 2) return `Как «${best.t}»: ${best.common.slice(0, 3).join(', ').toLowerCase()}`;
  return a.genres.filter((g) => !['Сёнэн', 'Сэйнэн'].includes(g)).slice(0, 3).join(', ');
}

export function toItem(a: AnimeCard, why: string): TopItem {
  const n = epCount(a);
  return {
    id: a.id,
    url: a.url,
    title: a.title,
    poster: a.poster,
    why,
    mal: null,
    rating: a.rating,
    episodes: a.kindAlias === 'movie' ? 'фильм' : n ? `${n} ${plural(n, 'серия', 'серии', 'серий')}` : null,
    hooks: (HOOKS.get(a.id) as TopItem['hooks']) ?? null,
  };
}

export const plural = (n: number, a: string, b: string, c: string) =>
  n % 10 === 1 && n % 100 !== 11 ? a : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? b : c;

/** Собирает топ: кандидаты → отбор по вкусу → ИИ выбирает и объясняет. */
export async function buildTop(env: Env, userId: number, prompt: string, useAi: boolean, count = 20) {
  const rules = await parseRules(env, prompt, useAi);
  const taste = await loadTaste(env, userId);
  const cands = await candidates(env, rules, taste);
  const ranked = cands.map((a) => ({ a, s: score(a, taste, rules) })).sort((x, y) => y.s - x.s).slice(0, 45);
  let items: TopItem[] | null = null;
  if (useAi && ranked.length) {
    try {
      const sys =
        'Ты помогаешь выбрать аниме. Отвечай по-русски и ТОЛЬКО JSON-массивом без пояснений: ' +
        '[{"id": число из списка кандидатов, "why": "почему зайдёт, до 90 символов, со ссылкой на любимые тайтлы пользователя"}]. ' +
        `Выбери ${count} лучших кандидатов под запрос и вкус, от лучшего к худшему. Бери id только из списка. Никакой эротики.`;
      const user =
        `Запрос: ${prompt || 'что-то в духе моих любимых'}\n` +
        `Любимые: ${taste.liked.slice(0, 25).map((l) => l.title + (l.score ? ` (${l.score}/10)` : '')).join('; ') || 'пока нет'}\n` +
        (taste.dropped.length ? `Бросил: ${taste.dropped.slice(0, 10).map((d) => d.title + (d.reason ? ` — ${d.reason}` : '')).join('; ')}\n` : '') +
        'Кандидаты:\n' +
        ranked.map(({ a }) => `${a.id} | ${a.title} | ${a.year ?? ''} | ${a.kind ?? ''} | ${epCount(a) || '?'} сер. | ${a.genres.slice(0, 5).join(', ')} | ${a.rating ?? ''}`).join('\n');
      const out = extractJson(await askAI(env, sys, user)) as { id: number; why: string }[];
      const byId = new Map(ranked.map(({ a }) => [a.id, a]));
      const used = new Set<number>();
      items = [];
      for (const o of out) {
        const a = byId.get(Number(o.id));
        if (!a || used.has(a.id)) continue;
        used.add(a.id);
        items.push(toItem(a, String(o.why || '').slice(0, 160) || simpleWhy(a, taste)));
        if (items.length >= count) break;
      }
      if (items.length < Math.min(count, ranked.length) / 2) items = null;
    } catch {
      items = null;
    }
  }
  if (!items) items = ranked.slice(0, count).map(({ a }) => toItem(a, simpleWhy(a, taste)));
  return { rules: rulesToChips(rules), items };
}

/** Текст запроса для своей подписки Claude: весь контекст в одном сообщении. */
export async function claudePrompt(env: Env, userId: number, prompt: string) {
  const taste = await loadTaste(env, userId);
  const rows = (await env.DB.prepare("SELECT title FROM entries WHERE user_id = ? AND status IN ('completed','watching','dropped','paused')").bind(userId).all<any>()).results;
  return [
    'Помоги составить персональный топ аниме.',
    '',
    `Что я хочу: ${prompt || 'что-то в духе моих любимых'}`,
    '',
    `Что мне понравилось: ${taste.liked.map((l) => l.title + (l.score ? ` (${l.score}/10)` : '')).join('; ') || 'пока ничего не отмечено'}.`,
    taste.dropped.length ? `Что я бросил: ${taste.dropped.map((d) => d.title + (d.reason ? ` (${d.reason})` : '')).join('; ')}.` : '',
    `Уже видел, не предлагай: ${rows.map((r: any) => r.title).join('; ') || '—'}.`,
    '',
    'Составь топ из 20 тайтлов. Без эротики. Для каждого одна строка в формате:',
    '1. Название на русском — почему мне зайдёт (одно предложение, сравни с тем, что мне понравилось)',
    'Названия пиши так, как они называются на русских сайтах (Yummy Anime, Shikimori).',
  ]
    .filter((l) => l !== null)
    .join('\n');
}
