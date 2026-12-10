import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { AnimeFull, Entry, Guide, Status } from '../../shared/types';
import { STATUS_LABEL, STATUS_ORDER, yummyLink } from '../../shared/types';
import { ArcBar } from '../components/ArcBar';
import { Ambient, ErrorBox, I, Modal, Poster, Skeleton, Switch, useLoad, useToast } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fullPoster } from '../lib/entry';
import { eps, plural } from '../lib/format';

type Resp = { anime: AnimeFull; entry: Entry | null; archive: { rank: number; hooks: string; why: string; mal: number } | null };

export default function Title() {
  const { id } = useParams();
  const { user } = useAuth();
  const toast = useToast();
  const r = useLoad(() => api.get<Resp>('/api/anime/' + encodeURIComponent(id!)), [id]);
  const [entry, setEntry] = useState<Entry | null>(null);
  const [scoreOpen, setScoreOpen] = useState(false);
  const [dropOpen, setDropOpen] = useState(false);
  useEffect(() => setEntry(r.data?.entry ?? null), [r.data]);
  useEffect(() => {
    if (r.data) document.title = r.data.anime.title + ' — Nya Anime';
    return () => { document.title = 'Nya Anime'; };
  }, [r.data]);

  if (r.error) return <main className="wrap"><ErrorBox text={r.error} retry={r.reload} /></main>;
  if (!r.data) return (
    <main className="wrap row" style={{ gap: 40, alignItems: 'flex-start', paddingTop: 36 }}>
      <Skeleton w={270} h={405} r={18} />
      <div className="grow col" style={{ gap: 18 }}><Skeleton h={30} w="40%" /><Skeleton h={60} w="70%" /><Skeleton h={40} w="50%" /><Skeleton h={54} w="60%" /></div>
    </main>
  );
  const a = r.data.anime;
  const total = a.episodes?.count || a.episodes?.aired || 0;
  const single = a.kindAlias === 'movie' || total === 1;

  const save = async (patch: Partial<{ status: Status; episode: number; score: number | null; dropReason: string | null; notify: boolean }>, msg?: string) => {
    if (!user) return toast({ text: 'Войди, чтобы вести трекер', action: { label: 'Войти', run: () => (location.href = '/login?next=' + encodeURIComponent(location.pathname)) } });
    try {
      const res = await api.put<{ entry: Entry }>('/api/entries/' + a.id, patch);
      setEntry(res.entry);
      if (msg) toast(msg);
    } catch (e: any) {
      toast(e.message);
    }
  };
  const plus = async () => {
    if (!user) return save({});
    try {
      const res = await api.post<{ entry: Entry }>(`/api/entries/${a.id}/plus`);
      setEntry(res.entry);
      toast(res.entry.status === 'completed' ? 'Досмотрено целиком. Поставишь оценку?' : `${res.entry.episode}-я серия отмечена`);
      if (res.entry.status === 'completed' && !res.entry.score) setScoreOpen(true);
    } catch (e: any) {
      toast(e.message);
    }
  };
  const remove = async () => {
    const prev = entry;
    await api.del('/api/entries/' + a.id).catch(() => {});
    setEntry(null);
    toast({ text: 'Убрано из трекера', action: prev ? { label: 'Вернуть', run: () => save({ status: prev.status, episode: prev.episode, score: prev.score }) } : undefined });
  };

  const ep = entry?.episode ?? 0;
  const nextEp = Math.min(ep + 1, total || ep + 1);
  const meta = [a.kind, a.year, total ? eps(total) : null, a.status, a.studios[0], a.minAge].filter(Boolean) as (string | number)[];

  return (
    <div className="page">
      <Ambient src={a.posterFull || fullPoster(a.poster)} />
      <main className="wrap col" style={{ gap: 36, paddingTop: 36 }}>
        <section className="row" style={{ gap: 40, alignItems: 'flex-start' }}>
          <Poster src={a.posterFull || a.poster} alt={'Постер «' + a.title + '»'} style={{ width: 270, borderRadius: 18, boxShadow: '0 28px 60px #00000080', flexShrink: 0 }} />
          <div className="grow col" style={{ gap: 18, paddingTop: 6 }}>
            <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
              {meta.map((m, i) => <span key={i} className="chip" style={{ height: 30, fontSize: 14 }}>{m}</span>)}
              {r.data.archive ? <span className="chip accent" style={{ height: 30, fontSize: 14 }}>#{r.data.archive.rank} в Топ-100</span> : null}
            </div>
            <h1 style={{ fontSize: a.title.length > 40 ? 42 : 54, fontWeight: 800, letterSpacing: '-0.03em', lineHeight: 1.02, textShadow: '0 2px 24px #00000080' }}>{a.title}</h1>
            <div className="row" style={{ gap: 28, alignItems: 'flex-end', flexWrap: 'wrap' }}>
              {([['MyAnimeList', a.ratings.mal], ['Shikimori', a.ratings.shikimori], ['Yummy Anime', a.ratings.yummy]] as const).filter(([, v]) => v).map(([k, v]) => (
                <div key={k}><div style={{ fontSize: 36, fontWeight: 800, lineHeight: 1 }}>{Number(v).toFixed(2)}</div><div style={{ fontSize: 14, color: 'var(--muted)', marginTop: 4 }}>{k}</div></div>
              ))}
              <div className="row" style={{ gap: 8, flexWrap: 'wrap', fontSize: 14, fontWeight: 600, color: 'var(--accent-pale)' }}>
                {a.genres.map((g, i) => <span key={g}>{i ? '· ' : ''}{g}</span>)}
              </div>
            </div>
            <div className="row" style={{ gap: 10, flexWrap: 'wrap', marginTop: 4 }}>
              <a className="btn primary lg" href={yummyLink(a.url)} target="_blank" rel="noreferrer">
                <I.play />{entry && !single && ep < (total || Infinity) && ep > 0 ? `Смотреть ${nextEp}-ю на Yummy Anime` : 'Смотреть на Yummy Anime'}
              </a>
              {!single ? <button className="btn lg" style={{ background: '#ffffff26' }} onClick={plus}>+1 серия</button> : null}
              <button className="btn lg ghost" onClick={() => (user ? setScoreOpen(true) : save({}))}>
                <I.starLine style={{ color: 'var(--yellow)' }} />{entry?.score ? `Моя оценка: ${entry.score}` : 'Моя оценка'}
              </button>
            </div>
            <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
              <div className="seg" role="radiogroup" aria-label="Статус в трекере" style={{ padding: 5 }}>
                {STATUS_ORDER.map((s) => (
                  <button key={s} role="radio" aria-checked={entry?.status === s} onClick={() => (s === 'dropped' ? (user ? setDropOpen(true) : save({})) : save({ status: s }, `Статус: ${STATUS_LABEL[s].toLowerCase()}`))}>
                    {STATUS_LABEL[s]}
                  </button>
                ))}
              </div>
              {entry ? (
                <>
                  {!single ? <EpisodeInput value={ep} max={total} onSave={(n) => save({ episode: n }, `Отмечено: ${n} из ${total || '?'}`)} /> : null}
                  <button className="icon-btn" aria-label={entry.notify ? 'Не присылать уведомления о сериях' : 'Присылать уведомления о сериях'} title={entry.notify ? 'Уведомления в Telegram включены' : 'Уведомления выключены'} onClick={() => save({ notify: !entry.notify }, entry.notify ? 'Уведомления о сериях выключены' : 'Уведомления о сериях включены')} style={{ color: entry.notify ? 'var(--accent-soft)' : undefined }}>
                    <I.bell />
                  </button>
                  <button className="icon-btn" aria-label="Убрать из трекера" title="Убрать из трекера" onClick={remove}><I.trash /></button>
                </>
              ) : null}
            </div>
            {entry?.status === 'dropped' && entry.dropReason ? <div className="muted" style={{ fontSize: 15 }}>Почему бросил: {entry.dropReason}</div> : null}
          </div>
        </section>

        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 8fr) minmax(0, 4fr)', gap: 24, alignItems: 'start' }}>
          <div className="col" style={{ gap: 24 }}>
            {!single ? <GuideCard anime={a} episode={ep} /> : null}
            {r.data.archive ? (
              <section className="card pad col" style={{ gap: 10 }}>
                <h2 className="h3">Почему в Топ-100</h2>
                <p style={{ margin: 0, color: 'var(--text-2)', lineHeight: 1.6 }}>{r.data.archive.why}</p>
                <div className="muted" style={{ fontSize: 14 }}>Затягивает с первых серий: {r.data.archive.hooks.toLowerCase()}</div>
              </section>
            ) : null}
            {single ? <About a={a} /> : null}
          </div>
          <aside className="col" style={{ gap: 24, minWidth: 0 }}>
            {a.viewingOrder.length > 1 ? <Order a={a} /> : null}
            {!single ? <About a={a} /> : null}
            {a.otherTitles.length ? <div className="faint" style={{ fontSize: 14, padding: '0 8px' }}>Другие названия: {a.otherTitles.slice(0, 4).join(' · ')}</div> : null}
          </aside>
        </div>
      </main>
      {scoreOpen ? <ScoreModal value={entry?.score ?? null} onClose={() => setScoreOpen(false)} onPick={(s) => { setScoreOpen(false); save({ score: s, ...(entry ? {} : { status: 'completed' as Status }) }, s ? `Оценка ${s} сохранена` : 'Оценка убрана'); }} /> : null}
      {dropOpen ? <DropModal value={entry?.dropReason ?? ''} onClose={() => setDropOpen(false)} onSave={(reason) => { setDropOpen(false); save({ status: 'dropped', dropReason: reason || null }, 'Отмечено как брошенное. Похожее будет реже в топах.'); }} /> : null}
    </div>
  );
}

function EpisodeInput({ value, max, onSave }: { value: number; max: number; onSave: (n: number) => void }) {
  const [v, setV] = useState(String(value));
  useEffect(() => setV(String(value)), [value]);
  const commit = () => {
    const n = Math.max(0, Math.min(max || 9999, parseInt(v, 10) || 0));
    if (n !== value) onSave(n);
    else setV(String(value));
  };
  return (
    <label className="row" style={{ gap: 8, height: 50, padding: '0 8px 0 16px', borderRadius: 999, background: 'var(--pill)', fontSize: 15, fontWeight: 600 }}>
      Серия
      <input className="field" inputMode="numeric" value={v} onChange={(e) => setV(e.target.value.replace(/\D/g, ''))} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} aria-label="Сколько серий просмотрено" style={{ width: 64, height: 36, padding: '0 10px', textAlign: 'center', borderRadius: 999 }} />
      <span className="muted">из {max || '?'}</span>
    </label>
  );
}

function ScoreModal({ value, onClose, onPick }: { value: number | null; onClose: () => void; onPick: (s: number | null) => void }) {
  return (
    <Modal onClose={onClose} label="Моя оценка">
      <h2 className="h3">Моя оценка</h2>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 8 }}>
        {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
          <button key={n} className="pill-toggle" aria-pressed={value === n} onClick={() => onPick(n)} style={{ height: 48, fontSize: 18 }}>{n}</button>
        ))}
      </div>
      <p className="muted" style={{ margin: 0, fontSize: 14 }}>Оценки 8 и выше топы считают «понравилось» и ищут похожее.</p>
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        {value ? <button className="btn ghost sm" onClick={() => onPick(null)}>Убрать оценку</button> : null}
        <button className="btn ghost sm" onClick={onClose}>Закрыть</button>
      </div>
    </Modal>
  );
}

function DropModal({ value, onClose, onSave }: { value: string; onClose: () => void; onSave: (r: string) => void }) {
  const [v, setV] = useState(value);
  const QUICK = ['Скучно', 'Затянуто', 'Не мой жанр', 'Слабая рисовка', 'Слишком мрачно'];
  return (
    <Modal onClose={onClose} label="Почему бросил">
      <h2 className="h3">Почему бросил?</h2>
      <p className="muted" style={{ margin: 0, fontSize: 15 }}>Необязательно. Причина помогает топам не советовать похожее.</p>
      <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
        {QUICK.map((q) => <button key={q} className="pill-toggle" aria-pressed={v === q} onClick={() => setV(q)}>{q}</button>)}
      </div>
      <input className="field" value={v} onChange={(e) => setV(e.target.value)} placeholder="Или своими словами" maxLength={300} autoFocus />
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        <button className="btn ghost sm" onClick={onClose}>Отмена</button>
        <button className="btn primary sm" onClick={() => onSave(v.trim())}>Бросить</button>
      </div>
    </Modal>
  );
}

function GuideCard({ anime, episode }: { anime: AnimeFull; episode: number }) {
  const { user } = useAuth();
  const toast = useToast();
  const [spoil, setSpoil] = useState(() => localStorage.getItem('guide.spoil') !== '0');
  const [n, setN] = useState(0);
  const g = useLoad(() => api.get<{ guide: Guide }>(`/api/anime/${anime.id}/guide${n ? '?rebuild=1' : ''}`), [anime.id, n]);
  const guide = g.data?.guide;
  if (g.loading && !guide) return <Skeleton h={260} r={22} />;
  if (!guide) return null;
  const total = guide.total || anime.episodes?.count || 0;
  const hasArcs = guide.arcs.length > 0;
  if (!hasArcs && !guide.notes.length && !guide.fillers.length) {
    if (total < 24) return null;
  }
  const recap = guide.fillers.filter((f) => f.kind === 'recap').map((f) => f.ep);
  const curIdx = guide.arcs.findIndex((x) => episode + 1 >= x.from && episode + 1 <= x.to);
  return (
    <section className="card col" style={{ padding: 28, gap: 20 }}>
      <div className="row" style={{ gap: 14 }}>
        <h2 className="h2">Гайд по просмотру</h2>
        {hasArcs ? (
          <button className="switch-btn" aria-pressed={spoil} onClick={() => { setSpoil(!spoil); localStorage.setItem('guide.spoil', spoil ? '0' : '1'); }} style={{ marginLeft: 'auto', height: 40 }}>
            <Switch on={spoil} />Без спойлеров
          </button>
        ) : null}
        {user?.role === 'admin' ? (
          <button className="icon-btn" title="Собрать гайд заново" aria-label="Собрать гайд заново" onClick={() => { setN((x) => x + 1); toast('Собираю гайд заново'); }} style={{ marginLeft: hasArcs ? 0 : 'auto' }}><I.refresh /></button>
        ) : null}
      </div>
      <div className="row" style={{ gap: 16 }}>
        <span style={{ fontSize: 22, fontWeight: 800, whiteSpace: 'nowrap' }}>{episode} / {total || '?'}</span>
        <ArcBar guide={{ ...guide, total }} episode={episode} height={12} />
      </div>
      {hasArcs ? (
        <div className="col" style={{ gap: 6 }}>
          {guide.arcs.map((x, i) => {
            const done = episode >= x.to;
            const now = i === curIdx;
            const hidden = spoil && !done && !now && i > 0;
            const len = x.to - x.from + 1;
            const tag = done ? 'Просмотрено' : now ? `Сейчас · до конца ${x.to - episode} ${plural(x.to - episode, 'серия', 'серии', 'серий')}` : x.note || (len >= 40 ? 'Длинная, удобно по 10–15 серий' : '');
            return (
              <div key={i} className="row" style={{ gap: 14, padding: '12px 14px', borderRadius: 14, background: now ? 'var(--accent-bg)' : undefined }}>
                <span style={{ width: 10, height: 10, borderRadius: '50%', flexShrink: 0, background: done ? 'var(--accent)' : now ? '#fff' : '#ffffff40' }} />
                <span className="grow" style={{ fontWeight: 600, color: hidden ? 'var(--faint)' : undefined }}>{hidden ? `Арка ${i + 1}` : x.name}</span>
                <span style={{ color: 'var(--muted)', fontSize: 15, whiteSpace: 'nowrap' }}>серии {x.from}–{x.to}</span>
                <span style={{ width: 260, flexShrink: 0, textAlign: 'right', fontSize: 14, lineHeight: 1.3, fontWeight: 600, color: done ? 'var(--green)' : now ? '#fff' : 'var(--faint)' }}>{tag}</span>
              </div>
            );
          })}
        </div>
      ) : (
        <p className="muted" style={{ margin: 0, fontSize: 15 }}>Деления на арки для этого тайтла пока нет{user ? '' : '. Войди, и гайд соберётся автоматически'}.</p>
      )}
      {(guide.notes.length || recap.length || guide.arcsApprox) ? (
        <div className="col" style={{ gap: 8, fontSize: 14, color: 'var(--muted)' }}>
          {guide.fillers.length ? <span className="row" style={{ gap: 8 }}><span style={{ width: 3, height: 14, borderRadius: 2, background: 'var(--yellow)' }} />Жёлтые метки — филлеры и пересказы, их можно пропустить</span> : null}
          {guide.notes.map((x, i) => <span key={i}>{x}</span>)}
          {guide.arcsApprox ? <span>Арки собраны автоматически и могут быть неточны</span> : null}
        </div>
      ) : null}
    </section>
  );
}

function Order({ a }: { a: AnimeFull }) {
  return (
    <section className="card col" style={{ padding: 24, gap: 14 }}>
      <h2 className="h3" style={{ fontSize: 22 }}>Порядок просмотра</h2>
      <div className="col" style={{ gap: 4, maxHeight: 520, overflow: 'auto', margin: '0 -6px', padding: '0 6px' }}>
        {a.viewingOrder.map((o, i) => (
          <Link key={o.id + ':' + i} to={'/anime/' + o.url} className="lift row" style={{ gap: 14, padding: 8, borderRadius: 14, background: o.current ? 'var(--accent-bg)' : undefined }} aria-current={o.current ? 'page' : undefined}>
            <Poster src={o.poster} alt="" style={{ width: 44, borderRadius: 8, flexShrink: 0 }} />
            <span className="col grow" style={{ gap: 2 }}>
              <span style={{ fontWeight: 700, fontSize: 15, lineHeight: 1.25 }} className="clamp2">{o.title}</span>
              <span style={{ fontSize: 14, color: 'var(--muted)' }}>{[o.kind, o.year, o.current ? 'эта страница' : o.note].filter(Boolean).join(' · ')}</span>
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}

function About({ a }: { a: AnimeFull }) {
  const [full, setFull] = useState(false);
  const text = a.description || 'Описания пока нет.';
  const long = text.length > 320;
  return (
    <section className="card col" style={{ padding: 24, gap: 14 }}>
      <h2 className="h3" style={{ fontSize: 22 }}>О тайтле</h2>
      <p style={{ margin: 0, color: 'var(--text-2)', lineHeight: 1.6, whiteSpace: 'pre-line' }}>{full || !long ? text : text.slice(0, 300).replace(/\s\S*$/, '') + '…'}</p>
      {long ? <button className="link" style={{ alignSelf: 'flex-start' }} onClick={() => setFull(!full)}>{full ? 'Свернуть' : 'Полное описание'}</button> : null}
    </section>
  );
}
