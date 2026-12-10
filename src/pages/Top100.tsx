import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import type { Status, Top100Item } from '../../shared/types';
import { STATUS_LABEL, yummyLink } from '../../shared/types';
import { ErrorBox, I, Poster, Skeleton, Switch, useLoad, useToast } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';

type Item = Top100Item & { mine: { status: Status; episode: number } | null };

export default function Top100() {
  const { user } = useAuth();
  const toast = useToast();
  const r = useLoad(() => api.get<{ items: Item[] }>('/api/top100'), [user?.id]);
  const [hooks, setHooks] = useState(false);
  const [hide, setHide] = useState(false);
  const [genre, setGenre] = useState('');
  const items = r.data?.items || [];
  const genres = useMemo(() => {
    const m = new Map<string, number>();
    for (const t of items) for (const g of t.genres) if (!['Сёнэн', 'Сэйнэн', 'Сёдзё', 'Дзёсэй'].includes(g)) m.set(g, (m.get(g) || 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([g]) => g);
  }, [items]);
  const watched = (t: Item) => t.mine?.status === 'completed' || (!user && t.watched);
  const list = items.filter((t) => (!hooks || t.hooks === 'Да') && (!hide || !watched(t)) && (!genre || t.genres.includes(genre)));

  const plan = async (t: Item) => {
    if (!user) return toast({ text: 'Войди, чтобы добавлять в планы', action: { label: 'Войти', run: () => (location.href = '/login?next=/top100') } });
    try {
      await api.put('/api/entries/' + t.id, { status: 'planned' });
      r.setData((d) => d && { items: d.items.map((x) => (x.id === t.id ? { ...x, mine: { status: 'planned', episode: 0 } } : x)) });
      toast(`«${t.title}» в планах`);
    } catch (e: any) { toast(e.message); }
  };

  return (
    <main className="wrap col" style={{ gap: 22 }}>
      <div className="row" style={{ alignItems: 'flex-end', gap: 16 }}>
        <h1 className="h1">Топ-100</h1>
        <span className="muted" style={{ fontSize: 16, paddingBottom: 4 }}>Личный список с заметками: почему стоит смотреть и цепляет ли сразу</span>
      </div>
      <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
        <button className="switch-btn" aria-pressed={hooks} onClick={() => setHooks(!hooks)}><Switch on={hooks} />Цепляет с 1-й серии</button>
        <button className="switch-btn" aria-pressed={hide} onClick={() => setHide(!hide)}><Switch on={hide} />Скрыть просмотренные</button>
        <span style={{ width: 1, height: 28, background: 'var(--line)', margin: '0 4px' }} />
        <button className="pill-toggle" aria-pressed={!genre} onClick={() => setGenre('')}>Все жанры</button>
        {genres.map((g) => <button key={g} className="pill-toggle" aria-pressed={genre === g} onClick={() => setGenre(genre === g ? '' : g)}>{g}</button>)}
      </div>
      {r.error ? <ErrorBox text={r.error} retry={r.reload} /> : null}
      <ol className="col" style={{ gap: 10, listStyle: 'none', margin: 0, padding: 0 }}>
        {r.loading && !r.data ? Array.from({ length: 6 }, (_, i) => <Skeleton key={i} h={150} r={20} />) : null}
        {list.map((t) => (
          <li key={t.id} className="card lift" style={{ display: 'grid', gridTemplateColumns: '56px 90px minmax(0, 1fr) 190px', gap: 20, alignItems: 'center', padding: '14px 18px 14px 12px', borderRadius: 20 }}>
            <span style={{ fontSize: 30, fontWeight: 800, textAlign: 'center', color: t.rank <= 10 ? 'var(--accent-soft)' : 'var(--muted-2)' }}>{t.rank}</span>
            <Link to={'/anime/' + t.url} className="pz" style={{ borderRadius: 12 }}><Poster src={t.poster} alt={'Постер «' + t.title + '»'} /></Link>
            <div className="col" style={{ gap: 6, minWidth: 0 }}>
              <Link to={'/anime/' + t.url} style={{ fontWeight: 700, fontSize: 19, lineHeight: 1.25 }}>{t.title}</Link>
              <span style={{ fontSize: 14, color: 'var(--muted)' }}>{[t.type, t.year, t.episodes, t.genres.slice(0, 3).join(', ')].filter(Boolean).join(' · ')}</span>
              <p className="clamp2" style={{ margin: 0, fontSize: 15, color: 'var(--text-2)', lineHeight: 1.45 }}>{t.why}</p>
              <span className="row" style={{ gap: 14, fontSize: 14 }}>
                <span className="row" style={{ gap: 4, fontWeight: 700 }}><I.star size={13} style={{ color: 'var(--yellow)' }} />{t.mal.toFixed(2)}<span className="muted" style={{ fontWeight: 500 }}>MAL</span></span>
                <span style={{ color: t.hooks === 'Да' ? 'var(--green)' : 'var(--muted)', fontWeight: 600 }}>{t.hooks === 'Да' ? 'Цепляет сразу' : t.hooks === 'Средне' ? 'Раскачивается пару серий' : 'Раскачивается долго'}</span>
                {t.note ? <span className="faint">{t.note}</span> : null}
              </span>
            </div>
            <div className="col" style={{ gap: 8, alignItems: 'stretch' }}>
              <a className="btn primary sm" href={yummyLink(t.url)} target="_blank" rel="noreferrer" style={{ boxShadow: 'none' }}><I.play size={14} />Yummy Anime</a>
              {t.mine ? (
                <span className="chip outline" style={{ justifyContent: 'center', height: 38 }}>{STATUS_LABEL[t.mine.status]}{t.mine.status === 'watching' ? ` · ${t.mine.episode}` : ''}</span>
              ) : watched(t) ? (
                <span className="chip green" style={{ justifyContent: 'center', height: 38 }}>Просмотрено</span>
              ) : (
                <button className="btn ghost sm" onClick={() => plan(t)}><I.plus size={14} />В планы</button>
              )}
            </div>
          </li>
        ))}
        {r.data && !list.length ? <div className="empty">Под эти фильтры ничего нет.</div> : null}
      </ol>
    </main>
  );
}
