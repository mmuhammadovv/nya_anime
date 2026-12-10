import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { AnimeCard } from '../../shared/types';
import { AnimeRow, AnimeTile, type Mine } from '../components/AnimeTile';
import { ErrorBox, I, Skeleton, Switch } from '../components/ui';
import { api, qs } from '../lib/api';
import { useAuth } from '../lib/auth';

type Item = AnimeCard & { hooks: string | null; mine: Mine };
const PAGE = 36;
const LENS = [
  ['', 'Любая'],
  ['0-13', 'до 13'],
  ['14-30', '14–30'],
  ['31-100', '31–100'],
  ['101-', '100+'],
] as const;
const TYPES = [['tv', 'Сериал'], ['movie', 'Фильм'], ['ova', 'OVA'], ['ona', 'ONA'], ['special', 'Спешл']] as const;
const STATUS = [['released', 'Вышел'], ['ongoing', 'Онгоинг'], ['announcement', 'Анонс']] as const;
const SORTS = [['top', 'По популярности'], ['rating', 'По оценке'], ['views', 'По просмотрам'], ['year', 'Сначала новые'], ['title', 'По названию']] as const;
const RATINGS = ['', '7', '7.5', '8', '8.5', '9'];

export default function Catalog() {
  const { user } = useAuth();
  const [sp, setSp] = useSearchParams();
  const [genres, setGenres] = useState<{ id: number; title: string }[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [more, setMore] = useState(true);
  const [offset, setOffset] = useState(PAGE);
  const [view, setView] = useState<'grid' | 'list'>(() => (localStorage.getItem('catalog.view') as any) || 'grid');

  useEffect(() => {
    api.get<{ genres: { id: number; title: string }[] }>('/api/genres').then((r) => setGenres(r.genres)).catch(() => {});
  }, []);

  const f = {
    genres: sp.getAll('genres'),
    types: sp.getAll('types'),
    status: sp.getAll('status'),
    len: sp.get('len') || '',
    sort: sp.get('sort') || 'top',
    min: sp.get('min_rating') || '',
    from: sp.get('from_year') || '',
    to: sp.get('to_year') || '',
    hooks: sp.get('hooks') === '1',
    hide: sp.get('hide_watched') === '1',
  };
  const key = sp.toString();

  const query = (offset: number) => {
    const [ef, et] = f.len ? f.len.split('-') : ['', ''];
    return qs({
      sort: f.sort, genres: f.genres, types: f.types, status: f.status, ep_from: ef, ep_to: et,
      min_rating: f.min, from_year: f.from, to_year: f.to, hooks: f.hooks, hide_watched: f.hide, limit: PAGE, offset,
    });
  };

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    api.get<{ items: Item[] }>('/api/anime/catalog' + query(0))
      .then((r) => { if (!alive) return; setItems(r.items); setOffset(PAGE); setMore(r.items.length > 0 || f.hooks || f.hide); })
      .catch((e) => alive && setError(e.message))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const loadMore = async () => {
    setLoading(true);
    try {
      const r = await api.get<{ items: Item[] }>('/api/anime/catalog' + query(offset));
      const seen = new Set(items.map((x) => x.id));
      const fresh = r.items.filter((x) => !seen.has(x.id));
      setItems([...items, ...fresh]);
      setOffset(offset + PAGE);
      setMore(offset < 3000 && (r.items.length > 0 || f.hooks || f.hide));
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  const set = (k: string, v: string | string[] | boolean) => {
    const n = new URLSearchParams(sp);
    n.delete(k);
    if (Array.isArray(v)) v.forEach((x) => n.append(k, x));
    else if (v === true) n.set(k, '1');
    else if (v) n.set(k, v);
    setSp(n, { replace: true });
  };
  const toggle = (k: 'genres' | 'types' | 'status', v: string) => set(k, f[k].includes(v) ? f[k].filter((x) => x !== v) : [...f[k], v]);

  const active = useMemo(() => {
    const out: { label: string; off: () => void }[] = [];
    if (f.hooks) out.push({ label: 'Цепляет с 1-й серии', off: () => set('hooks', false) });
    for (const g of f.genres) out.push({ label: genres.find((x) => String(x.id) === g)?.title || g, off: () => toggle('genres', g) });
    for (const t of f.types) out.push({ label: TYPES.find((x) => x[0] === t)?.[1] || t, off: () => toggle('types', t) });
    for (const s of f.status) out.push({ label: STATUS.find((x) => x[0] === s)?.[1] || s, off: () => toggle('status', s) });
    if (f.len) out.push({ label: 'Серий: ' + LENS.find((x) => x[0] === f.len)?.[1], off: () => set('len', '') });
    if (f.min) out.push({ label: 'Оценка от ' + f.min, off: () => set('min_rating', '') });
    if (f.from || f.to) out.push({ label: `Годы ${f.from || '…'}–${f.to || '…'}`, off: () => { const n = new URLSearchParams(sp); n.delete('from_year'); n.delete('to_year'); setSp(n, { replace: true }); } });
    if (f.hide) out.push({ label: 'Без просмотренных', off: () => set('hide_watched', false) });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, genres]);

  return (
    <main className="wrap" style={{ display: 'grid', gridTemplateColumns: '272px minmax(0, 1fr)', gap: 32, alignItems: 'start' }}>
      <aside aria-label="Фильтры" className="card col" style={{ padding: 22, gap: 22, position: 'sticky', top: 16 }}>
        <div className="row">
          <h2 className="h3" style={{ fontSize: 22 }}>Фильтры</h2>
          {active.length ? <button className="link" style={{ marginLeft: 'auto' }} onClick={() => setSp(new URLSearchParams(f.sort !== 'top' ? { sort: f.sort } : {}), { replace: true })}>Сбросить</button> : null}
        </div>
        <button className="row" aria-pressed={f.hooks} onClick={() => set('hooks', !f.hooks)} style={{ gap: 12, padding: 14, borderRadius: 16, border: 0, background: f.hooks ? 'var(--accent-bg)' : '#ffffff0d', cursor: 'pointer', textAlign: 'left' }}>
          <Switch on={f.hooks} />
          <span className="col" style={{ gap: 2 }}>
            <span style={{ fontWeight: 700 }}>Цепляет с 1-й серии</span>
            <span style={{ fontSize: 14, color: 'var(--muted)' }}>По Топ-100: затягивает сразу</span>
          </span>
        </button>
        <Group title="Жанры">
          <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
            {genres.map((g) => <button key={g.id} className="pill-toggle" aria-pressed={f.genres.includes(String(g.id))} onClick={() => toggle('genres', String(g.id))} style={{ height: 32, padding: '0 12px', fontSize: 13 }}>{g.title}</button>)}
          </div>
        </Group>
        <Group title="Серий">
          <div className="seg" role="radiogroup" aria-label="Длина" style={{ display: 'flex', flexWrap: 'wrap' }}>
            {LENS.map(([v, l]) => <button key={v} role="radio" aria-checked={f.len === v} onClick={() => set('len', v)} style={{ height: 32, padding: '0 10px', fontSize: 13 }}>{l}</button>)}
          </div>
        </Group>
        <Group title="Тип">
          <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
            {TYPES.map(([v, l]) => <button key={v} className="pill-toggle" aria-pressed={f.types.includes(v)} onClick={() => toggle('types', v)} style={{ height: 32, fontSize: 13 }}>{l}</button>)}
          </div>
        </Group>
        <Group title="Статус">
          <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
            {STATUS.map(([v, l]) => <button key={v} className="pill-toggle" aria-pressed={f.status.includes(v)} onClick={() => toggle('status', v)} style={{ height: 32, fontSize: 13 }}>{l}</button>)}
          </div>
        </Group>
        <Group title="Оценка на Yummy">
          <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
            {RATINGS.map((v) => <button key={v} className="pill-toggle" aria-pressed={f.min === v} onClick={() => set('min_rating', v)} style={{ height: 32, fontSize: 13 }}>{v ? 'от ' + v : 'Любая'}</button>)}
          </div>
        </Group>
        <Group title="Годы">
          <div className="row" style={{ gap: 8 }}>
            <YearInput value={f.from} placeholder="1990" onSave={(v) => set('from_year', v)} label="С года" />
            <span className="muted">—</span>
            <YearInput value={f.to} placeholder={String(new Date().getFullYear())} onSave={(v) => set('to_year', v)} label="По год" />
          </div>
        </Group>
        {user ? (
          <button className="row" aria-pressed={f.hide} onClick={() => set('hide_watched', !f.hide)} style={{ gap: 12, border: 0, background: 'none', cursor: 'pointer', padding: 0, fontWeight: 600, textAlign: 'left' }}>
            <Switch on={f.hide} />Скрыть просмотренные
          </button>
        ) : null}
      </aside>

      <section className="col" style={{ gap: 22, minWidth: 0 }}>
        <div className="row" style={{ gap: 14 }}>
          <h1 className="h1">Каталог</h1>
          <select className="field" aria-label="Сортировка" value={f.sort} onChange={(e) => set('sort', e.target.value === 'top' ? '' : e.target.value)} style={{ marginLeft: 'auto', width: 'auto', height: 44, borderRadius: 999, padding: '0 16px', background: 'var(--pill)', border: 0, fontWeight: 600, fontSize: 15 }}>
            {SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <div className="seg" role="radiogroup" aria-label="Вид">
            <button role="radio" aria-checked={view === 'grid'} onClick={() => { setView('grid'); localStorage.setItem('catalog.view', 'grid'); }}><I.grid size={16} />Сетка</button>
            <button role="radio" aria-checked={view === 'list'} onClick={() => { setView('list'); localStorage.setItem('catalog.view', 'list'); }}><I.list size={16} />Список</button>
          </div>
        </div>
        {active.length ? (
          <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
            {active.map((c) => (
              <button key={c.label} className="chip accent" onClick={c.off} style={{ border: 0, cursor: 'pointer', gap: 6 }} aria-label={'Убрать фильтр: ' + c.label}>
                {c.label}<I.x size={14} />
              </button>
            ))}
          </div>
        ) : null}
        {error ? <ErrorBox text={error} retry={() => setSp(new URLSearchParams(sp))} /> : null}
        {!loading && !error && !items.length ? (
          <div className="empty">Под эти фильтры ничего не нашлось. Убери пару фильтров или поменяй годы.</div>
        ) : null}
        {view === 'grid' ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '28px 22px' }}>
            {items.map((a) => <AnimeTile key={a.id} a={a} mine={a.mine} />)}
            {loading ? Array.from({ length: 8 }, (_, i) => <Skeleton key={'s' + i} h={340} r={16} />) : null}
          </div>
        ) : (
          <div className="col" style={{ gap: 8 }}>
            {items.map((a) => <AnimeRow key={a.id} a={a} mine={a.mine} />)}
            {loading ? Array.from({ length: 6 }, (_, i) => <Skeleton key={'s' + i} h={116} r={18} />) : null}
          </div>
        )}
        {more && items.length && !loading ? <button className="btn ghost" style={{ alignSelf: 'center' }} onClick={loadMore}>Показать ещё</button> : null}
      </section>
    </main>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="col" style={{ gap: 10 }}>
      <h3 style={{ fontSize: 16, fontWeight: 700 }}>{title}</h3>
      {children}
    </div>
  );
}

function YearInput({ value, placeholder, onSave, label }: { value: string; placeholder: string; onSave: (v: string) => void; label: string }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return (
    <input className="field" aria-label={label} inputMode="numeric" maxLength={4} value={v} placeholder={placeholder}
      onChange={(e) => setV(e.target.value.replace(/\D/g, ''))}
      onBlur={() => v !== value && (v === '' || v.length === 4) && onSave(v)}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      style={{ height: 40, textAlign: 'center' }} />
  );
}
