import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { Report, ReportItem } from '../../shared/types';
import { ErrorBox, I, Poster, Skeleton, useLoad, useToast } from '../components/ui';
import { api } from '../lib/api';
import { fmtDate } from '../lib/format';

const GROUPS: [ReportItem['group'], string, string][] = [
  ['continuation', 'Продолжения того, что ты смотрел', 'Новые сезоны и фильмы франшиз из твоего трекера'],
  ['taste', 'Под твой вкус', 'Совпадают с жанрами, которые тебе нравятся'],
  ['popular', 'Самое ожидаемое', 'Больше всего ждут на Yummy Anime'],
];

export default function Reports() {
  const toast = useToast();
  const r = useLoad(() => api.get<{ items: Report[]; decisions: Record<number, 'track' | 'skip'> }>('/api/reports'), []);
  const [idx, setIdx] = useState(0);
  const [dec, setDec] = useState<Record<number, 'track' | 'skip' | null>>({});
  const [building, setBuilding] = useState(false);
  const reports = r.data?.items || [];
  const rep = reports[idx];
  const decisions: Record<number, 'track' | 'skip' | null> = { ...(r.data?.decisions || {}), ...dec };

  const decide = async (id: number, d: 'track' | 'skip' | null) => {
    setDec((x) => ({ ...x, [id]: d }));
    try {
      await api.post('/api/decisions', { animeId: id, decision: d });
      if (d === 'track') toast('Добавлено в планы. Напомним в Telegram, когда выйдет.');
    } catch (e: any) { toast(e.message); }
  };
  const [sending, setSending] = useState(false);
  const send = async () => {
    setSending(true);
    try {
      const x = await api.post<{ sent: number }>('/api/reports/send');
      toast(x.sent ? `Отправлено в Telegram: ${x.sent}` : 'Новых анонсов нет, бот так и написал');
      r.reload();
    } catch (e: any) { toast(e.message); } finally { setSending(false); }
  };
  const build = async () => {
    setBuilding(true);
    try { await api.post('/api/reports/build'); setIdx(0); r.reload(); toast('Отчёт собран'); } catch (e: any) { toast(e.message); } finally { setBuilding(false); }
  };

  return (
    <main className="wrap col" style={{ gap: 24 }}>
      <div className="row" style={{ alignItems: 'flex-end', gap: 16 }}>
        <div className="col" style={{ gap: 8 }}>
          <h1 className="h1">Отчёты по анонсам</h1>
          <span className="muted" style={{ fontSize: 16 }}>Каждый понедельник в 9:00. Приходит и в Telegram с кнопками «Отслеживать» и «Пропустить».</span>
        </div>
        <div className="row" style={{ marginLeft: 'auto', gap: 10 }}>
          <button className="btn ghost" disabled={building} onClick={build}><I.refresh size={16} />{building ? 'Собираю…' : 'Собрать сейчас'}</button>
          <button className="btn ghost" disabled={sending} onClick={send}><I.send size={16} />{sending ? 'Отправляю…' : 'Прислать в Telegram'}</button>
        </div>
      </div>
      {reports.length > 1 ? (
        <div className="seg" role="tablist" aria-label="Недели" style={{ alignSelf: 'flex-start', flexWrap: 'wrap' }}>
          {reports.slice(0, 6).map((x, i) => (
            <button key={x.id} role="tab" aria-selected={i === idx} onClick={() => setIdx(i)} style={{ height: 36, fontSize: 14 }}>{i === 0 ? 'Эта неделя' : 'Неделя от ' + fmtDate(x.createdAt)}</button>
          ))}
        </div>
      ) : null}
      {r.error ? <ErrorBox text={r.error} retry={r.reload} /> : null}
      {r.loading && !r.data ? <Skeleton h={400} r={22} /> : null}
      {r.data && !rep ? (
        <div className="empty">
          Отчётов ещё не было. Первый придёт в понедельник, а можно собрать прямо сейчас.
          <div style={{ marginTop: 14 }}><button className="btn primary sm" disabled={building} onClick={build}>{building ? 'Собираю…' : 'Собрать отчёт'}</button></div>
        </div>
      ) : null}
      {rep ? GROUPS.map(([g, title, sub]) => {
        const list = rep.items.filter((x) => x.group === g);
        if (!list.length) return null;
        return (
          <section key={g} className="col" style={{ gap: 14 }}>
            <div className="row" style={{ alignItems: 'baseline', gap: 12 }}>
              <h2 className="h2">{title}</h2>
              <span className="muted" style={{ fontSize: 15 }}>{sub}</span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12 }}>
              {list.map((a) => {
                const v = decisions[a.id];
                return (
                  <article key={a.id} className="card row" style={{ gap: 16, padding: 14, borderRadius: 20, alignItems: 'flex-start', opacity: v === 'skip' ? 0.55 : 1 }}>
                    <Link to={'/anime/' + a.url} className="pz" style={{ borderRadius: 12, flexShrink: 0, width: 84 }}><Poster src={a.poster} alt={'Постер «' + a.title + '»'} /></Link>
                    <div className="col grow" style={{ gap: 6 }}>
                      <Link to={'/anime/' + a.url} className="clamp2" style={{ fontWeight: 700, fontSize: 17, lineHeight: 1.3 }}>{a.title}</Link>
                      <span style={{ fontSize: 14, color: 'var(--muted)' }}>{[a.kind, a.year, a.genres.slice(0, 3).join(', ')].filter(Boolean).join(' · ')}</span>
                      <span style={{ fontSize: 15, color: 'var(--text-2)', lineHeight: 1.4 }}>{a.history || a.why}</span>
                      <div className="row" style={{ gap: 8, marginTop: 6 }}>
                        {v ? (
                          <>
                            <span style={{ fontSize: 14, fontWeight: 600, color: v === 'track' ? 'var(--green)' : 'var(--faint)' }}>{v === 'track' ? 'Отслеживаешь' : 'Пропущено'}</span>
                            <button className="link" style={{ fontSize: 14, color: 'var(--muted-2)' }} onClick={() => decide(a.id, null)}>Передумал</button>
                          </>
                        ) : (
                          <>
                            <button className="btn primary xs" style={{ boxShadow: 'none' }} onClick={() => decide(a.id, 'track')}>Отслеживать</button>
                            <button className="btn ghost xs" onClick={() => decide(a.id, 'skip')}>Пропустить</button>
                          </>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        );
      }) : null}
    </main>
  );
}
