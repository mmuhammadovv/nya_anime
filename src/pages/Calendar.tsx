import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import type { Entry, Report, ScheduleItem, Status } from '../../shared/types';
import { Ambient, ErrorBox, I, Poster, Skeleton, Switch, useLoad, useToast } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fullPoster } from '../lib/entry';
import { countdown, dayIndex, hhmm, MONTH_GEN, plural, tash, WD, WEEKDAY } from '../lib/format';

type Mine = { status: Status; episode: number } | null;
type Item = ScheduleItem & { mine: Mine };
type Hidden = { id: number; title: string | null; poster: string | null };
type Sched = { now: number; items: Item[]; hidden: Hidden[] };

export default function Calendar() {
  const { user } = useAuth();
  const toast = useToast();
  const s = useLoad(() => api.get<Sched>('/api/schedule'), [user?.id]);
  const [onlyMine, setOnlyMine] = useState(() => localStorage.getItem('cal.mine') === '1');
  const [day, setDay] = useState(0);
  const [undo, setUndo] = useState<Item | null>(null);
  const [showHid, setShowHid] = useState(false);

  const nowSec = s.data?.now ?? Math.floor(Date.now() / 1000);
  const today = dayIndex(nowSec);
  const items = s.data?.items || [];
  const isMine = (x: Item) => !!x.mine && x.mine.status !== 'dropped';
  const pool = onlyMine ? items.filter(isMine) : items;

  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => {
    const d = today + i;
    const all = pool.filter((x) => dayIndex(x.next) === d);
    const my = items.filter((x) => dayIndex(x.next) === d && isMine(x)).length;
    return { i, d, n: all.length, my };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [s.data, onlyMine]);

  const list = pool.filter((x) => dayIndex(x.next) === today + day);
  const upcoming = items.filter((x) => isMine(x) && x.next > nowSec).slice(0, 2);
  const dayDate = tash((today + day) * 86400 - 5 * 3600 + 3600);

  const track = async (x: Item) => {
    if (!user) return toast({ text: 'Войди, чтобы отслеживать', action: { label: 'Войти', run: () => (location.href = '/login?next=/calendar') } });
    try {
      const r = await api.put<{ entry: Entry }>('/api/entries/' + x.id, { status: 'planned', notify: true });
      s.setData((d) => d && { ...d, items: d.items.map((y) => (y.id === x.id ? { ...y, mine: { status: r.entry.status, episode: r.entry.episode } } : y)) });
      toast(`«${x.title}» в планах. Напомним в Telegram, когда выйдет серия.`);
    } catch (e: any) { toast(e.message); }
  };
  const untrack = async (x: Item) => {
    await api.del('/api/entries/' + x.id).catch(() => {});
    s.setData((d) => d && { ...d, items: d.items.map((y) => (y.id === x.id ? { ...y, mine: null } : y)) });
  };
  const hide = async (x: Item) => {
    if (!user) return toast('Войди, чтобы скрывать тайтлы');
    await api.post('/api/dismissed', { animeId: x.id, kind: 'calendar', title: x.title, poster: x.poster }).catch(() => {});
    s.setData((d) => d && { ...d, items: d.items.filter((y) => y.id !== x.id), hidden: [{ id: x.id, title: x.title, poster: x.poster }, ...d.hidden] });
    setUndo(x);
  };
  const unhide = async (id: number) => {
    await api.del(`/api/dismissed/calendar/${id}`).catch(() => {});
    setUndo(null);
    s.reload();
  };

  return (
    <div className="page">
      <Ambient src={upcoming[0] ? fullPoster(upcoming[0].poster) : null} />
      <main className="wrap col" style={{ gap: 32 }}>
        <div className="row" style={{ alignItems: 'flex-end', gap: 16 }}>
          <h1 className="h1">Календарь</h1>
          <span className="muted" style={{ fontSize: 15, paddingBottom: 4 }}>Время ташкентское, UTC+5</span>
          {user ? (
            <button className="switch-btn" aria-pressed={onlyMine} style={{ marginLeft: 'auto' }} onClick={() => { setOnlyMine(!onlyMine); localStorage.setItem('cal.mine', onlyMine ? '0' : '1'); }}>
              <Switch on={onlyMine} />Только мои
            </button>
          ) : null}
        </div>

        {upcoming.length ? (
          <section aria-label="Твои ближайшие серии" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20 }}>
            {upcoming.map((x) => {
              const behind = x.mine ? x.episode - 1 - x.mine.episode : 0;
              return (
                <Link key={x.id} to={'/anime/' + x.url} className="lift row" style={{ gap: 22, padding: 20, borderRadius: 22, background: '#ffffff12' }}>
                  <Poster src={x.poster} alt={'Постер «' + x.title + '»'} style={{ width: 96, borderRadius: 14, flexShrink: 0, boxShadow: '0 12px 30px #00000066' }} />
                  <span className="col grow" style={{ gap: 8 }}>
                    <span className="ellipsis" style={{ fontSize: 22, fontWeight: 800 }}>{x.title}</span>
                    <span style={{ fontSize: 16, color: 'var(--text-2)' }}>{x.episode}-я серия{x.total ? ' из ' + x.total : ''} · {WEEKDAY[tash(x.next).getUTCDay()].toLowerCase()}, {hhmm(x.next)}</span>
                    <span style={{ fontSize: 28, fontWeight: 800, color: 'var(--accent-soft)', letterSpacing: '-0.02em' }}>{countdown(x.next - nowSec)}</span>
                    <span style={{ fontSize: 15, fontWeight: 600, color: behind > 0 ? 'var(--accent-pale)' : 'var(--green)' }}>
                      {behind > 0 ? `${x.episode - 1}-я уже вышла, ты на ${x.mine!.episode}-й` : 'Все вышедшие серии просмотрены'}
                    </span>
                  </span>
                </Link>
              );
            })}
          </section>
        ) : null}

        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 8fr) minmax(0, 4fr)', gap: 24, alignItems: 'start' }}>
          <section className="col" style={{ gap: 18, minWidth: 0 }}>
            <div role="tablist" aria-label="Дни недели" style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 6, padding: 6, borderRadius: 22, background: 'var(--card)' }}>
              {days.map(({ i, d, n, my }) => {
                const on = i === day;
                const dt = tash(d * 86400 - 5 * 3600 + 3600);
                return (
                  <button key={i} role="tab" aria-selected={on} onClick={() => setDay(i)} className="col" style={{ height: 86, border: 0, borderRadius: 16, cursor: 'pointer', alignItems: 'center', justifyContent: 'center', gap: 4, background: on ? '#fff' : 'transparent', color: on ? 'var(--bg)' : 'var(--text)' }}>
                    <span style={{ fontSize: 14, fontWeight: 600, color: on ? '#5b5468' : 'var(--muted-2)' }}>{i === 0 ? 'Сегодня' : i === 1 ? 'Завтра' : WD[dt.getUTCDay()]}</span>
                    <span style={{ fontSize: 24, fontWeight: 800, lineHeight: 1 }}>{dt.getUTCDate()}</span>
                    <span style={{ fontSize: 13, fontWeight: 700, whiteSpace: 'nowrap', color: my ? (on ? 'var(--accent)' : 'var(--accent-soft)') : on ? '#5b5468' : 'var(--muted-2)' }}>
                      {my ? (onlyMine ? `${my} твоих` : `${n} · ${my} твоих`) : n}
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="row" style={{ alignItems: 'baseline', gap: 12 }}>
              <h2 className="h2">{WEEKDAY[dayDate.getUTCDay()]}, {dayDate.getUTCDate()} {MONTH_GEN[dayDate.getUTCMonth()]}</h2>
              <span className="muted">{list.length} {plural(list.length, 'серия', 'серии', 'серий')}</span>
            </div>
            {s.error ? <ErrorBox text={s.error} retry={s.reload} /> : null}
            <div className="col" style={{ gap: 8 }}>
              {s.loading && !s.data ? Array.from({ length: 6 }, (_, i) => <Skeleton key={i} h={92} r={18} />) : null}
              {list.map((x) => {
                const on = isMine(x);
                return (
                  <div key={x.id + ':' + x.episode} className="lift" style={{ display: 'grid', gridTemplateColumns: '64px 48px minmax(0, 1fr) auto 38px', gap: 16, alignItems: 'center', padding: '10px 14px 10px 8px', borderRadius: 18, background: on ? '#ff5a6e1f' : 'var(--card)' }}>
                    <span style={{ fontSize: 18, fontWeight: 800, textAlign: 'center', color: x.next <= nowSec ? 'var(--muted-2)' : undefined }}>{hhmm(x.next)}</span>
                    <Link to={'/anime/' + x.url}><Poster src={x.poster} alt={'Постер «' + x.title + '»'} style={{ width: 48, borderRadius: 8 }} /></Link>
                    <span className="col" style={{ gap: 2, minWidth: 0 }}>
                      <Link to={'/anime/' + x.url} className="ellipsis" style={{ fontWeight: 700, fontSize: 16 }}>{x.title}</Link>
                      <span style={{ fontSize: 14, color: 'var(--muted)' }}>{x.episode}-я серия{x.total ? ' из ' + x.total : ''}{x.total && x.episode === x.total ? ' · финал' : ''}{x.next <= nowSec ? ' · уже вышла' : ''}</span>
                    </span>
                    {x.mine && x.mine.status !== 'planned' ? (
                      <span className="chip" style={{ height: 38, fontSize: 14, background: 'var(--accent)', color: '#fff' }}>В трекере · ты на {x.mine.episode}-й</span>
                    ) : (
                      <button className="row" aria-pressed={on} onClick={() => (on ? untrack(x) : track(x))} style={{ height: 38, padding: '0 14px', borderRadius: 999, border: 0, gap: 8, fontSize: 14, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap', background: on ? 'var(--accent)' : '#ffffff14', color: on ? '#fff' : 'var(--text-2)' }}>
                        {on ? <I.check size={14} /> : <I.plus size={14} />}{on ? 'Отслеживаю' : 'Отслеживать'}
                      </button>
                    )}
                    <button className="icon-btn" aria-label={'Скрыть «' + x.title + '» из календаря'} title="Скрыть из календаря" onClick={() => hide(x)} style={{ width: 38, height: 38 }}><I.eyeOff size={16} /></button>
                  </div>
                );
              })}
              {undo ? (
                <div className="row" style={{ padding: '14px 18px', borderRadius: 16, background: '#ffffff1a', fontSize: 15 }}>
                  <span className="grow">«{undo.title}» убран из календаря и уведомлений</span>
                  <button className="link" onClick={() => unhide(undo.id)}>Вернуть</button>
                </div>
              ) : null}
              {s.data && !list.length ? <div className="empty" style={{ padding: 40 }}>{onlyMine ? 'В этот день у тебя ничего не выходит.' : 'В этот день ничего не выходит.'}</div> : null}
            </div>
            {s.data?.hidden.length ? (
              <div className="col" style={{ gap: 8, paddingTop: 6 }}>
                <button className="link" style={{ alignSelf: 'flex-start', color: 'var(--muted-2)' }} onClick={() => setShowHid(!showHid)}>
                  {showHid ? 'Свернуть скрытые' : `Скрытые тайтлы: ${s.data.hidden.length}`}
                </button>
                {showHid ? s.data.hidden.map((h) => (
                  <div key={h.id} className="row" style={{ gap: 12, padding: '8px 12px', borderRadius: 14, background: 'var(--card)' }}>
                    <Poster src={h.poster} alt="" style={{ width: 32, borderRadius: 6 }} />
                    <span className="grow ellipsis" style={{ fontWeight: 600 }}>{h.title || 'Тайтл #' + h.id}</span>
                    <button className="btn ghost xs" onClick={() => unhide(h.id)}>Вернуть</button>
                  </div>
                )) : null}
              </div>
            ) : null}
          </section>

          <aside className="col" style={{ gap: 16, minWidth: 0 }}>
            {user ? <Announcements /> : (
              <section className="card pad col" style={{ gap: 10 }}>
                <h2 className="h3">Свой календарь</h2>
                <p className="muted" style={{ margin: 0, fontSize: 15, lineHeight: 1.5 }}>Войди, чтобы видеть только свои тайтлы, скрывать лишнее и получать серии в Telegram.</p>
                <Link className="btn primary sm" to="/register" style={{ alignSelf: 'flex-start', boxShadow: 'none' }}>Создать аккаунт</Link>
              </section>
            )}
            <section className="card pad col" style={{ gap: 10 }}>
              <h2 className="h3">Уведомления</h2>
              <p className="muted" style={{ margin: 0, fontSize: 15, lineHeight: 1.5 }}>Бот в Telegram пишет, когда выходит серия того, что ты смотришь. По понедельникам приходит отчёт по анонсам.</p>
              <Link className="link" to="/settings">Настроить бота</Link>
            </section>
          </aside>
        </div>
      </main>
    </div>
  );
}

export function Announcements({ limit = 4 }: { limit?: number }) {
  const toast = useToast();
  const r = useLoad(() => api.get<{ items: Report[]; decisions: Record<number, 'track' | 'skip'> }>('/api/reports'), []);
  const [dec, setDec] = useState<Record<number, string>>({});
  const [building, setBuilding] = useState(false);
  const rep = r.data?.items[0];
  const decisions = { ...(r.data?.decisions || {}), ...dec };
  const list = (rep?.items || []).filter((x) => !decisions[x.id] || dec[x.id]).slice(0, limit);
  const decide = async (id: number, d: 'track' | 'skip') => {
    setDec((x) => ({ ...x, [id]: d }));
    await api.post('/api/decisions', { animeId: id, decision: d }).catch((e) => toast(e.message));
  };
  const build = async () => {
    setBuilding(true);
    try { await api.post('/api/reports/build'); r.reload(); } catch (e: any) { toast(e.message); } finally { setBuilding(false); }
  };
  return (
    <section className="card col" style={{ padding: 24, gap: 14 }}>
      <div className="row" style={{ alignItems: 'baseline' }}>
        <h2 className="h3" style={{ fontSize: 22 }}>Анонсы для тебя</h2>
        <Link className="link" to="/reports" style={{ marginLeft: 'auto' }}>Все анонсы</Link>
      </div>
      {r.loading && !r.data ? <Skeleton h={200} /> : null}
      {r.data && !rep ? (
        <div className="col" style={{ gap: 10 }}>
          <p className="muted" style={{ margin: 0, fontSize: 15 }}>Отчёт собирается по понедельникам. Можно собрать сейчас.</p>
          <button className="btn ghost sm" disabled={building} onClick={build} style={{ alignSelf: 'flex-start' }}>{building ? 'Собираю…' : 'Собрать отчёт'}</button>
        </div>
      ) : null}
      {rep && !list.length ? <p className="muted" style={{ margin: 0, fontSize: 15 }}>По всем анонсам этой недели ты уже решил.</p> : null}
      {list.map((a) => {
        const v = dec[a.id];
        return (
          <div key={a.id} className="row" style={{ gap: 14, alignItems: 'flex-start' }}>
            <Link to={'/anime/' + a.url}><Poster src={a.poster} alt={'Постер «' + a.title + '»'} style={{ width: 56, borderRadius: 10, flexShrink: 0 }} /></Link>
            <div className="col grow" style={{ gap: 4 }}>
              <Link to={'/anime/' + a.url} className="clamp2" style={{ fontWeight: 700, fontSize: 15, lineHeight: 1.3 }}>{a.title}</Link>
              <span style={{ fontSize: 14, color: 'var(--muted)' }}>{a.history || a.why}</span>
              {v ? (
                <span style={{ marginTop: 4, fontSize: 14, fontWeight: 600, color: v === 'track' ? 'var(--green)' : 'var(--faint)' }}>{v === 'track' ? 'Отслеживаешь · напомним в день выхода' : 'Пропущено'}</span>
              ) : (
                <span className="row" style={{ gap: 6, marginTop: 4 }}>
                  <button className="btn primary xs" style={{ boxShadow: 'none' }} onClick={() => decide(a.id, 'track')}>Отслеживать</button>
                  <button className="btn ghost xs" onClick={() => decide(a.id, 'skip')}>Пропустить</button>
                </span>
              )}
            </div>
          </div>
        );
      })}
    </section>
  );
}
