import type { Env } from './env';
import { router } from './routes';
import { HttpError, json, now } from './lib/http';
import { schedule, setYaniBase } from './lib/yani';
import { notifyEpisode, sendCard, tg } from './lib/telegram';
import { buildReport, fetchAnnouncements } from './lib/report';
import type { EntryRow } from './lib/entries';

export default {
  async fetch(req: Request, env: Env, exec: ExecutionContext): Promise<Response> {
    setYaniBase(env.YANI_BASE);
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/') && !url.pathname.startsWith('/tg/')) return env.ASSETS.fetch(req);
    // Защита от CSRF: изменяющие запросы только со своего сайта
    if (req.method !== 'GET' && url.pathname.startsWith('/api/')) {
      const origin = req.headers.get('origin');
      if (origin && origin !== url.origin) return json({ error: 'Чужой источник запроса' }, { status: 403 });
    }
    const m = router.match(req.method, url.pathname);
    if (!m) return json({ error: 'Нет такого адреса' }, { status: 404 });
    try {
      return await m.h(req, { env, url, exec }, m.params);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, { status: e.status });
      console.error(e);
      return json({ error: 'Что-то сломалось на сервере. Попробуй ещё раз.' }, { status: 500 });
    }
  },

  async scheduled(ev: ScheduledController, env: Env, exec: ExecutionContext) {
    setYaniBase(env.YANI_BASE);
    if (ev.cron === '0 4 * * 1') exec.waitUntil(weeklyReports(env));
    else exec.waitUntil(checkEpisodes(env));
  },
} satisfies ExportedHandler<Env>;

/** Новые серии: сравниваем число вышедших серий с прошлой проверкой и пишем в Telegram. */
export async function checkEpisodes(env: Env) {
  const items = await schedule();
  const t = now();
  // В расписании next — следующая серия; вышедших = episode - 1
  const aired = new Map<number, { aired: number; item: (typeof items)[number] }>();
  for (const s of items) aired.set(s.id, { aired: s.episode - 1, item: s });
  const ids = [...aired.keys()];
  const prev = new Map<number, number>();
  for (let i = 0; i < ids.length; i += 90) {
    const chunk = ids.slice(i, i + 90);
    const rows = (await env.DB.prepare(`SELECT anime_id, aired FROM aired_seen WHERE anime_id IN (${chunk.map(() => '?').join(',')})`).bind(...chunk).all<any>()).results;
    for (const r of rows) prev.set(r.anime_id, r.aired);
  }
  const fresh: number[] = [];
  const upd: D1PreparedStatement[] = [];
  for (const [id, { aired: n }] of aired) {
    const p = prev.get(id);
    if (p === undefined || n !== p) upd.push(env.DB.prepare('INSERT OR REPLACE INTO aired_seen (anime_id, aired, checked_at) VALUES (?, ?, ?)').bind(id, n, t));
    if (p !== undefined && n > p) fresh.push(id);
  }
  for (let i = 0; i < upd.length; i += 100) await env.DB.batch(upd.slice(i, i + 100));
  if (!fresh.length || !env.TELEGRAM_BOT_TOKEN) return;
  for (let i = 0; i < fresh.length; i += 90) {
    const chunk = fresh.slice(i, i + 90);
    const rows = (
      await env.DB.prepare(
        `SELECT e.*, u.tg_chat_id FROM entries e JOIN users u ON u.id = e.user_id
         WHERE e.anime_id IN (${chunk.map(() => '?').join(',')}) AND e.notify = 1 AND e.status IN ('watching','planned','paused')
           AND u.tg_chat_id IS NOT NULL AND u.notify_episodes = 1
           AND NOT EXISTS (SELECT 1 FROM dismissed d WHERE d.user_id = e.user_id AND d.anime_id = e.anime_id AND d.kind = 'calendar')`,
      )
        .bind(...chunk)
        .all<EntryRow & { tg_chat_id: number; user_id: number }>()
    ).results;
    for (const e of rows) {
      const a = aired.get(e.anime_id)!;
      await env.DB.prepare('UPDATE entries SET episodes_aired = ? WHERE user_id = ? AND anime_id = ?').bind(a.aired, e.user_id, e.anime_id).run();
      await notifyEpisode(env, e.tg_chat_id, e, { episode: a.aired }).catch(() => null);
    }
  }
}

/** Понедельник, 9:00 по Ташкенту: отчёт по анонсам для всех, в Telegram — тем, кто привязал бота. */
export async function weeklyReports(env: Env) {
  const pool = await fetchAnnouncements();
  const users = (await env.DB.prepare('SELECT id, tg_chat_id, notify_reports FROM users').all<any>()).results;
  for (const u of users) {
    const rep = await buildReport(env, u.id, pool).catch((e) => (console.error('report', u.id, e), null));
    if (!rep || !u.tg_chat_id || !u.notify_reports || !rep.items.length || !env.TELEGRAM_BOT_TOKEN) continue;
    const cont = rep.items.filter((i) => i.group === 'continuation').length;
    await tg(env, 'sendMessage', {
      chat_id: u.tg_chat_id,
      text: `Отчёт по анонсам за неделю: ${rep.items.length} тайтлов${cont ? `, из них ${cont} — продолжения того, что ты смотрел` : ''}. Решай по каждому: отслеживать или пропустить.`,
    });
    // Не больше 8 карточек за раз, остальное — на сайте
    for (const it of rep.items.slice(0, 8)) await sendCard(env, u.tg_chat_id, u.id, it).catch(() => null);
    if (rep.items.length > 8) await tg(env, 'sendMessage', { chat_id: u.tg_chat_id, text: `Ещё ${rep.items.length - 8} — на сайте: ${env.SITE_URL}/reports` });
    await env.DB.prepare('UPDATE reports SET sent_at = ? WHERE id = ?').bind(now(), rep.id).run();
  }
}
