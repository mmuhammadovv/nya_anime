import { Link } from 'react-router-dom';
import type { AnimeCard, Status } from '../../shared/types';
import { STATUS_LABEL, yummyLink } from '../../shared/types';
import { I, Poster } from './ui';

export type Mine = { status: Status; episode: number } | null;
const PILL: Record<Status, [string, string]> = {
  watching: ['var(--accent)', '#fff'],
  planned: ['#ffffffe6', 'var(--bg)'],
  completed: ['var(--green)', 'var(--green-bg)'],
  paused: ['#ffffff33', '#fff'],
  dropped: ['#00000099', 'var(--muted)'],
};

export const metaLine = (a: Pick<AnimeCard, 'kind' | 'year' | 'episodes' | 'genres'>, genres = 1) =>
  [a.kind, a.year, a.episodes?.count ? `${a.episodes.count} эп.` : null, ...a.genres.slice(0, genres)].filter(Boolean).join(' · ');

/** Карточка для сетки: постер с оценкой и моим статусом. */
export function AnimeTile({ a, mine }: { a: AnimeCard; mine?: Mine }) {
  const total = a.episodes?.count || a.episodes?.aired || 0;
  return (
    <Link to={'/anime/' + a.url} className="col tile" style={{ gap: 10, minWidth: 0 }}>
      <span className="pz" style={{ position: 'relative', borderRadius: 16, display: 'block', boxShadow: '0 12px 30px #00000059' }}>
        <Poster src={a.poster} alt={'Постер «' + a.title + '»'} />
        {a.rating ? (
          <span className="chip" style={{ position: 'absolute', left: 10, top: 10, height: 28, padding: '0 10px', gap: 4, fontSize: 13, background: '#000000a6', backdropFilter: 'blur(8px)' }}>
            <I.star size={13} style={{ color: 'var(--yellow)' }} />{a.rating.toFixed(1)}
          </span>
        ) : null}
        {mine ? (
          <span className="chip" style={{ position: 'absolute', left: 10, bottom: mine.status === 'watching' ? 16 : 10, height: 28, padding: '0 10px', fontSize: 13, fontWeight: 700, background: PILL[mine.status][0], color: PILL[mine.status][1] }}>
            {STATUS_LABEL[mine.status]}{mine.status === 'watching' ? ` · ${mine.episode}` : ''}
          </span>
        ) : null}
        {mine?.status === 'watching' && total ? (
          <span style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 5, background: '#00000080' }}>
            <span style={{ display: 'block', height: '100%', width: `${Math.min(100, (mine.episode / total) * 100)}%`, background: 'var(--accent)' }} />
          </span>
        ) : null}
      </span>
      <span className="clamp2" style={{ fontWeight: 700, fontSize: 16, lineHeight: 1.3 }}>{a.title}</span>
      <span style={{ fontSize: 14, color: 'var(--muted)', marginTop: -4 }}>{metaLine(a)}</span>
    </Link>
  );
}

/** Строка для списка. */
export function AnimeRow({ a, mine, extra }: { a: AnimeCard; mine?: Mine; extra?: React.ReactNode }) {
  return (
    <div className="card lift row" style={{ gap: 16, padding: 10, borderRadius: 18 }}>
      <Link to={'/anime/' + a.url} className="pz" style={{ width: 64, borderRadius: 10, flexShrink: 0 }}>
        <Poster src={a.poster} alt="" />
      </Link>
      <div className="grow col" style={{ gap: 4 }}>
        <Link to={'/anime/' + a.url} className="ellipsis" style={{ fontWeight: 700, fontSize: 17 }}>{a.title}</Link>
        <span style={{ fontSize: 14, color: 'var(--muted)' }}>{metaLine(a, 3)}</span>
        {extra}
      </div>
      {a.rating ? <span className="row" style={{ gap: 4, fontWeight: 700, width: 60 }}><I.star size={14} style={{ color: 'var(--yellow)' }} />{a.rating.toFixed(1)}</span> : null}
      {mine ? <span className="chip" style={{ background: PILL[mine.status][0], color: PILL[mine.status][1], height: 30, fontSize: 13 }}>{STATUS_LABEL[mine.status]}</span> : null}
      <a className="btn primary" href={yummyLink(a.url)} target="_blank" rel="noreferrer" aria-label={'Смотреть «' + a.title + '» на Yummy Anime'} style={{ width: 44, height: 44, padding: 0, boxShadow: 'none' }}><I.play size={16} /></a>
    </div>
  );
}
