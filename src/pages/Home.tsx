import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import type { Entry, Guide, ScheduleItem, Top100Item } from '../../shared/types';
import { yummyLink } from '../../shared/types';
import { ArcBar, arcLine } from '../components/ArcBar';
import { Ambient, ErrorBox, I, Poster, Skeleton, useLoad, useToast } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { epState, fullPoster, TONE, type SchedMap } from '../lib/entry';
import { countdown, hhmm } from '../lib/format';

type Sched = { now: number; items: (ScheduleItem & { mine: { status: string; episode: number } | null })[] };

export default function Home() {
  const { user, ready } = useAuth();
  if (!ready) return <div className="page" />;
  return user ? <MyHome /> : <GuestHome />;
}

function MyHome() {
  const toast = useToast();
  const [sort, setSort] = useState<'recent' | 'new'>(() => (localStorage.getItem('home.sort') as any) || 'recent');
  const entries = useLoad(() => api.get<{ items: Entry[] }>('/api/entries?status=watching'), []);
  const planned = useLoad(() => api.get<{ items: Entry[] }>('/api/entries?status=planned'), []);
  const sched = useLoad(() => api.get<Sched>('/api/schedule'), []);
  const [guide, setGuide] = useState<Guide | null>(null);

  const nowSec = sched.data?.now ?? Math.floor(Date.now() / 1000);
  const smap: SchedMap = useMemo(() => {
    const m: SchedMap = {};
    for (const s of sched.data?.items || []) if (!m[s.id]) m[s.id] = { next: s.next, episode: s.episode };
    return m;
  }, [sched.data]);

  const list = useMemo(() => {
    const l = [...(entries.data?.items || [])];
    if (sort === 'new') {
      const avail = (e: Entry) => (e.episodesAired ?? e.episodesTotal ?? 0) - e.episode;
      l.sort((a, b) => avail(b) - avail(a) || b.updatedAt - a.updatedAt);
    }
    return l;
  }, [entries.data, sort]);
  const hero = list[0];

  useEffect(() => {
    setGuide(null);
    if (!hero || (hero.episodesTotal || 0) < 24) return;
    api.get<{ guide: Guide }>(`/api/anime/${hero.animeId}/guide`).then((r) => setGuide(r.guide)).catch(() => {});
  }, [hero?.animeId]);

  const plus = async (e: Entry) => {
    try {
      const r = await api.post<{ entry: Entry }>(`/api/entries/${e.animeId}/plus`);
      entries.setData((d) => d && { items: d.items.map((x) => (x.animeId === e.animeId ? r.entry : x)).filter((x) => x.status === 'watching') });
      toast(r.entry.status === 'completed' ? `«${e.title}» просмотрено целиком` : `${r.entry.episode}-я серия отмечена`);
    } catch (err: any) {
      toast(err.message);
    }
  };

  const soon = (sched.data?.items || []).filter((s) => s.mine && s.mine.status !== 'dropped' && s.next > nowSec - 3600).slice(0, 6);

  return (
    <div className="page">
      <Ambient src={hero ? fullPoster(hero.poster) : null} />
      <main className="wrap col" style={{ gap: 22, paddingTop: 28 }}>
        <div className="row" style={{ gap: 14 }}>
          <h1 style={{ fontSize: 32, fontWeight: 800, letterSpacing: '-0.025em' }}>Продолжить просмотр</h1>
          <div className="seg" role="radiogroup" aria-label="Сортировка" style={{ marginLeft: 'auto' }}>
            {(['recent', 'new'] as const).map((k) => (
              <button key={k} role="radio" aria-checked={sort === k} onClick={() => { setSort(k); localStorage.setItem('home.sort', k); }} style={{ height: 34, fontSize: 14 }}>
                {k === 'recent' ? 'Недавние' : 'Новые серии'}
              </button>
            ))}
          </div>
        </div>

        {entries.error ? <ErrorBox text={entries.error} retry={entries.reload} /> : null}
        {entries.loading && !entries.data ? (
          <div style={{ display: 'grid', gridTemplateColumns: '7fr 5fr', gap: 20 }}>
            <Skeleton h={560} r={22} />
            <div className="col" style={{ gap: 12 }}>{[0, 1, 2, 3].map((i) => <Skeleton key={i} h={134} r={18} />)}</div>
          </div>
        ) : null}
        {entries.data && !list.length ? (
          <div className="empty">
            <div className="h2" style={{ color: 'var(--text)', marginBottom: 8 }}>Сейчас ничего не смотришь</div>
            <p style={{ margin: '0 0 18px' }}>Выбери что-нибудь в Топ-100 или в своих топах и нажми «Смотрю». Здесь появится, где ты остановился.</p>
            <div className="row" style={{ justifyContent: 'center' }}>
              <Link className="btn primary" to="/top100">Открыть Топ-100</Link>
              <Link className="btn ghost" to="/tops">Мои топы</Link>
            </div>
          </div>
        ) : null}

        {hero ? (
          <div style={{ display: 'grid', gridTemplateColumns: list.length > 1 ? 'minmax(0,7fr) minmax(0,5fr)' : '1fr', gap: 20 }}>
            <Hero e={hero} guide={guide} state={epState(hero, smap, nowSec)} onPlus={() => plus(hero)} />
            {list.length > 1 ? (
              <div className="col" style={{ gap: 12, minWidth: 0 }}>
                {list.slice(1, 5).map((e) => <Row key={e.animeId} e={e} state={epState(e, smap, nowSec)} onPlus={() => plus(e)} />)}
                {list.length > 5 ? <Link className="link" to="/tracker" style={{ alignSelf: 'flex-end' }}>Ещё {list.length - 5} в трекере</Link> : null}
              </div>
            ) : null}
          </div>
        ) : null}

        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,7fr) minmax(0,5fr)', gap: 20, marginTop: 24 }}>
          <section className="col" style={{ gap: 14 }}>
            <div className="row">
              <h2 className="h3">Скоро выйдут у тебя</h2>
              <Link className="link" to="/calendar" style={{ marginLeft: 'auto' }}>Календарь</Link>
            </div>
            {sched.data && !soon.length ? <div className="empty dashed" style={{ padding: 28, fontSize: 15 }}>На этой неделе у твоих тайтлов новых серий нет.</div> : null}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 12 }}>
              {soon.map((s) => (
                <Link key={s.id + ':' + s.episode} to={'/anime/' + s.url} className="card lift row" style={{ padding: 10, gap: 12, alignItems: 'center' }}>
                  <Poster src={s.poster} alt="" style={{ width: 48, borderRadius: 8, flexShrink: 0 }} />
                  <div className="grow">
                    <div className="ellipsis" style={{ fontWeight: 700, fontSize: 15 }}>{s.title}</div>
                    <div style={{ fontSize: 13, color: 'var(--muted)' }}>{s.episode}-я · {s.next <= nowSec ? 'вышла в ' + hhmm(s.next) : 'через ' + countdown(s.next - nowSec)}</div>
                  </div>
                </Link>
              ))}
            </div>
          </section>
          <section className="col" style={{ gap: 14 }}>
            <div className="row">
              <h2 className="h3">Из планов</h2>
              <Link className="link" to="/tracker?tab=planned" style={{ marginLeft: 'auto' }}>Все планы</Link>
            </div>
            {planned.data && !planned.data.items.length ? <div className="empty dashed" style={{ padding: 28, fontSize: 15 }}>Планов пока нет. Добавляй из топов и отчётов кнопкой «В планы».</div> : null}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', gap: 10 }}>
              {(planned.data?.items || []).slice(0, 5).map((e) => (
                <Link key={e.animeId} to={'/anime/' + e.url} className="pz" title={e.title} style={{ borderRadius: 12 }}>
                  <Poster src={e.poster} alt={e.title} style={{ borderRadius: 12 }} />
                </Link>
              ))}
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}

function Hero({ e, guide, state, onPlus }: { e: Entry; guide: Guide | null; state: ReturnType<typeof epState>; onPlus: () => void }) {
  const total = e.episodesTotal || e.episodesAired || 0;
  const line = arcLine(guide, e.episode);
  return (
    <article className="hero-card">
      <Poster src={fullPoster(e.poster)} alt="" className="art" />
      <div className="shade" />
      <div className="col" style={{ gap: 14 }}>
        <span className="chip" style={{ alignSelf: 'flex-start', ...TONE[state.tone] }}>{state.text}</span>
        <Link to={'/anime/' + e.url} style={{ fontSize: 44, fontWeight: 800, letterSpacing: '-0.03em', lineHeight: 1.05, textShadow: '0 2px 20px #0000008c' }}>{e.title}</Link>
        <div className="row" style={{ gap: 14 }}>
          <span style={{ fontWeight: 700, fontSize: 17, whiteSpace: 'nowrap' }}>{e.episode} / {total || '?'}</span>
          {guide?.arcs.length ? (
            <ArcBar guide={guide} episode={e.episode} />
          ) : (
            <div className="bar grow" style={{ height: 10, borderRadius: 5 }}><i style={{ width: total ? `${(e.episode / total) * 100}%` : 0 }} /></div>
          )}
        </div>
        {line ? <div style={{ fontSize: 15, color: 'var(--text-2)' }}>{line}</div> : null}
        <div className="row" style={{ gap: 10, marginTop: 6 }}>
          <a className="btn primary" href={yummyLink(e.url)} target="_blank" rel="noreferrer" style={{ height: 52 }}>
            <I.play />Смотреть на Yummy Anime
          </a>
          <button className="btn" onClick={onPlus} style={{ height: 52, background: '#ffffff26', backdropFilter: 'blur(10px)' }}>+1 серия</button>
        </div>
      </div>
    </article>
  );
}

function Row({ e, state, onPlus }: { e: Entry; state: ReturnType<typeof epState>; onPlus: () => void }) {
  const total = e.episodesTotal || e.episodesAired || 0;
  return (
    <article className="lift row" style={{ gap: 16, padding: 12, borderRadius: 18, background: 'var(--card)', flex: 1 }}>
      <Link to={'/anime/' + e.url} className="pz" style={{ width: 84, flexShrink: 0, borderRadius: 12, boxShadow: '0 8px 20px #00000059' }}>
        <Poster src={e.poster} alt={'Постер «' + e.title + '»'} />
      </Link>
      <div className="grow col" style={{ gap: 8 }}>
        <Link to={'/anime/' + e.url} className="ellipsis" style={{ fontWeight: 700, fontSize: 17 }}>{e.title}</Link>
        <div className="row" style={{ gap: 10 }}>
          <span style={{ fontWeight: 600, fontSize: 14, color: 'var(--text-2)', whiteSpace: 'nowrap' }}>{e.episode} / {total || '?'}</span>
          <div className="bar grow" style={{ height: 5 }}><i style={{ width: total ? `${(e.episode / total) * 100}%` : 0 }} /></div>
        </div>
        <span className="chip" style={{ alignSelf: 'flex-start', height: 26, fontSize: 13, padding: '0 10px', ...TONE[state.tone] }}>{state.text}</span>
      </div>
      <div className="col" style={{ gap: 8 }}>
        <a className="btn primary" href={yummyLink(e.url)} target="_blank" rel="noreferrer" aria-label={'Смотреть «' + e.title + '» на Yummy Anime'} style={{ width: 44, height: 44, padding: 0, boxShadow: 'none' }}><I.play size={16} /></a>
        <button className="btn" onClick={onPlus} aria-label="Плюс одна серия" style={{ width: 44, height: 44, padding: 0, fontSize: 14 }}>+1</button>
      </div>
    </article>
  );
}

function GuestHome() {
  const top = useLoad(() => api.get<{ items: Top100Item[] }>('/api/top100'), []);
  const sched = useLoad(() => api.get<Sched>('/api/schedule'), []);
  const first = top.data?.items[0];
  const nowSec = sched.data?.now ?? Math.floor(Date.now() / 1000);
  return (
    <div className="page">
      <Ambient src={first ? fullPoster(first.poster) : null} />
      <main className="wrap col" style={{ gap: 40, paddingTop: 56 }}>
        <section style={{ maxWidth: 720 }} className="col">
          <h1 className="h1" style={{ fontSize: 56, marginBottom: 18 }}>Где ты остановился и что смотреть дальше</h1>
          <p style={{ fontSize: 19, color: 'var(--text-2)', margin: '0 0 28px', maxWidth: 600 }}>
            Трекер серий, личные топы под твой вкус, гайды по длинным тайтлам и календарь выхода. Смотришь на Yummy Anime, а здесь всё помнится.
          </p>
          <div className="row">
            <Link className="btn primary lg" to="/register">Создать аккаунт</Link>
            <Link className="btn ghost lg" to="/top100">Смотреть Топ-100</Link>
          </div>
        </section>
        <section className="col" style={{ gap: 14 }}>
          <div className="row">
            <h2 className="h2">Топ-100</h2>
            <Link className="link" to="/top100" style={{ marginLeft: 'auto' }}>Весь список</Link>
          </div>
          {top.error ? <ErrorBox text={top.error} retry={top.reload} /> : null}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, minmax(0, 1fr))', gap: 16 }}>
            {(top.data?.items || Array(6).fill(null)).slice(0, 6).map((t, i) =>
              t ? (
                <Link key={t.id} to={'/anime/' + t.url} className="col lift" style={{ gap: 10, borderRadius: 16, padding: 0 }}>
                  <div className="pz" style={{ borderRadius: 16, position: 'relative' }}>
                    <Poster src={t.poster} alt={'Постер «' + t.title + '»'} />
                    <span className="chip white" style={{ position: 'absolute', left: 10, top: 10, height: 28, fontSize: 13 }}>#{t.rank}</span>
                  </div>
                  <div style={{ padding: '0 4px 8px' }}><div className="clamp2" style={{ fontWeight: 700, fontSize: 15 }}>{t.title}</div></div>
                </Link>
              ) : <Skeleton key={i} h={300} r={16} />,
            )}
          </div>
        </section>
        <section className="col" style={{ gap: 14 }}>
          <div className="row">
            <h2 className="h2">Скоро выйдут</h2>
            <Link className="link" to="/calendar" style={{ marginLeft: 'auto' }}>Календарь на неделю</Link>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 12 }}>
            {(sched.data?.items || []).filter((s) => s.next > nowSec).slice(0, 8).map((s) => (
              <Link key={s.id + ':' + s.episode} to={'/anime/' + s.url} className="card lift row" style={{ padding: 10, gap: 12 }}>
                <Poster src={s.poster} alt="" style={{ width: 48, borderRadius: 8, flexShrink: 0 }} />
                <div className="grow">
                  <div className="ellipsis" style={{ fontWeight: 700, fontSize: 15 }}>{s.title}</div>
                  <div style={{ fontSize: 13, color: 'var(--muted)' }}>{s.episode}-я через {countdown(s.next - nowSec)}</div>
                </div>
              </Link>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
