import type { Env } from './env';
import type { AnimeCard, Status, Top, TopItem } from '../shared/types';
import { STATUS_ORDER } from '../shared/types';
import { Router, json, body, bad, notFound, HttpError, now, intParam } from './lib/http';
import { createSession, currentUser, destroySession, hashPassword, randomToken, requireUser, safeEqual, toUser, userById, type UserRow } from './lib/auth';
import { getAnime, search, catalog, schedule, GENRES } from './lib/yani';
import { getEntry, listEntries, toEntry, upsertEntry, entryAsAnime, type EntryRow } from './lib/entries';
import { buildTop, claudePrompt, loadTaste, takeAiQuota, toItem } from './lib/ai';
import { getGuide, saveArcs } from './lib/guide';
import { buildReport, fetchAnnouncements } from './lib/report';
import { handleUpdate, tg } from './lib/telegram';
import { seedOwner } from './seed';
import { sendReport } from './lib/notify';
import top100 from './data/top100.json';
import guidesArchive from './data/guides.json';

export interface Ctx {
  env: Env;
  url: URL;
  exec: ExecutionContext;
}

export const router = new Router<Ctx>();

const STATUSES = new Set<Status>(STATUS_ORDER);
const isAdmin = (u: UserRow) => u.role === 'admin';

/** Лимит ИИ исчерпан — собираем топ без ИИ, а не отказываем. */
const aiAllowed = (env: Env, u: UserRow) => takeAiQuota(env, u).then(() => true, () => false);

// ---------- Аккаунт ----------

router.post('/api/auth/register', async (req, { env, url }) => {
  const b = await body<{ login?: string; name?: string; password?: string }>(req);
  const login = String(b.login || '').trim();
  const password = String(b.password || '');
  if (!/^[a-zA-Z0-9_.-]{3,32}$/.test(login)) throw bad('Логин: 3–32 символа, латиница, цифры, точка, дефис, подчёркивание');
  if (password.length < 8) throw bad('Пароль: не короче 8 символов');
  const exists = await env.DB.prepare('SELECT 1 FROM users WHERE login = ?').bind(login).first();
  if (exists) throw bad('Такой логин уже занят');
  const first = !(await env.DB.prepare('SELECT 1 FROM users LIMIT 1').first());
  const { hash, salt } = await hashPassword(password);
  const name = String(b.name || login).trim().slice(0, 40) || login;
  const r = await env.DB.prepare('INSERT INTO users (login, name, pass_hash, pass_salt, role, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(login, name, hash, salt, first ? 'admin' : 'user', now())
    .run();
  const id = Number(r.meta.last_row_id);
  // Первый пользователь — владелец: загружаем его архив
  if (first) await seedOwner(env, id);
  const cookie = await createSession(env, id, url.protocol === 'https:');
  return json({ user: toUser((await userById(env, id))!) }, { headers: { 'set-cookie': cookie } });
});

router.post('/api/auth/login', async (req, { env, url }) => {
  const b = await body<{ login?: string; password?: string }>(req);
  const row = await env.DB.prepare('SELECT id, pass_hash, pass_salt FROM users WHERE login = ?').bind(String(b.login || '').trim()).first<any>();
  if (!row) throw new HttpError(401, 'Неверный логин или пароль');
  const { hash } = await hashPassword(String(b.password || ''), row.pass_salt);
  if (!safeEqual(hash, row.pass_hash)) throw new HttpError(401, 'Неверный логин или пароль');
  const cookie = await createSession(env, row.id, url.protocol === 'https:');
  return json({ user: toUser((await userById(env, row.id))!) }, { headers: { 'set-cookie': cookie } });
});

router.post('/api/auth/logout', async (req, { env }) => json({ ok: true }, { headers: { 'set-cookie': await destroySession(req, env) } }));

router.get('/api/me', async (req, { env }) => {
  const u = await currentUser(req, env);
  return json({ user: u ? toUser(u) : null });
});

router.put('/api/me', async (req, { env }) => {
  const u = await requireUser(req, env);
  const b = await body<{ name?: string; notifyEpisodes?: boolean; notifyReports?: boolean; password?: string; oldPassword?: string }>(req);
  if (b.name !== undefined) await env.DB.prepare('UPDATE users SET name = ? WHERE id = ?').bind(String(b.name).trim().slice(0, 40) || u.login, u.id).run();
  if (b.notifyEpisodes !== undefined) await env.DB.prepare('UPDATE users SET notify_episodes = ? WHERE id = ?').bind(b.notifyEpisodes ? 1 : 0, u.id).run();
  if (b.notifyReports !== undefined) await env.DB.prepare('UPDATE users SET notify_reports = ? WHERE id = ?').bind(b.notifyReports ? 1 : 0, u.id).run();
  if (b.password !== undefined) {
    if (String(b.password).length < 8) throw bad('Пароль: не короче 8 символов');
    const row = await env.DB.prepare('SELECT pass_hash, pass_salt FROM users WHERE id = ?').bind(u.id).first<any>();
    const { hash } = await hashPassword(String(b.oldPassword || ''), row.pass_salt);
    if (!safeEqual(hash, row.pass_hash)) throw bad('Старый пароль не подходит');
    const n = await hashPassword(String(b.password));
    await env.DB.prepare('UPDATE users SET pass_hash = ?, pass_salt = ? WHERE id = ?').bind(n.hash, n.salt, u.id).run();
  }
  return json({ user: toUser((await userById(env, u.id))!) });
});

let botName: string | null = null;
router.post('/api/me/telegram/code', async (req, { env }) => {
  const u = await requireUser(req, env);
  const code = randomToken(4).toUpperCase();
  const exp = now() + 15 * 60;
  await env.DB.prepare('UPDATE users SET tg_link_code = ?, tg_link_expires = ? WHERE id = ?').bind(code, exp, u.id).run();
  if (!botName && env.TELEGRAM_BOT_TOKEN) botName = (await tg(env, 'getMe', {}))?.result?.username ?? null;
  return json({ code, expires: exp, bot: botName, configured: !!env.TELEGRAM_BOT_TOKEN });
});

router.del('/api/me/telegram', async (req, { env }) => {
  const u = await requireUser(req, env);
  await env.DB.prepare('UPDATE users SET tg_chat_id = NULL, tg_username = NULL WHERE id = ?').bind(u.id).run();
  return json({ user: toUser((await userById(env, u.id))!) });
});

router.get('/api/me/export', async (req, { env }) => {
  const u = await requireUser(req, env);
  const [entries, tops, dismissed, decisions] = await Promise.all([
    env.DB.prepare('SELECT * FROM entries WHERE user_id = ?').bind(u.id).all(),
    env.DB.prepare('SELECT name, prompt, rules, items, source, created_at, updated_at FROM tops WHERE user_id = ?').bind(u.id).all(),
    env.DB.prepare('SELECT anime_id, kind, title, poster, created_at FROM dismissed WHERE user_id = ?').bind(u.id).all(),
    env.DB.prepare('SELECT anime_id, decision, created_at FROM decisions WHERE user_id = ?').bind(u.id).all(),
  ]);
  const data = { format: 'nya-anime-export', version: 1, exportedAt: new Date().toISOString(), login: u.login, entries: entries.results, tops: tops.results, dismissed: dismissed.results, decisions: decisions.results };
  return new Response(JSON.stringify(data, null, 1), {
    headers: { 'content-type': 'application/json', 'content-disposition': `attachment; filename="nya-anime-${u.login}.json"` },
  });
});

router.post('/api/me/import', async (req, { env }) => {
  const u = await requireUser(req, env);
  const d = await body<any>(req);
  if (d?.format !== 'nya-anime-export') throw bad('Это не файл экспорта Nya Anime');
  const st: D1PreparedStatement[] = [];
  for (const e of (d.entries || []).slice(0, 5000)) {
    if (!STATUSES.has(e.status) || !e.anime_id || !e.title || !e.url) continue;
    st.push(
      env.DB.prepare(
        `INSERT OR REPLACE INTO entries (user_id, anime_id, status, episode, score, drop_reason, notify, title, url, poster, episodes_total, episodes_aired, duration_min, genres, kind, year, started_at, completed_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(u.id, e.anime_id, e.status, e.episode | 0, e.score ?? null, e.drop_reason ?? null, e.notify ?? 1, e.title, e.url, e.poster ?? null, e.episodes_total ?? null, e.episodes_aired ?? null, e.duration_min ?? null, e.genres ?? '[]', e.kind ?? null, e.year ?? null, e.started_at ?? null, e.completed_at ?? null, e.updated_at ?? now()),
    );
  }
  for (const t of (d.tops || []).slice(0, 200)) {
    st.push(env.DB.prepare('INSERT INTO tops (user_id, name, prompt, rules, items, source, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(u.id, String(t.name).slice(0, 80), t.prompt ?? '', t.rules ?? '[]', t.items ?? '[]', t.source ?? 'manual', t.created_at ?? now(), t.updated_at ?? now()));
  }
  for (const x of (d.dismissed || []).slice(0, 5000)) {
    st.push(env.DB.prepare('INSERT OR IGNORE INTO dismissed (user_id, anime_id, kind, title, poster, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(u.id, x.anime_id, x.kind, x.title ?? null, x.poster ?? null, x.created_at ?? now()));
  }
  for (const x of (d.decisions || []).slice(0, 5000)) {
    st.push(env.DB.prepare('INSERT OR REPLACE INTO decisions (user_id, anime_id, decision, created_at) VALUES (?, ?, ?, ?)').bind(u.id, x.anime_id, x.decision, x.created_at ?? now()));
  }
  for (let i = 0; i < st.length; i += 100) await env.DB.batch(st.slice(i, i + 100));
  return json({ ok: true, imported: st.length });
});

// ---------- Тайтлы ----------

router.get('/api/genres', () => json({ genres: GENRES }));

router.get('/api/anime/search', async (req, { url }) => {
  const q = (url.searchParams.get('q') || '').trim();
  if (q.length < 2) return json({ items: [] });
  return json({ items: await search(q.slice(0, 80), intParam(url.searchParams.get('limit'), 12, 1, 30)) });
});

const HOOKS = new Map((top100 as any[]).map((t) => [t.id, t.hooks]));

router.get('/api/anime/catalog', async (req, { env, url }) => {
  const sp = url.searchParams;
  const p = new URLSearchParams();
  const sort = sp.get('sort') || 'top';
  if (!['top', 'rating', 'views', 'year', 'title', 'id'].includes(sort)) throw bad('sort');
  p.set('sort', sort);
  if (sp.get('forward') === '0' || sort === 'year' || sort === 'id') p.set('sort_forward', 'false');
  p.set('limit', String(intParam(sp.get('limit'), 36, 1, 100)));
  p.set('offset', String(intParam(sp.get('offset'), 0, 0, 100000)));
  if (sp.get('q')) p.set('q', sp.get('q')!.slice(0, 80));
  for (const g of sp.getAll('genres')) if (/^\d+$/.test(g)) p.append('genres', g);
  for (const t of sp.getAll('types')) if (['tv', 'movie', 'ova', 'ona', 'special'].includes(t)) p.append('types', t);
  for (const s of sp.getAll('status')) if (['released', 'ongoing', 'announcement'].includes(s)) p.append('status', s);
  for (const k of ['ep_from', 'ep_to', 'from_year', 'to_year']) if (sp.get(k)) p.set(k, String(intParam(sp.get(k), 0, 0, 10000)));
  if (sp.get('min_rating')) p.set('min_rating', String(Math.min(10, Math.max(0, Number(sp.get('min_rating')) || 0))));
  // «Цепляет с 1-й серии» — это отметки из Топ-100, отдаём их напрямую
  let items: AnimeCard[];
  if (sp.get('hooks') === '1') {
    const want = sp.getAll('genres').map((g) => GENRES.find((x) => String(x.id) === g)?.title).filter(Boolean) as string[];
    items = Number(sp.get('offset') || 0) > 0 ? [] : (top100 as any[])
      .filter((t) => t.hooks === 'Да' && want.every((g) => t.genres.includes(g)))
      .map((t) => ({
        id: t.id, url: t.url, title: t.title, poster: t.poster?.startsWith('//') ? 'https:' + t.poster : t.poster, year: t.year, kind: t.type, kindAlias: null,
        status: null, statusAlias: null, rating: null, genres: t.genres, episodes: null,
      }));
  } else items = await catalog(p);
  const u = await currentUser(req, env);
  const mine: Record<number, { status: Status; episode: number }> = {};
  if (u && items.length) {
    const ids = items.map((a) => a.id);
    const rows = (await env.DB.prepare(`SELECT anime_id, status, episode FROM entries WHERE user_id = ? AND anime_id IN (${ids.map(() => '?').join(',')})`).bind(u.id, ...ids).all<any>()).results;
    for (const r of rows) mine[r.anime_id] = { status: r.status, episode: r.episode };
  }
  if (sp.get('hide_watched') === '1') items = items.filter((a) => mine[a.id]?.status !== 'completed');
  return json({ items: items.map((a) => ({ ...a, hooks: HOOKS.get(a.id) ?? null, mine: mine[a.id] ?? null })) });
});

router.get('/api/anime/:id', async (req, { env }, { id }) => {
  let a;
  try {
    a = await getAnime(id);
  } catch {
    throw notFound('Тайтл не найден');
  }
  const u = await currentUser(req, env);
  const e = u ? await getEntry(env, u.id, a.id) : null;
  if (e) {
    // Обновляем данные о сериях в трекере, раз уж запросили свежие
    await env.DB.prepare('UPDATE entries SET episodes_total = ?, episodes_aired = ?, poster = ?, title = ? WHERE user_id = ? AND anime_id = ?')
      .bind(a.episodes?.count || null, a.episodes?.aired ?? null, a.poster, a.title, u!.id, a.id)
      .run();
  }
  const t = (top100 as any[]).find((x) => x.id === a.id);
  return json({ anime: a, entry: e ? toEntry(e) : null, archive: t ? { rank: t.rank, hooks: t.hooks, why: t.why, mal: t.mal } : null });
});

router.get('/api/anime/:id/guide', async (req, { env, url }, { id }) => {
  const u = await currentUser(req, env);
  const a = await getAnime(id).catch(() => null);
  if (!a) throw notFound('Тайтл не найден');
  const rebuild = url.searchParams.get('rebuild') === '1' && !!u && isAdmin(u);
  return json({ guide: await getGuide(env, a, { rebuild, useAi: !!u }) });
});

/** Список готовых гайдов: архивные и уже собранные автоматически. */
router.get('/api/guides', async (req, { env }) => {
  const rows = (await env.DB.prepare('SELECT anime_id, data, source, updated_at FROM guides ORDER BY updated_at DESC LIMIT 100').all<any>()).results;
  const items = rows.map((r: any) => {
    const g = JSON.parse(r.data);
    return { animeId: r.anime_id, title: g.title ?? null, poster: g.poster ?? null, url: g.url ?? null, total: g.total ?? null, arcs: (g.arcs || []).length, fillers: (g.fillers || []).length, source: r.source, updatedAt: r.updated_at };
  });
  // Старые записи без названия дополняем данными тайтла
  for (const it of items.filter((i) => !i.title).slice(0, 10)) {
    const a = await getAnime(it.animeId).catch(() => null);
    if (a) Object.assign(it, { title: a.title, poster: a.poster, url: a.url });
  }
  // Проверенные гайды из архива показываем всегда, даже если их ещё никто не открывал
  const have = new Set(items.map((i) => i.animeId));
  for (const [id, g] of Object.entries(guidesArchive as Record<string, any>)) {
    if (have.has(Number(id))) continue;
    const a = await getAnime(id).catch(() => null);
    if (a) items.push({ animeId: a.id, title: a.title, poster: a.poster, url: a.url, total: a.episodes?.count ?? null, arcs: (g.arcs || []).length, fillers: (g.fillers || []).length || (g.order || []).length, source: 'archive', updatedAt: 0 });
  }
  return json({ items });
});

router.put('/api/anime/:id/guide/arcs', async (req, { env }, { id }) => {
  const u = await requireUser(req, env);
  if (!isAdmin(u)) throw new HttpError(403, 'Править арки может только админ');
  const b = await body<{ arcs: any[] }>(req);
  const g = await saveArcs(env, Number(id), b.arcs || []);
  if (!g) throw notFound('Гайд ещё не собран');
  return json({ guide: g });
});

router.get('/api/top100', async (req, { env }) => {
  const u = await currentUser(req, env);
  const mine: Record<number, any> = {};
  if (u) {
    const rows = (await env.DB.prepare('SELECT anime_id, status, episode FROM entries WHERE user_id = ?').bind(u.id).all<any>()).results;
    for (const r of rows) mine[r.anime_id] = { status: r.status, episode: r.episode };
  }
  return json({ items: (top100 as any[]).map((t) => ({ ...t, poster: t.poster?.startsWith('//') ? 'https:' + t.poster : t.poster, mine: mine[t.id] ?? null })) });
});

// ---------- Трекер ----------

router.get('/api/entries', async (req, { env, url }) => {
  const u = await requireUser(req, env);
  const s = url.searchParams.get('status') as Status | null;
  if (s && !STATUSES.has(s)) throw bad('status');
  const rows = await listEntries(env, u.id, s ?? undefined);
  return json({ items: rows.map(toEntry) });
});

router.put('/api/entries/:id', async (req, { env }, { id }) => {
  const u = await requireUser(req, env);
  const b = await body<{ status?: Status; episode?: number; score?: number | null; dropReason?: string | null; notify?: boolean }>(req);
  if (b.status && !STATUSES.has(b.status)) throw bad('status');
  if (b.score !== undefined && b.score !== null && !(b.score >= 1 && b.score <= 10)) throw bad('Оценка от 1 до 10');
  const a = await getAnime(id).catch(() => null);
  if (!a) throw notFound('Тайтл не найден');
  const e = await upsertEntry(env, u.id, a, {
    status: b.status,
    episode: b.episode === undefined ? undefined : Math.max(0, b.episode | 0),
    score: b.score === undefined ? undefined : b.score === null ? null : Math.round(b.score),
    dropReason: b.dropReason === undefined ? undefined : b.dropReason ? String(b.dropReason).slice(0, 300) : null,
    notify: b.notify,
  });
  return json({ entry: e });
});

router.post('/api/entries/:id/plus', async (req, { env }, { id }) => {
  const u = await requireUser(req, env);
  const row = await getEntry(env, u.id, Number(id));
  if (!row) {
    const a = await getAnime(id).catch(() => null);
    if (!a) throw notFound('Тайтл не найден');
    return json({ entry: await upsertEntry(env, u.id, a, { status: 'watching', episode: 1 }) });
  }
  return json({ entry: await upsertEntry(env, u.id, entryAsAnime(row) as any, { episode: row.episode + 1 }) });
});

router.del('/api/entries/:id', async (req, { env }, { id }) => {
  const u = await requireUser(req, env);
  await env.DB.prepare('DELETE FROM entries WHERE user_id = ? AND anime_id = ?').bind(u.id, Number(id)).run();
  return json({ ok: true });
});

router.get('/api/stats', async (req, { env }) => {
  const u = await requireUser(req, env);
  const [counts, totals, months, genres] = await Promise.all([
    env.DB.prepare('SELECT status, COUNT(*) AS n FROM entries WHERE user_id = ? GROUP BY status').bind(u.id).all<any>(),
    env.DB.prepare('SELECT SUM(episode) AS eps, SUM(episode * COALESCE(duration_min, 24)) AS mins, AVG(score) AS avg FROM entries WHERE user_id = ?').bind(u.id).first<any>(),
    env.DB.prepare(
      "SELECT strftime('%Y-%m', at + 18000, 'unixepoch') AS m, COUNT(*) AS eps, SUM(minutes) AS mins FROM watch_log WHERE user_id = ? AND at > ? GROUP BY m ORDER BY m",
    ).bind(u.id, now() - 370 * 86400).all<any>(),
    env.DB.prepare("SELECT genres, score FROM entries WHERE user_id = ? AND status IN ('completed','watching')").bind(u.id).all<any>(),
  ]);
  const g = new Map<string, number>();
  for (const r of genres.results) for (const x of JSON.parse(r.genres || '[]') as string[]) if (!['Сёнэн', 'Сэйнэн', 'Сёдзё', 'Дзёсэй'].includes(x)) g.set(x, (g.get(x) || 0) + 1);
  return json({
    counts: Object.fromEntries(counts.results.map((r: any) => [r.status, r.n])),
    episodes: totals?.eps || 0,
    hours: Math.round((totals?.mins || 0) / 60),
    avgScore: totals?.avg ? Math.round(totals.avg * 10) / 10 : null,
    months: months.results,
    genres: [...g.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([name, n]) => ({ name, n })),
  });
});

/** «Что посмотреть сегодня»: время вечером и настроение → 1–3 варианта из своих списков. */
router.get('/api/today', async (req, { env, url }) => {
  const u = await requireUser(req, env);
  const minutes = intParam(url.searchParams.get('minutes'), 60, 10, 600);
  const mood = url.searchParams.get('mood') || 'any';
  const MOOD: Record<string, string[]> = {
    light: ['Комедия', 'Повседневность', 'Романтика', 'Школьная жизнь'],
    action: ['Экшен', 'Приключения', 'Фэнтези', 'Сверхъестественное'],
    deep: ['Драма', 'Психология', 'Детектив', 'Триллер', 'Мистика'],
  };
  const want = MOOD[mood] || [];
  const rows = (await env.DB.prepare("SELECT * FROM entries WHERE user_id = ? AND status IN ('watching','planned','paused')").bind(u.id).all<EntryRow>()).results;
  const out = rows
    .map((e) => {
      const g: string[] = JSON.parse(e.genres || '[]');
      const per = e.duration_min || 24;
      const avail = (e.episodes_aired || e.episodes_total || 0) - e.episode;
      const fits = Math.max(1, Math.floor(minutes / per));
      const eps = e.kind === 'п/ф' ? 1 : avail > 0 ? Math.min(avail, fits) : 0;
      let s = 0;
      if (e.status === 'watching') s += 3;
      if (e.status === 'paused') s += 1;
      s += g.filter((x) => want.includes(x)).length * 2;
      if (e.kind === 'п/ф' && per > minutes) s -= 5;
      if (!eps && e.kind !== 'п/ф') s -= 10;
      return { e, s, eps, per };
    })
    .filter((x) => x.s > -5)
    .sort((a, b) => b.s - a.s)
    .slice(0, 3)
    .map(({ e, eps, per }) => ({
      entry: toEntry(e),
      plan: e.kind === 'п/ф' ? `Фильм, ${per} мин` : `${eps} ${eps === 1 ? 'серия' : eps < 5 ? 'серии' : 'серий'}: с ${e.episode + 1}-й по ${e.episode + eps}-ю, около ${eps * per} мин`,
    }));
  return json({ items: out });
});

// ---------- Календарь ----------

router.get('/api/schedule', async (req, { env }) => {
  const u = await currentUser(req, env);
  const t = now();
  const all = (await schedule()).filter((s) => s.next > t - 3 * 3600 && s.next < t + 8 * 86400);
  let mine: Record<number, { status: Status; episode: number }> = {};
  let hidden: any[] = [];
  if (u) {
    const ids = [...new Set(all.map((s) => s.id))];
    for (let i = 0; i < ids.length; i += 90) {
      const chunk = ids.slice(i, i + 90);
      const rows = (await env.DB.prepare(`SELECT anime_id, status, episode FROM entries WHERE user_id = ? AND anime_id IN (${chunk.map(() => '?').join(',')})`).bind(u.id, ...chunk).all<any>()).results;
      for (const r of rows) mine[r.anime_id] = { status: r.status, episode: r.episode };
    }
    hidden = (await env.DB.prepare("SELECT anime_id AS id, title, poster FROM dismissed WHERE user_id = ? AND kind = 'calendar' ORDER BY created_at DESC").bind(u.id).all<any>()).results;
  }
  const hid = new Set(hidden.map((h) => h.id));
  return json({
    now: t,
    items: all.filter((s) => !hid.has(s.id)).sort((a, b) => a.next - b.next).map((s) => ({ ...s, mine: mine[s.id] ?? null })),
    hidden,
  });
});

router.get('/api/dismissed', async (req, { env, url }) => {
  const u = await requireUser(req, env);
  const kind = url.searchParams.get('kind') || 'calendar';
  const rows = (await env.DB.prepare('SELECT anime_id AS id, title, poster, created_at FROM dismissed WHERE user_id = ? AND kind = ? ORDER BY created_at DESC').bind(u.id, kind).all()).results;
  return json({ items: rows });
});

router.post('/api/dismissed', async (req, { env }) => {
  const u = await requireUser(req, env);
  const b = await body<{ animeId: number; kind: string; title?: string; poster?: string }>(req);
  if (!['calendar', 'top', 'report'].includes(b.kind) || !b.animeId) throw bad('kind/animeId');
  await env.DB.prepare('INSERT OR REPLACE INTO dismissed (user_id, anime_id, kind, title, poster, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(u.id, b.animeId | 0, b.kind, b.title?.slice(0, 200) ?? null, b.poster?.slice(0, 300) ?? null, now())
    .run();
  // Скрытое из календаря не должно приходить и в уведомлениях
  if (b.kind === 'calendar') await env.DB.prepare('UPDATE entries SET notify = 0 WHERE user_id = ? AND anime_id = ?').bind(u.id, b.animeId | 0).run();
  return json({ ok: true });
});

router.del('/api/dismissed/:kind/:id', async (req, { env }, { kind, id }) => {
  const u = await requireUser(req, env);
  await env.DB.prepare('DELETE FROM dismissed WHERE user_id = ? AND kind = ? AND anime_id = ?').bind(u.id, kind, Number(id)).run();
  if (kind === 'calendar') await env.DB.prepare('UPDATE entries SET notify = 1 WHERE user_id = ? AND anime_id = ?').bind(u.id, Number(id)).run();
  return json({ ok: true });
});

// ---------- Топы ----------

const toTop = (r: any): Top => ({
  id: r.id,
  name: r.name,
  prompt: r.prompt,
  rules: JSON.parse(r.rules || '[]'),
  items: JSON.parse(r.items || '[]'),
  source: r.source,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

router.get('/api/tops', async (req, { env }) => {
  const u = await requireUser(req, env);
  const rows = (await env.DB.prepare('SELECT * FROM tops WHERE user_id = ? ORDER BY created_at ASC').bind(u.id).all()).results;
  return json({ items: rows.map(toTop) });
});

router.post('/api/tops', async (req, { env }) => {
  const u = await requireUser(req, env);
  const b = await body<{ name?: string; prompt?: string }>(req);
  const prompt = String(b.prompt || '').slice(0, 1000);
  const useAi = await aiAllowed(env, u);
  const { rules, items } = await buildTop(env, u.id, prompt, useAi);
  const name = String(b.name || '').trim().slice(0, 80) || autoName(prompt);
  const t = now();
  const r = await env.DB.prepare('INSERT INTO tops (user_id, name, prompt, rules, items, source, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(u.id, name, prompt, JSON.stringify(rules), JSON.stringify(items), 'ai', t, t)
    .run();
  return json({ top: toTop(await env.DB.prepare('SELECT * FROM tops WHERE id = ?').bind(r.meta.last_row_id).first()) });
});

function autoName(prompt: string) {
  const p = prompt.trim().replace(/\s+/g, ' ');
  if (!p) return 'Под мой вкус';
  return p.length > 36 ? p.slice(0, 34).replace(/\s\S*$/, '') + '…' : p;
}

async function ownTop(env: Env, u: UserRow, id: string) {
  const r = await env.DB.prepare('SELECT * FROM tops WHERE id = ? AND user_id = ?').bind(Number(id), u.id).first();
  if (!r) throw notFound('Топ не найден');
  return r;
}

router.put('/api/tops/:id', async (req, { env }, { id }) => {
  const u = await requireUser(req, env);
  const r: any = await ownTop(env, u, id);
  const b = await body<{ name?: string; prompt?: string; rebuild?: boolean; items?: TopItem[] }>(req);
  const name = b.name !== undefined ? String(b.name).trim().slice(0, 80) || r.name : r.name;
  const prompt = b.prompt !== undefined ? String(b.prompt).slice(0, 1000) : r.prompt;
  let rules = r.rules;
  let items = r.items;
  if (b.rebuild) {
    const useAi = await aiAllowed(env, u);
    const res = await buildTop(env, u.id, prompt, useAi);
    rules = JSON.stringify(res.rules);
    items = JSON.stringify(res.items);
  } else if (b.items) {
    items = JSON.stringify(b.items.slice(0, 50));
  }
  await env.DB.prepare('UPDATE tops SET name = ?, prompt = ?, rules = ?, items = ?, source = ?, updated_at = ? WHERE id = ?')
    .bind(name, prompt, rules, items, b.rebuild ? 'ai' : r.source, now(), r.id)
    .run();
  return json({ top: toTop(await env.DB.prepare('SELECT * FROM tops WHERE id = ?').bind(r.id).first()) });
});

router.del('/api/tops/:id', async (req, { env }, { id }) => {
  const u = await requireUser(req, env);
  await ownTop(env, u, id);
  await env.DB.prepare('DELETE FROM tops WHERE id = ?').bind(Number(id)).run();
  return json({ ok: true });
});

/** «Не то»: убрать из топа и больше не предлагать. */
router.post('/api/tops/:id/drop', async (req, { env }, { id }) => {
  const u = await requireUser(req, env);
  const r: any = await ownTop(env, u, id);
  const b = await body<{ animeId: number }>(req);
  const items = (JSON.parse(r.items) as TopItem[]).filter((x) => x.id !== b.animeId);
  const it = (JSON.parse(r.items) as TopItem[]).find((x) => x.id === b.animeId);
  await env.DB.batch([
    env.DB.prepare('UPDATE tops SET items = ?, updated_at = ? WHERE id = ?').bind(JSON.stringify(items), now(), r.id),
    env.DB.prepare('INSERT OR REPLACE INTO dismissed (user_id, anime_id, kind, title, poster, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(u.id, b.animeId | 0, 'top', it?.title ?? null, it?.poster ?? null, now()),
  ]);
  return json({ top: toTop(await env.DB.prepare('SELECT * FROM tops WHERE id = ?').bind(r.id).first()) });
});

/** На что опираются топы: понравившееся (с оценками выше) и брошенное. */
router.get('/api/taste', async (req, { env }) => {
  const u = await requireUser(req, env);
  const t = await loadTaste(env, u.id);
  const liked = [...t.liked].sort((a, b) => (b.score ?? 7.5) - (a.score ?? 7.5)).map((l) => ({ id: l.id, title: l.title, score: l.score }));
  const genres = [...t.genreWeight.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([g]) => g);
  return json({ liked, dropped: t.dropped.length, dismissed: t.dismissed.size, genres });
});

router.post('/api/tops/claude-prompt', async (req, { env }) => {
  const u = await requireUser(req, env);
  const b = await body<{ prompt?: string }>(req);
  return json({ text: await claudePrompt(env, u.id, String(b.prompt || '').slice(0, 1000)) });
});

/** Ответ Claude, вставленный текстом: находим тайтлы на Yummy и сохраняем топ. */
router.post('/api/tops/import-text', async (req, { env }) => {
  const u = await requireUser(req, env);
  const b = await body<{ name?: string; prompt?: string; text?: string; topId?: number }>(req);
  const lines = String(b.text || '')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => /^\d+[.)]\s*/.test(l) || /^[-•*]\s+/.test(l))
    .slice(0, 30);
  if (!lines.length) throw bad('Не нашёл пронумерованный список. Вставь ответ целиком: «1. Название — почему».');
  const items: TopItem[] = [];
  const missed: string[] = [];
  for (const l of lines) {
    const clean = l.replace(/^(\d+[.)]|[-•*])\s*/, '').replace(/\*\*/g, '');
    const [titlePart, ...rest] = clean.split(/\s+[—–-]\s+|:\s+/);
    const title = titlePart.replace(/[«»"]/g, '').replace(/\s*\(.*?\)\s*$/, '').trim();
    const why = rest.join(' — ').trim();
    const found = (await search(title, 3).catch(() => []))[0];
    if (!found) { missed.push(title); continue; }
    if (items.some((i) => i.id === found.id)) continue;
    items.push(toItem(found, why || 'Из ответа Claude'));
  }
  const t = now();
  let topId = b.topId;
  if (topId) {
    const r: any = await ownTop(env, u, String(topId));
    await env.DB.prepare('UPDATE tops SET items = ?, prompt = ?, source = ?, updated_at = ? WHERE id = ?').bind(JSON.stringify(items), b.prompt ?? r.prompt, 'manual', t, r.id).run();
  } else {
    const r = await env.DB.prepare('INSERT INTO tops (user_id, name, prompt, rules, items, source, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(u.id, String(b.name || '').trim().slice(0, 80) || 'Топ от Claude', String(b.prompt || ''), '["Собран в Claude"]', JSON.stringify(items), 'manual', t, t)
      .run();
    topId = Number(r.meta.last_row_id);
  }
  return json({ top: toTop(await env.DB.prepare('SELECT * FROM tops WHERE id = ?').bind(topId).first()), missed });
});

// ---------- Отчёты ----------

router.get('/api/reports', async (req, { env }) => {
  const u = await requireUser(req, env);
  const rows = (await env.DB.prepare('SELECT id, week, data, created_at FROM reports WHERE user_id = ? ORDER BY created_at DESC LIMIT 12').bind(u.id).all<any>()).results;
  const dec = (await env.DB.prepare('SELECT anime_id, decision FROM decisions WHERE user_id = ?').bind(u.id).all<any>()).results;
  return json({
    items: rows.map((r: any) => ({ id: r.id, week: r.week, createdAt: r.created_at, items: JSON.parse(r.data) })),
    decisions: Object.fromEntries(dec.map((d: any) => [d.anime_id, d.decision])),
  });
});

router.post('/api/reports/build', async (req, { env }) => {
  const u = await requireUser(req, env);
  const pool = await fetchAnnouncements().catch((e) => { throw bad(e.message); });
  return json({ report: await buildReport(env, u.id, pool) });
});

/** Собрать отчёт и сразу прислать в Telegram — чтобы не ждать понедельника. */
router.post('/api/reports/send', async (req, { env }) => {
  const u = await requireUser(req, env);
  if (!env.TELEGRAM_BOT_TOKEN) throw bad('Бот не настроен: нет секрета TELEGRAM_BOT_TOKEN');
  if (!u.tg_chat_id) throw bad('Telegram не привязан. Привяжи его в настройках.');
  const pool = await fetchAnnouncements().catch((e) => { throw bad(e.message); });
  const rep = await buildReport(env, u.id, pool);
  const n = await sendReport(env, u.tg_chat_id, u.id, rep).catch((e) => { throw bad(String(e.message || e)); });
  return json({ ok: true, sent: n });
});

router.post('/api/decisions', async (req, { env }) => {
  const u = await requireUser(req, env);
  const b = await body<{ animeId: number; decision: 'track' | 'skip' | null }>(req);
  const id = b.animeId | 0;
  if (!id) throw bad('animeId');
  if (b.decision === null) {
    await env.DB.prepare('DELETE FROM decisions WHERE user_id = ? AND anime_id = ?').bind(u.id, id).run();
    return json({ ok: true });
  }
  if (!['track', 'skip'].includes(b.decision)) throw bad('decision');
  await env.DB.prepare('INSERT OR REPLACE INTO decisions (user_id, anime_id, decision, created_at) VALUES (?, ?, ?, ?)').bind(u.id, id, b.decision, now()).run();
  if (b.decision === 'track') {
    const e = await getEntry(env, u.id, id);
    if (!e) {
      const a = await getAnime(id).catch(() => null);
      if (a) await upsertEntry(env, u.id, a, { status: 'planned', notify: true });
    }
  }
  return json({ ok: true });
});

// ---------- Админ ----------

router.post('/api/admin/seed', async (req, { env }) => {
  const u = await requireUser(req, env);
  if (!isAdmin(u)) throw new HttpError(403, 'Только для админа');
  return json(await seedOwner(env, u.id));
});

router.post('/api/admin/telegram/webhook', async (req, { env, url }) => {
  const u = await requireUser(req, env);
  if (!isAdmin(u)) throw new HttpError(403, 'Только для админа');
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_WEBHOOK_SECRET) throw bad('Сначала задай секреты TELEGRAM_BOT_TOKEN и TELEGRAM_WEBHOOK_SECRET');
  const hook = `${url.origin}/tg/webhook`;
  const r = await tg(env, 'setWebhook', { url: hook, secret_token: env.TELEGRAM_WEBHOOK_SECRET, allowed_updates: ['message', 'callback_query'] });
  await tg(env, 'setMyCommands', {
    commands: [
      { command: 'now', description: 'Что я смотрю' },
      { command: 'today', description: 'Что посмотреть сегодня' },
      { command: 'calendar', description: 'Мои серии на неделю' },
      { command: 'search', description: 'Найти тайтл' },
    ],
  });
  return json({ ok: !!r?.ok, hook, telegram: r });
});

router.get('/api/admin/users', async (req, { env }) => {
  const u = await requireUser(req, env);
  if (!isAdmin(u)) throw new HttpError(403, 'Только для админа');
  const rows = (await env.DB.prepare('SELECT id, login, name, role, created_at, tg_chat_id IS NOT NULL AS tg FROM users ORDER BY id').all()).results;
  return json({ items: rows });
});

// ---------- Telegram ----------

router.post('/tg/webhook', async (req, { env, exec }) => {
  const secret = req.headers.get('x-telegram-bot-api-secret-token') || '';
  if (!env.TELEGRAM_WEBHOOK_SECRET || !safeEqual(secret, env.TELEGRAM_WEBHOOK_SECRET)) return new Response('forbidden', { status: 403 });
  const update = await req.json().catch(() => null);
  // Отвечаем Telegram сразу, обработка идёт в фоне
  if (update) exec.waitUntil(handleUpdate(env, update).catch((e) => console.error('tg', e)));
  return new Response('ok');
});
