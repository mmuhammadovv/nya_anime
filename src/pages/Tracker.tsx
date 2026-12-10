import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { Entry, Status } from '../../shared/types';
import { STATUS_LABEL, STATUS_ORDER, yummyLink } from '../../shared/types';
import { ErrorBox, I, Poster, Skeleton, useLoad, useToast } from '../components/ui';
import { api } from '../lib/api';
import { plural } from '../lib/format';

type Stats = { counts: Partial<Record<Status, number>>; episodes: number; hours: number; avgScore: number | null; months: { m: string; eps: number; mins: number }[]; genres: { name: string; n: number }[] };
type Today = { items: { entry: Entry; plan: string }[] };
const MONTHS = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];

export default function Tracker() {
  const toast = useToast();
  const [sp, setSp] = useSearchParams();
  const tab = (sp.get('tab') as Status) || 'watching';
  const [sort, setSort] = useState<'updated' | 'title' | 'score'>('updated');
  const [q, setQ] = useState('');
  const all = useLoad(() => api.get<{ items: Entry[] }>('/api/entries'), []);
  const stats = useLoad(() => api.get<Stats>('/api/stats'), []);

  const counts = useMemo(() => {
    const c: Partial<Record<Status, number>> = {};
    for (const e of all.data?.items || []) c[e.status] = (c[e.status] || 0) + 1;
    return c;
  }, [all.data]);
  const list = useMemo(() => {
    let l = (all.data?.items || []).filter((e) => e.status === tab);
    if (q.trim()) l = l.filter((e) => e.title.toLowerCase().includes(q.trim().toLowerCase()));
    if (sort === 'title') l = [...l].sort((a, b) => a.title.localeCompare(b.title, 'ru'));
    if (sort === 'score') l = [...l].sort((a, b) => (b.score || 0) - (a.score || 0));
    return l;
  }, [all.data, tab, sort, q]);

  const patch = (e: Entry) => all.setData((d) => d && { items: d.items.map((x) => (x.animeId === e.animeId ? e : x)) });
  const plus = async (e: Entry) => {
    try {
      const r = await api.post<{ entry: Entry }>(`/api/entries/${e.animeId}/plus`);
      patch(r.entry);
      if (r.entry.status === 'completed') toast(`«${e.title}» досмотрено и перенесено в «Просмотрено»`);
    } catch (err: any) { toast(err.message); }
  };
  const update = async (e: Entry, p: Partial<{ status: Status; score: number | null }>) => {
    try {
      const r = await api.put<{ entry: Entry }>('/api/entries/' + e.animeId, p);
      patch(r.entry);
      if (p.status) toast(`«${e.title}»: ${STATUS_LABEL[p.status].toLowerCase()}`);
    } catch (err: any) { toast(err.message); }
  };
  const remove = async (e: Entry) => {
    await api.del('/api/entries/' + e.animeId).catch(() => {});
    all.setData((d) => d && { items: d.items.filter((x) => x.animeId !== e.animeId) });
    toast({ text: `«${e.title}» убрано из трекера`, action: { label: 'Вернуть', run: async () => { await api.put('/api/entries/' + e.animeId, { status: e.status, episode: e.episode, score: e.score }); all.reload(); } } });
  };

  return (
    <main className="wrap" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 360px', gap: 32, alignItems: 'start' }}>
      <section className="col" style={{ gap: 20, minWidth: 0 }}>
        <h1 className="h1">Трекер</h1>
        <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
          <div className="seg" role="tablist" aria-label="Статус">
            {STATUS_ORDER.map((s) => (
              <button key={s} role="tab" aria-selected={tab === s} onClick={() => setSp({ tab: s }, { replace: true })}>
                {STATUS_LABEL[s]}<span style={{ opacity: 0.6, fontWeight: 700 }}>{counts[s] || 0}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="row" style={{ gap: 10 }}>
          <input className="field" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Найти в списке" aria-label="Найти в списке" style={{ maxWidth: 280, height: 42, padding: '0 16px', borderRadius: 999 }} />
          <select className="field" value={sort} onChange={(e) => setSort(e.target.value as any)} aria-label="Сортировка" style={{ width: 'auto', height: 42, padding: '0 14px', borderRadius: 999, marginLeft: 'auto' }}>
            <option value="updated">Недавние</option>
            <option value="title">По названию</option>
            <option value="score">По моей оценке</option>
          </select>
        </div>
        {all.error ? <ErrorBox text={all.error} retry={all.reload} /> : null}
        <div className="col" style={{ gap: 8 }}>
          {all.loading && !all.data ? Array.from({ length: 6 }, (_, i) => <Skeleton key={i} h={100} r={18} />) : null}
          {list.map((e) => <Row key={e.animeId} e={e} onPlus={() => plus(e)} onUpdate={(p) => update(e, p)} onRemove={() => remove(e)} />)}
          {all.data && !list.length ? (
            <div className="empty">
              {q ? 'В этом списке такого нет.' : EMPTY[tab]}
              {!q && (tab === 'watching' || tab === 'planned') ? <div style={{ marginTop: 14 }}><Link className="btn ghost sm" to="/tops">Открыть мои топы</Link></div> : null}
            </div>
          ) : null}
        </div>
      </section>
      <aside className="col" style={{ gap: 20, position: 'sticky', top: 16 }}>
        <TodayBox />
        <StatsBox s={stats.data} />
      </aside>
    </main>
  );
}

const EMPTY: Record<Status, string> = {
  watching: 'Сейчас ничего не смотришь. Нажми «Смотрю» на странице любого тайтла.',
  planned: 'Планов нет. Добавляй тайтлы из топов, календаря и отчётов.',
  completed: 'Пока ничего не досмотрено.',
  paused: 'На паузе ничего нет.',
  dropped: 'Брошенного нет.',
};

function Row({ e, onPlus, onUpdate, onRemove }: { e: Entry; onPlus: () => void; onUpdate: (p: Partial<{ status: Status; score: number | null }>) => void; onRemove: () => void }) {
  const total = e.episodesTotal || e.episodesAired || 0;
  const aired = e.episodesAired ?? total;
  const ongoing = !e.episodesTotal || aired < e.episodesTotal;
  const fresh = e.status === 'watching' && ongoing ? aired - e.episode : 0;
  return (
    <article className="card lift" style={{ display: 'grid', gridTemplateColumns: '56px minmax(0, 1fr) 150px 120px auto', gap: 16, alignItems: 'center', padding: 10, borderRadius: 18 }}>
      <Link to={'/anime/' + e.url} className="pz" style={{ borderRadius: 10 }}><Poster src={e.poster} alt="" /></Link>
      <div className="col" style={{ gap: 6, minWidth: 0 }}>
        <Link to={'/anime/' + e.url} className="ellipsis" style={{ fontWeight: 700, fontSize: 16 }}>{e.title}</Link>
        <div className="row" style={{ gap: 10 }}>
          <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-2)', whiteSpace: 'nowrap' }}>{e.episode} / {total || '?'}</span>
          <div className="bar grow" style={{ maxWidth: 260 }}><i style={{ width: total ? `${Math.min(100, (e.episode / total) * 100)}%` : 0, background: e.status === 'completed' ? 'var(--green)' : undefined }} /></div>
          {fresh > 0 ? <span className="chip red" style={{ height: 24, fontSize: 12, padding: '0 8px' }}>+{fresh} {plural(fresh, 'новая', 'новые', 'новых')}</span> : null}
        </div>
        {e.dropReason && e.status === 'dropped' ? <span className="faint" style={{ fontSize: 13 }}>{e.dropReason}</span> : null}
      </div>
      <select className="field" value={e.status} onChange={(ev) => onUpdate({ status: ev.target.value as Status })} aria-label="Статус" style={{ height: 38, padding: '0 10px', fontSize: 14, borderRadius: 12 }}>
        {STATUS_ORDER.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
      </select>
      <select className="field" value={e.score ?? ''} onChange={(ev) => onUpdate({ score: ev.target.value ? Number(ev.target.value) : null })} aria-label="Моя оценка" style={{ height: 38, padding: '0 10px', fontSize: 14, borderRadius: 12 }}>
        <option value="">Без оценки</option>
        {[10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>★ {n}</option>)}
      </select>
      <div className="row" style={{ gap: 6 }}>
        {e.status === 'watching' || e.status === 'paused' ? <button className="btn xs" onClick={onPlus} aria-label="Плюс одна серия" style={{ height: 38, width: 44, padding: 0 }}>+1</button> : null}
        <a className="btn primary xs" href={yummyLink(e.url)} target="_blank" rel="noreferrer" aria-label={'Смотреть «' + e.title + '» на Yummy Anime'} style={{ height: 38, width: 38, padding: 0, boxShadow: 'none' }}><I.play size={14} /></a>
        <button className="icon-btn" onClick={onRemove} aria-label="Убрать из трекера" title="Убрать из трекера" style={{ width: 38, height: 38 }}><I.trash size={15} /></button>
      </div>
    </article>
  );
}

function TodayBox() {
  const [minutes, setMinutes] = useState(() => Number(localStorage.getItem('today.min')) || 60);
  const [mood, setMood] = useState(() => localStorage.getItem('today.mood') || 'any');
  const r = useLoad(() => api.get<Today>(`/api/today?minutes=${minutes}&mood=${mood}`), [minutes, mood]);
  return (
    <section className="card col" style={{ padding: 20, gap: 14 }}>
      <h2 className="h3">Что посмотреть сегодня</h2>
      <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
        {[30, 60, 120, 180].map((m) => (
          <button key={m} className="pill-toggle" aria-pressed={minutes === m} onClick={() => { setMinutes(m); localStorage.setItem('today.min', String(m)); }} style={{ height: 32, fontSize: 13 }}>
            {m < 60 ? `${m} мин` : `${m / 60} ч`}
          </button>
        ))}
      </div>
      <div className="seg" role="radiogroup" aria-label="Настроение" style={{ display: 'flex' }}>
        {[['any', 'Любое'], ['light', 'Лёгкое'], ['action', 'Экшен'], ['deep', 'Серьёзное']].map(([k, l]) => (
          <button key={k} role="radio" aria-checked={mood === k} onClick={() => { setMood(k); localStorage.setItem('today.mood', k); }} style={{ height: 32, fontSize: 13, padding: '0 10px', flex: 1, justifyContent: 'center' }}>{l}</button>
        ))}
      </div>
      {r.loading && !r.data ? <Skeleton h={120} /> : null}
      {r.data && !r.data.items.length ? <p className="muted" style={{ margin: 0, fontSize: 15 }}>Не из чего выбрать: добавь что-нибудь в «Смотрю» или «В планах».</p> : null}
      {r.data?.items.map(({ entry: e, plan }) => (
        <Link key={e.animeId} to={'/anime/' + e.url} className="row lift" style={{ gap: 12, padding: 8, margin: -8, borderRadius: 14 }}>
          <Poster src={e.poster} alt="" style={{ width: 44, borderRadius: 8, flexShrink: 0 }} />
          <span className="col grow" style={{ gap: 2 }}>
            <span className="ellipsis" style={{ fontWeight: 700, fontSize: 15 }}>{e.title}</span>
            <span style={{ fontSize: 13, color: 'var(--muted)' }}>{plan}</span>
          </span>
        </Link>
      ))}
    </section>
  );
}

function StatsBox({ s }: { s: Stats | null }) {
  if (!s) return <Skeleton h={300} r={22} />;
  const months = lastMonths(s.months);
  const max = Math.max(1, ...months.map((m) => m.eps));
  const gmax = Math.max(1, ...s.genres.map((g) => g.n));
  return (
    <section className="card col" style={{ padding: 20, gap: 18 }}>
      <h2 className="h3">Статистика</h2>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
        <Num v={s.counts.completed || 0} l="досмотрено" />
        <Num v={s.episodes} l="серий" />
        <Num v={s.hours} l="часов" />
      </div>
      {s.avgScore ? <div className="muted" style={{ fontSize: 14 }}>Средняя оценка: <b style={{ color: 'var(--text)' }}>{s.avgScore}</b></div> : null}
      <div className="col" style={{ gap: 8 }}>
        <span style={{ fontSize: 14, fontWeight: 700 }}>Серий по месяцам</span>
        <div className="row" role="img" aria-label={'Серий по месяцам: ' + months.map((m) => `${m.label} ${m.eps}`).join(', ')} style={{ alignItems: 'flex-end', gap: 4, height: 90 }}>
          {months.map((m) => (
            <div key={m.key} className="col" style={{ flex: 1, alignItems: 'center', gap: 4, height: '100%', justifyContent: 'flex-end' }} title={`${m.label}: ${m.eps} ${plural(m.eps, 'серия', 'серии', 'серий')}`}>
              <div style={{ width: '100%', height: `${(m.eps / max) * 70}px`, minHeight: m.eps ? 3 : 1, background: m.eps ? 'var(--accent)' : '#ffffff1f', borderRadius: '4px 4px 1px 1px' }} />
              <span style={{ fontSize: 10, color: 'var(--faint)' }}>{m.label}</span>
            </div>
          ))}
        </div>
      </div>
      {s.genres.length ? (
        <div className="col" style={{ gap: 6 }}>
          <span style={{ fontSize: 14, fontWeight: 700 }}>Любимые жанры</span>
          {s.genres.map((g) => (
            <div key={g.name} className="row" style={{ gap: 10, fontSize: 13 }}>
              <span style={{ width: 120 }} className="ellipsis">{g.name}</span>
              <div className="grow" style={{ height: 6, borderRadius: 3, background: '#ffffff14' }}><div style={{ width: `${(g.n / gmax) * 100}%`, height: '100%', borderRadius: 3, background: 'var(--accent-soft)' }} /></div>
              <span className="muted" style={{ width: 22, textAlign: 'right' }}>{g.n}</span>
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}

function Num({ v, l }: { v: number; l: string }) {
  return <div className="col" style={{ gap: 2 }}><span style={{ fontSize: 26, fontWeight: 800, lineHeight: 1 }}>{v.toLocaleString('ru-RU')}</span><span className="muted" style={{ fontSize: 13 }}>{l}</span></div>;
}

function lastMonths(data: Stats['months']) {
  const d = new Date(Date.now() + 5 * 3600 * 1000);
  const out = [];
  for (let i = 11; i >= 0; i--) {
    const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1));
    const key = `${x.getUTCFullYear()}-${String(x.getUTCMonth() + 1).padStart(2, '0')}`;
    out.push({ key, label: MONTHS[x.getUTCMonth()], eps: data.find((m) => m.m === key)?.eps || 0 });
  }
  return out;
}
