import type { Guide } from '../../shared/types';

/** Полоса арок: просмотренное красным, текущая арка полупрозрачной, жёлтые метки — филлеры. */
export function ArcBar({ guide, episode, height = 10 }: { guide: Pick<Guide, 'arcs' | 'fillers' | 'total'>; episode: number; height?: number }) {
  const total = guide.total || guide.arcs.at(-1)?.to || 0;
  if (!total) return null;
  const arcs = guide.arcs.length ? guide.arcs : [{ name: '', from: 1, to: total }];
  return (
    <div style={{ position: 'relative', flex: 1, display: 'flex', gap: 3, height }} aria-hidden="true">
      {arcs.map((a, i) => {
        const len = a.to - a.from + 1;
        const done = Math.max(0, Math.min(len, episode - a.from + 1));
        const cur = episode >= a.from - 1 && episode < a.to;
        const r = height / 2;
        const radius = `${i === 0 ? r : 0}px ${i === arcs.length - 1 ? r : 0}px ${i === arcs.length - 1 ? r : 0}px ${i === 0 ? r : 0}px`;
        return (
          <div key={i} title={a.name ? `${a.name}: ${a.from}–${a.to}` : undefined} style={{ flex: len, background: cur ? '#ff5a6e59' : '#ffffff38', borderRadius: radius, overflow: 'hidden', position: 'relative' }}>
            <div style={{ position: 'absolute', inset: 0, width: `${(done / len) * 100}%`, background: 'var(--accent)' }} />
          </div>
        );
      })}
      {guide.fillers.slice(0, 80).map((f) => (
        <div key={f.ep} style={{ position: 'absolute', top: -3, left: `${((f.ep - 0.5) / total) * 100}%`, width: 3, height: height + 6, borderRadius: 2, background: 'var(--yellow)' }} />
      ))}
    </div>
  );
}

/** Подпись под полосой: текущая арка и сколько до её конца. */
export function arcLine(guide: Pick<Guide, 'arcs'> | null, episode: number) {
  if (!guide?.arcs.length) return null;
  const a = guide.arcs.find((x) => episode + 1 >= x.from && episode + 1 <= x.to);
  if (!a) return null;
  const left = a.to - episode;
  return `Арка «${a.name}» · до её конца ${left} ${left % 10 === 1 && left % 100 !== 11 ? 'серия' : left % 10 >= 2 && left % 10 <= 4 && (left % 100 < 10 || left % 100 >= 20) ? 'серии' : 'серий'}`;
}
