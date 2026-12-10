import type { Entry } from '../../shared/types';
import { countdown, plural } from './format';

export type SchedMap = Record<number, { next: number; episode: number }>;

/** Состояние «что с сериями»: можно смотреть / N новых / ждать. */
export function epState(e: Entry, sched: SchedMap, nowSec: number) {
  const aired = e.episodesAired ?? e.episodesTotal ?? 0;
  const avail = aired - e.episode;
  if (e.episodesTotal && e.episode >= e.episodesTotal) return { tone: 'wait' as const, text: 'Всё просмотрено' };
  // Вышедший целиком тайтл: «новых» серий нет, просто можно продолжать
  const released = !!e.episodesTotal && aired >= e.episodesTotal;
  if (avail >= 2 && !released) return { tone: 'news' as const, text: `${avail} ${plural(avail, 'новая серия', 'новые серии', 'новых серий')}` };
  if (avail >= 1) return { tone: 'ok' as const, text: `Можно смотреть ${e.episode + 1}-ю` };
  const s = sched[e.animeId];
  if (s) return { tone: 'wait' as const, text: `${s.episode}-я через ${countdown(s.next - nowSec)}` };
  return { tone: 'wait' as const, text: 'Ждём новые серии' };
}

export const TONE: Record<'ok' | 'news' | 'wait', React.CSSProperties> = {
  ok: { background: 'var(--green)', color: 'var(--green-bg)' },
  news: { background: 'var(--accent)', color: '#fff' },
  wait: { background: '#ffffff21', color: 'var(--text-2)' },
};

export const fullPoster = (p: string | null | undefined) =>
  p ? p.replace('/posters/big/', '/posters/full/').replace(/\.webp$/, '.jpg') : null;
