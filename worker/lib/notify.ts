// Отчёт по анонсам в Telegram — одна карточка-карусель.
// После «Отслеживать» или «Пропустить» та же карточка показывает следующий тайтл, в чате нет мусора.
import type { Env } from '../env';
import type { ReportItem } from '../../shared/types';
import { yummyLink } from '../../shared/types';
import { now } from './http';
import { cardCaption, tg } from './telegram';
import { getAnime } from './yani';
import { getEntry, upsertEntry } from './entries';

type Rep = { id: number; items: ReportItem[] };

const decided = async (env: Env, userId: number) =>
  new Map(
    (await env.DB.prepare('SELECT anime_id, decision FROM decisions WHERE user_id = ?').bind(userId).all<any>()).results.map((r: any) => [r.anime_id as number, r.decision as string]),
  );

/** Следующий тайтл без решения: сначала после текущего, потом с начала. -1 — всё решено. */
function nextOpen(items: ReportItem[], dec: Map<number, string>, from: number) {
  for (let i = from; i < items.length; i++) if (!dec.has(items[i].id)) return i;
  for (let i = 0; i < Math.min(from, items.length); i++) if (!dec.has(items[i].id)) return i;
  return -1;
}

function poster(env: Env, it?: ReportItem) {
  return it?.poster || `${env.SITE_URL.replace(/\/$/, '')}/no-poster.png`;
}

/** Содержимое карточки для idx; idx = -1 — итог. */
async function view(env: Env, userId: number, rep: Rep, idx: number, dec: Map<number, string>) {
  const site = `${env.SITE_URL.replace(/\/$/, '')}/reports`;
  if (idx < 0) {
    const ids = new Set(rep.items.map((i) => i.id));
    const track = [...dec].filter(([id, d]) => ids.has(id) && d === 'track').length;
    const skip = [...dec].filter(([id, d]) => ids.has(id) && d === 'skip').length;
    const tracked = rep.items.filter((i) => dec.get(i.id) === 'track').slice(0, 10).map((i) => '• ' + i.title.replace(/[<>&]/g, '')).join('\n');
    return {
      photo: poster(env, rep.items.find((i) => dec.get(i.id) === 'track') || rep.items[0]),
      caption: `<b>Анонсы недели разобраны</b>\nОтслеживаешь: ${track} · пропущено: ${skip}${tracked ? `\n\n${tracked}` : ''}\n\nНапомню в Telegram, когда выйдут серии.`,
      kb: [[{ text: 'Изменить решения на сайте', url: site }]],
    };
  }
  const it = rep.items[idx];
  const left = rep.items.filter((i) => !dec.has(i.id)).length;
  const head = `<b>Анонсы недели</b> · ${idx + 1} из ${rep.items.length}${left ? ` · осталось решить ${left}` : ''}\n\n`;
  const nav = [];
  if (idx > 0) nav.push({ text: '←', callback_data: `r:${rep.id}:${idx}:b` });
  nav.push({ text: 'Yummy Anime', url: yummyLink(it.url) });
  if (rep.items.length > 1) nav.push({ text: 'Позже →', callback_data: `r:${rep.id}:${idx}:n` });
  const d = dec.get(it.id);
  return {
    photo: poster(env, it),
    caption: head + (await cardCaption(env, userId, it)) + (d ? `\n\n${d === 'track' ? '✓ Отслеживаешь' : 'Пропущено'}` : ''),
    kb: [
      [
        { text: d === 'track' ? '✓ Отслеживаю' : 'Отслеживать', callback_data: `r:${rep.id}:${idx}:t` },
        { text: d === 'skip' ? '✓ Пропущено' : 'Пропустить', callback_data: `r:${rep.id}:${idx}:s` },
      ],
      nav,
    ],
  };
}

/** Присылает отчёт одной карточкой. Старую карточку отчёта удаляет, чтобы не копились. */
export async function sendReport(env: Env, chatId: number, userId: number, rep: Rep) {
  const old = (await env.DB.prepare('SELECT tg_message_id FROM reports WHERE user_id = ? AND tg_message_id IS NOT NULL').bind(userId).all<any>()).results;
  for (const o of old) await tg(env, 'deleteMessage', { chat_id: chatId, message_id: o.tg_message_id }).catch(() => null);
  await env.DB.prepare('UPDATE reports SET tg_message_id = NULL WHERE user_id = ?').bind(userId).run();

  if (!rep.items.length) {
    const r = await tg(env, 'sendMessage', { chat_id: chatId, text: 'На этой неделе новых анонсов под твой вкус нет.' });
    if (!r?.ok) throw new Error('Telegram: ' + (r?.description || 'не ответил'));
    return 0;
  }
  const dec = await decided(env, userId);
  const v = await view(env, userId, rep, nextOpen(rep.items, dec, 0), dec);
  let r = await tg(env, 'sendPhoto', { chat_id: chatId, photo: v.photo, caption: v.caption, parse_mode: 'HTML', reply_markup: { inline_keyboard: v.kb } });
  // Telegram не смог скачать постер — шлём без картинки
  if (!r?.ok && /photo|image|file|URL/i.test(r?.description || ''))
    r = await tg(env, 'sendPhoto', { chat_id: chatId, photo: poster(env), caption: v.caption, parse_mode: 'HTML', reply_markup: { inline_keyboard: v.kb } });
  if (!r?.ok) throw new Error('Telegram: ' + (r?.description || 'не ответил'));
  await env.DB.prepare('UPDATE reports SET sent_at = ?, tg_message_id = ? WHERE id = ?').bind(now(), r.result.message_id, rep.id).run();
  return rep.items.length;
}

/** Кнопки карточки: r:<отчёт>:<номер>:<t|s|n|b>. */
export async function reportCallback(env: Env, cq: any, userId: number, chatId: number, answer: (t: string) => Promise<any>) {
  const [, rid, idxStr, act] = String(cq.data).split(':');
  const row = await env.DB.prepare('SELECT id, data FROM reports WHERE id = ? AND user_id = ?').bind(Number(rid), userId).first<any>();
  if (!row) return answer('Этот отчёт устарел');
  const rep: Rep = { id: row.id, items: JSON.parse(row.data) };
  let idx = Math.min(Number(idxStr) || 0, rep.items.length - 1);
  const it = rep.items[idx];
  if (!it) return answer('');
  let note = '';
  if (act === 't' || act === 's') {
    await env.DB.prepare('INSERT OR REPLACE INTO decisions (user_id, anime_id, decision, created_at) VALUES (?, ?, ?, ?)')
      .bind(userId, it.id, act === 't' ? 'track' : 'skip', now())
      .run();
    if (act === 't' && !(await getEntry(env, userId, it.id))) {
      const a = await getAnime(it.id).catch(() => null);
      if (a) await upsertEntry(env, userId, a, { status: 'planned', notify: true });
    }
    note = act === 't' ? 'Отслеживаешь' : 'Пропущено';
  }
  const dec = await decided(env, userId);
  if (act === 'b') idx = Math.max(0, idx - 1);
  else if (act === 'n') idx = (idx + 1) % rep.items.length;
  else idx = nextOpen(rep.items, dec, idx + 1);
  const v = await view(env, userId, rep, idx, dec);
  const r = await tg(env, 'editMessageMedia', {
    chat_id: chatId,
    message_id: cq.message.message_id,
    media: { type: 'photo', media: v.photo, caption: v.caption, parse_mode: 'HTML' },
    reply_markup: { inline_keyboard: v.kb },
  });
  if (!r?.ok && /photo|image|file|URL/i.test(r?.description || ''))
    await tg(env, 'editMessageMedia', { chat_id: chatId, message_id: cq.message.message_id, media: { type: 'photo', media: poster(env), caption: v.caption, parse_mode: 'HTML' }, reply_markup: { inline_keyboard: v.kb } });
  return answer(note);
}
