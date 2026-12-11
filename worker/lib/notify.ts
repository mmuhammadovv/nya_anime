import type { Env } from '../env';
import type { ReportItem } from '../../shared/types';
import { now } from './http';
import { sendCard, tg } from './telegram';

/** Отправляет отчёт в Telegram: заголовок и до 8 карточек с кнопками. */
export async function sendReport(env: Env, chatId: number, userId: number, rep: { id: number; items: ReportItem[] }) {
  if (!rep.items.length) {
    await tg(env, 'sendMessage', { chat_id: chatId, text: 'На этой неделе новых анонсов под твой вкус нет.' });
    return 0;
  }
  const cont = rep.items.filter((i) => i.group === 'continuation').length;
  const head = await tg(env, 'sendMessage', {
    chat_id: chatId,
    text: `Отчёт по анонсам за неделю: ${rep.items.length} тайтлов${cont ? `, из них ${cont} — продолжения того, что ты смотрел` : ''}. Решай по каждому: отслеживать или пропустить.`,
  });
  if (!head?.ok) throw new Error('Telegram: ' + (head?.description || 'не ответил'));
  // Не больше 8 карточек за раз, остальное — на сайте
  for (const it of rep.items.slice(0, 8)) await sendCard(env, chatId, userId, it).catch(() => null);
  if (rep.items.length > 8) await tg(env, 'sendMessage', { chat_id: chatId, text: `Ещё ${rep.items.length - 8} — на сайте: ${env.SITE_URL}/reports` });
  await env.DB.prepare('UPDATE reports SET sent_at = ? WHERE id = ?').bind(now(), rep.id).run();
  return rep.items.length;
}
