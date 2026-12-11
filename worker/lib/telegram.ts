// Telegram-бот: привязка аккаунта кодом, команды, карточки с кнопками, уведомления.
import type { Env } from '../env';
import type { ReportItem, ScheduleItem } from '../../shared/types';
import { yummyLink } from '../../shared/types';
import { getAnime, schedule, search } from './yani';
import { upsertEntry, entryAsAnime, type EntryRow } from './entries';
import { now } from './http';
import { baseTitle } from './report';
import { plural } from './ai';
import { reportCallback } from './notify';

type Btn = { text: string; callback_data?: string; url?: string };

export async function tg(env: Env, method: string, payload: Record<string, unknown>) {
  if (!env.TELEGRAM_BOT_TOKEN) return null;
  const res = await fetch(`${env.TG_BASE || 'https://api.telegram.org'}/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return res.json().catch(() => null) as Promise<any>;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const TZ = 5 * 3600;
const fmtTime = (unix: number) => {
  const d = new Date((unix + TZ) * 1000);
  const days = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
  return `${days[d.getUTCDay()]} ${d.getUTCDate()}.${String(d.getUTCMonth() + 1).padStart(2, '0')}, ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
};

async function userByChat(env: Env, chatId: number) {
  return env.DB.prepare('SELECT id, name FROM users WHERE tg_chat_id = ?').bind(chatId).first<{ id: number; name: string }>();
}

/** Что пользователь уже смотрел из этой франшизы — для подписи карточки. */
async function historyLine(env: Env, userId: number, title: string, animeId: number) {
  const base = baseTitle(title);
  const rows = (await env.DB.prepare('SELECT anime_id, title, status, episode, episodes_total FROM entries WHERE user_id = ?').bind(userId).all<any>()).results;
  const own = rows.find((r: any) => r.anime_id === animeId);
  if (own) {
    const st: Record<string, string> = { watching: 'Смотришь', planned: 'В планах', completed: 'Просмотрено', paused: 'На паузе', dropped: 'Брошено' };
    return `${st[own.status]}${own.episode ? ` · ${own.episode}${own.episodes_total ? '/' + own.episodes_total : ''}` : ''}`;
  }
  const rel = rows.filter((r: any) => baseTitle(r.title) === base);
  if (!rel.length) return 'Раньше не смотрел ничего из этой франшизы';
  return 'Смотрел: ' + rel.map((r: any) => `«${r.title}»${r.status === 'completed' ? '' : ` (до ${r.episode}-й)`}`).join(', ');
}

/** Подпись карточки тайтла: что это, почему, что смотрел из франшизы, когда выходит. */
export async function cardCaption(env: Env, userId: number, it: ReportItem) {
  let extra = '';
  try {
    const a = await getAnime(it.id);
    const tvs = a.viewingOrder.filter((v) => v.kind === 'ТВ');
    const idx = tvs.findIndex((v) => v.current);
    if (idx > 0) extra += `\nСезон ${idx + 1} по счёту`;
    if (a.episodes?.next) extra += `\nВыходит: ${fmtTime(a.episodes.next)} (Ташкент)`;
    else if (a.statusAlias?.startsWith('announce')) extra += `\nАнонс${a.year ? `, ${a.year}` : ''}`;
  } catch {
    /* карточка без доп. строк */
  }
  const hist = it.history || (await historyLine(env, userId, it.title, it.id));
  const why = it.why.length > 400 ? it.why.slice(0, 397) + '…' : it.why;
  return (
    `<b>${esc(it.title)}</b>\n${esc([it.kind, it.year, it.genres.join(', ')].filter(Boolean).join(' · '))}\n\n` +
    `${esc(why)}\n<i>${esc(hist)}</i>${esc(extra)}`
  );
}

export async function sendCard(env: Env, chatId: number, userId: number, it: ReportItem) {
  const caption = await cardCaption(env, userId, it);
  const kb: Btn[][] = [
    [{ text: '✓ Отслеживать', callback_data: `t:${it.id}` }, { text: 'Пропустить', callback_data: `s:${it.id}` }],
    [{ text: 'Открыть на Yummy Anime', url: yummyLink(it.url) }],
  ];
  if (it.poster) return tg(env, 'sendPhoto', { chat_id: chatId, photo: it.poster, caption, parse_mode: 'HTML', reply_markup: { inline_keyboard: kb } });
  return tg(env, 'sendMessage', { chat_id: chatId, text: caption, parse_mode: 'HTML', reply_markup: { inline_keyboard: kb } });
}

export async function notifyEpisode(env: Env, chatId: number, e: EntryRow, s: ScheduleItem | { episode: number }) {
  const ep = s.episode;
  const lag = ep - 1 - e.episode;
  const text =
    `Вышла ${ep}-я серия <b>${esc(e.title)}</b>` +
    (lag > 0 ? `\nТы на ${e.episode}-й, впереди ${lag + 1} ${plural(lag + 1, 'серия', 'серии', 'серий')}` : '');
  return tg(env, 'sendMessage', {
    chat_id: chatId,
    text,
    parse_mode: 'HTML',
    reply_markup: { inline_keyboard: [[{ text: '▶ Смотреть на Yummy Anime', url: yummyLink(e.url) }, { text: '+1 серия', callback_data: `p:${e.anime_id}` }]] },
  });
}

async function cmdNow(env: Env, chatId: number, userId: number) {
  const rows = (await env.DB.prepare("SELECT * FROM entries WHERE user_id = ? AND status = 'watching' ORDER BY updated_at DESC LIMIT 8").bind(userId).all<EntryRow>()).results;
  if (!rows.length) return tg(env, 'sendMessage', { chat_id: chatId, text: 'Сейчас ничего не смотришь. Найди тайтл: просто напиши его название.' });
  for (const e of rows) {
    await tg(env, 'sendMessage', {
      chat_id: chatId,
      text: `<b>${esc(e.title)}</b>\n${e.episode}${e.episodes_total ? ' из ' + e.episodes_total : ''} ${plural(e.episode, 'серия', 'серии', 'серий')} просмотрено`,
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: [[{ text: `▶ ${e.episode + 1}-я на Yummy`, url: yummyLink(e.url) }, { text: '+1 серия', callback_data: `p:${e.anime_id}` }]] },
    });
  }
}

async function cmdToday(env: Env, chatId: number, userId: number) {
  const watching = (await env.DB.prepare("SELECT * FROM entries WHERE user_id = ? AND status = 'watching' ORDER BY updated_at DESC LIMIT 3").bind(userId).all<EntryRow>()).results;
  const planned = (await env.DB.prepare("SELECT * FROM entries WHERE user_id = ? AND status = 'planned' ORDER BY COALESCE(episodes_total, 999) ASC LIMIT 2").bind(userId).all<EntryRow>()).results;
  const lines: string[] = [];
  for (const e of watching) {
    const left = e.episodes_aired || e.episodes_total ? (e.episodes_aired || e.episodes_total || 0) - e.episode : null;
    lines.push(`▶ <b>${esc(e.title)}</b>: ${e.episode + 1}-я серия${left !== null && left > 0 ? `, впереди ${left}` : ''}`);
  }
  for (const e of planned) lines.push(`＋ <b>${esc(e.title)}</b> из планов${e.episodes_total ? `, ${e.episodes_total} ${plural(e.episodes_total, 'серия', 'серии', 'серий')}` : ''}`);
  return tg(env, 'sendMessage', { chat_id: chatId, parse_mode: 'HTML', text: lines.length ? `Что включить сегодня:\n\n${lines.join('\n')}` : 'Пока нечего предложить: добавь что-нибудь в планы на сайте.' });
}

async function cmdCalendar(env: Env, chatId: number, userId: number) {
  const mine = new Set(
    (await env.DB.prepare("SELECT anime_id FROM entries WHERE user_id = ? AND status IN ('watching','planned','paused')").bind(userId).all<any>()).results.map((r: any) => r.anime_id),
  );
  const hidden = new Set((await env.DB.prepare("SELECT anime_id FROM dismissed WHERE user_id = ? AND kind = 'calendar'").bind(userId).all<any>()).results.map((r: any) => r.anime_id));
  const t = now();
  const week = (await schedule()).filter((s) => mine.has(s.id) && !hidden.has(s.id) && s.next > t && s.next < t + 7 * 86400).sort((a, b) => a.next - b.next);
  if (!week.length) return tg(env, 'sendMessage', { chat_id: chatId, text: 'На этой неделе у твоих тайтлов новых серий нет.' });
  const text = 'Твои серии на неделю (время ташкентское):\n\n' + week.map((s) => `${fmtTime(s.next)} — <b>${esc(s.title)}</b>, ${s.episode}-я`).join('\n');
  return tg(env, 'sendMessage', { chat_id: chatId, text, parse_mode: 'HTML' });
}

async function cmdSearch(env: Env, chatId: number, userId: number, q: string) {
  const res = (await search(q, 5)).slice(0, 3);
  if (!res.length) return tg(env, 'sendMessage', { chat_id: chatId, text: `По запросу «${q}» ничего не нашлось.` });
  for (const a of res) {
    const hist = await historyLine(env, userId, a.title, a.id);
    const caption = `<b>${esc(a.title)}</b>\n${esc([a.kind, a.year, a.genres.slice(0, 3).join(', ')].filter(Boolean).join(' · '))}\n<i>${esc(hist)}</i>`;
    const kb = [[{ text: 'В планы', callback_data: `t:${a.id}` }, { text: 'Смотрю', callback_data: `w:${a.id}` }], [{ text: 'Открыть на Yummy Anime', url: yummyLink(a.url) }]];
    if (a.poster) await tg(env, 'sendPhoto', { chat_id: chatId, photo: a.poster, caption, parse_mode: 'HTML', reply_markup: { inline_keyboard: kb } });
    else await tg(env, 'sendMessage', { chat_id: chatId, text: caption, parse_mode: 'HTML', reply_markup: { inline_keyboard: kb } });
  }
}

const HELP =
  'Команды:\n/now — что смотрю\n/today — что посмотреть сегодня\n/calendar — мои серии на неделю\n/search название — найти тайтл\n\nМожно просто написать название аниме.';

export async function handleUpdate(env: Env, u: any) {
  if (u.callback_query) return handleCallback(env, u.callback_query);
  const m = u.message;
  if (!m?.text || !m.chat) return;
  const chatId: number = m.chat.id;
  const text: string = m.text.trim();

  if (text.startsWith('/start')) {
    const code = text.split(/\s+/)[1];
    if (code) {
      const row = await env.DB.prepare('SELECT id, name FROM users WHERE tg_link_code = ? AND tg_link_expires > ?').bind(code.toUpperCase(), now()).first<any>();
      if (!row) return tg(env, 'sendMessage', { chat_id: chatId, text: 'Код не подошёл или устарел. Получи новый на сайте: Настройки → Telegram.' });
      await env.DB.prepare('UPDATE users SET tg_chat_id = NULL WHERE tg_chat_id = ?').bind(chatId).run();
      await env.DB.prepare('UPDATE users SET tg_chat_id = ?, tg_username = ?, tg_link_code = NULL WHERE id = ?').bind(chatId, m.from?.username ?? null, row.id).run();
      return tg(env, 'sendMessage', { chat_id: chatId, text: `Готово, ${row.name}! Аккаунт привязан. Буду писать о новых сериях и присылать отчёт по анонсам по понедельникам.\n\n${HELP}` });
    }
    return tg(env, 'sendMessage', { chat_id: chatId, text: `Привет! Это бот сайта Nya Anime.\nЧтобы привязать аккаунт, открой на сайте Настройки → Telegram и отправь сюда команду с кодом.\n\n${HELP}` });
  }
  const user = await userByChat(env, chatId);
  if (!user) return tg(env, 'sendMessage', { chat_id: chatId, text: 'Сначала привяжи аккаунт: на сайте Настройки → Telegram.' });
  if (text.startsWith('/now')) return cmdNow(env, chatId, user.id);
  if (text.startsWith('/today')) return cmdToday(env, chatId, user.id);
  if (text.startsWith('/calendar')) return cmdCalendar(env, chatId, user.id);
  if (text.startsWith('/help')) return tg(env, 'sendMessage', { chat_id: chatId, text: HELP });
  const q = text.startsWith('/search') ? text.replace(/^\/search\S*\s*/, '') : text.startsWith('/') ? '' : text;
  if (!q) return tg(env, 'sendMessage', { chat_id: chatId, text: HELP });
  return cmdSearch(env, chatId, user.id, q.slice(0, 80));
}

async function handleCallback(env: Env, cq: any) {
  const chatId: number = cq.message?.chat?.id;
  const user = chatId ? await userByChat(env, chatId) : null;
  const answer = (text: string) => tg(env, 'answerCallbackQuery', { callback_query_id: cq.id, text });
  if (!user) return answer('Аккаунт не привязан');
  if (String(cq.data || '').startsWith('r:')) return reportCallback(env, cq, user.id, chatId, answer);
  const [act, idStr] = String(cq.data || '').split(':');
  const id = Number(idStr);
  if (!id) return answer('Не понял');
  const t = now();
  const done = async (label: string) => {
    // Под карточкой оставляем только ссылку и отметку о решении
    const kb = (cq.message?.reply_markup?.inline_keyboard || []).flat().filter((b: Btn) => b.url);
    await tg(env, 'editMessageReplyMarkup', { chat_id: chatId, message_id: cq.message.message_id, reply_markup: { inline_keyboard: [[{ text: label, callback_data: 'noop:0' }], ...(kb.length ? [kb] : [])] } });
    return answer(label);
  };
  if (act === 't' || act === 'w') {
    const a = await getAnime(id);
    await upsertEntry(env, user.id, a, { status: act === 'w' ? 'watching' : 'planned', notify: true });
    await env.DB.prepare('INSERT OR REPLACE INTO decisions (user_id, anime_id, decision, created_at) VALUES (?, ?, ?, ?)').bind(user.id, id, 'track', t).run();
    return done(act === 'w' ? '✓ Смотришь' : '✓ Отслеживаешь');
  }
  if (act === 's') {
    await env.DB.prepare('INSERT OR REPLACE INTO decisions (user_id, anime_id, decision, created_at) VALUES (?, ?, ?, ?)').bind(user.id, id, 'skip', t).run();
    return done('Пропущено');
  }
  if (act === 'p') {
    const e = await env.DB.prepare('SELECT * FROM entries WHERE user_id = ? AND anime_id = ?').bind(user.id, id).first<EntryRow>();
    if (!e) return answer('Тайтла нет в трекере');
    const r = await upsertEntry(env, user.id, entryAsAnime(e) as any, { episode: e.episode + 1 });
    return answer(`Отмечено: ${r.episode}-я серия`);
  }
  return answer('');
}
