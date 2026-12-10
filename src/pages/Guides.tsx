import { Link } from 'react-router-dom';
import { ErrorBox, Poster, Skeleton, useLoad } from '../components/ui';
import { api } from '../lib/api';
import { plural } from '../lib/format';

type G = { animeId: number; title: string | null; poster: string | null; url: string | null; total: number | null; arcs: number; fillers: number; source: string; updatedAt: number };

export default function Guides() {
  const r = useLoad(() => api.get<{ items: G[] }>('/api/guides'), []);
  const items = (r.data?.items || []).filter((g) => g.title && g.url && (g.arcs || g.fillers));
  return (
    <main className="wrap col" style={{ gap: 22 }}>
      <div className="col" style={{ gap: 10, maxWidth: 760 }}>
        <h1 className="h1">Гайды</h1>
        <p style={{ margin: 0, fontSize: 17, color: 'var(--text-2)', lineHeight: 1.55 }}>
          Как смотреть длинные тайтлы: арки, филлеры, которые можно пропустить, и порядок сезонов и фильмов.
          Гайд собирается сам, когда открываешь страницу тайтла: найди его через поиск сверху.
        </p>
      </div>
      {r.error ? <ErrorBox text={r.error} retry={r.reload} /> : null}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 14 }}>
        {r.loading && !r.data ? [0, 1, 2, 3].map((i) => <Skeleton key={i} h={150} r={20} />) : null}
        {items.map((g) => (
          <Link key={g.animeId} to={'/anime/' + g.url} className="card lift row" style={{ gap: 18, padding: 14, borderRadius: 20 }}>
            <Poster src={g.poster} alt="" style={{ width: 84, borderRadius: 12, flexShrink: 0 }} />
            <span className="col grow" style={{ gap: 6 }}>
              <span style={{ fontWeight: 700, fontSize: 18, lineHeight: 1.25 }} className="clamp2">{g.title}</span>
              <span style={{ fontSize: 14, color: 'var(--muted)' }}>
                {[g.total ? `${g.total} ${plural(g.total, 'серия', 'серии', 'серий')}` : null, g.arcs ? `${g.arcs} ${plural(g.arcs, 'арка', 'арки', 'арок')}` : null, g.fillers ? `${g.fillers} можно пропустить` : null].filter(Boolean).join(' · ')}
              </span>
              <span className="chip" style={{ alignSelf: 'flex-start', height: 26, fontSize: 12, marginTop: 4 }}>{g.source === 'archive' ? 'Проверенный' : g.source === 'ai' ? 'Собран автоматически' : 'По данным MyAnimeList'}</span>
            </span>
          </Link>
        ))}
      </div>
      {r.data && !items.length ? <div className="empty">Готовых гайдов пока нет. Открой длинный тайтл, например «Наруто» или «Ван-Пис», и гайд соберётся.</div> : null}
    </main>
  );
}
