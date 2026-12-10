import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { Entry, Status, Top, TopItem } from '../../shared/types';
import { STATUS_LABEL } from '../../shared/types';
import { ErrorBox, I, Modal, Poster, Skeleton, useLoad, useToast } from '../components/ui';
import { api } from '../lib/api';
import { plural } from '../lib/format';

type Taste = { liked: { id: number; title: string; score: number | null }[]; dropped: number; dismissed: number; genres: string[] };
const NEW = -1;

export default function Tops() {
  const toast = useToast();
  const [sp, setSp] = useSearchParams();
  const tops = useLoad(() => api.get<{ items: Top[] }>('/api/tops'), []);
  const taste = useLoad(() => api.get<Taste>('/api/taste'), []);
  const ents = useLoad(() => api.get<{ items: Entry[] }>('/api/entries'), []);
  const [mine, setMine] = useState<Record<number, Status>>({});
  useEffect(() => setMine(Object.fromEntries((ents.data?.items || []).map((e) => [e.animeId, e.status]))), [ents.data]);

  const list = tops.data?.items || [];
  const selId = sp.get('top') ? Number(sp.get('top')) : list[0]?.id ?? NEW;
  const sel = list.find((t) => t.id === selId) || null;
  const pick = (id: number) => setSp(id === NEW ? { top: 'new' } : { top: String(id) }, { replace: true });
  const isNew = sp.get('top') === 'new' || (!list.length && !!tops.data);

  const replace = (t: Top) => tops.setData((d) => d && { items: d.items.some((x) => x.id === t.id) ? d.items.map((x) => (x.id === t.id ? t : x)) : [...d.items, t] });

  return (
    <main className="wrap" style={{ display: 'grid', gridTemplateColumns: '290px minmax(0, 1fr)', gap: 32, alignItems: 'start' }}>
      <aside className="col" style={{ gap: 16 }}>
        <h1 className="h1" style={{ fontSize: 40 }}>Мои топы</h1>
        {tops.error ? <ErrorBox text={tops.error} retry={tops.reload} /> : null}
        <div role="tablist" aria-label="Сохранённые топы" className="col" style={{ gap: 8 }}>
          {tops.loading && !tops.data ? [0, 1].map((i) => <Skeleton key={i} h={76} r={18} />) : null}
          {list.map((t) => {
            const on = !isNew && t.id === sel?.id;
            return (
              <button key={t.id} role="tab" aria-selected={on} onClick={() => pick(t.id)} className="row" style={{ gap: 12, padding: 12, borderRadius: 18, border: 0, cursor: 'pointer', textAlign: 'left', background: on ? '#fff' : 'var(--card)', color: on ? 'var(--bg)' : 'var(--text)' }}>
                <span className="row" style={{ gap: 0, marginRight: 4 }}>
                  {t.items.slice(0, 3).map((c, i) => (
                    <Poster key={c.id} src={c.poster} alt="" style={{ width: 34, borderRadius: 6, marginLeft: i ? -14 : 0, boxShadow: '0 4px 10px #00000066', border: `2px solid ${on ? '#fff' : '#2a2433'}` }} />
                  ))}
                </span>
                <span className="col grow" style={{ gap: 2 }}>
                  <span className="ellipsis" style={{ fontWeight: 700, fontSize: 16 }}>{t.name}</span>
                  <span style={{ fontSize: 14, color: on ? '#5b5468' : 'var(--muted)' }}>{t.items.length} {plural(t.items.length, 'тайтл', 'тайтла', 'тайтлов')}{t.source === 'archive' ? ' · из архива' : t.source === 'manual' ? ' · от Claude' : ''}</span>
                </span>
              </button>
            );
          })}
        </div>
        <button className="btn ghost" onClick={() => pick(NEW)} style={{ background: isNew ? 'var(--accent-bg)' : undefined }}><I.plus size={16} />Новый топ</button>
        {taste.data ? (
          <section className="card col" style={{ padding: 18, gap: 10 }}>
            <h2 style={{ fontSize: 18, fontWeight: 800 }}>На что опирается</h2>
            <p className="muted" style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }}>
              {taste.data.liked.length
                ? `${taste.data.liked.length} ${plural(taste.data.liked.length, 'тайтл, который', 'тайтла, которые', 'тайтлов, которые')} тебе понравились. Оценки из трекера весят больше.`
                : 'Пока не на что: отметь в трекере просмотренное и поставь оценки.'}
              {taste.data.dismissed ? ` Убранное кнопкой × больше не предлагается (${taste.data.dismissed}).` : ''}
            </p>
            <div className="row" style={{ flexWrap: 'wrap', gap: 6, fontSize: 13, fontWeight: 600 }}>
              {taste.data.liked.slice(0, 8).map((l) => <span key={l.id} style={{ padding: '5px 10px', borderRadius: 999, background: '#ffffff14' }}>{l.title.length > 22 ? l.title.slice(0, 20) + '…' : l.title}</span>)}
              {taste.data.liked.length > 8 ? <Link to="/tracker?tab=completed" style={{ padding: '5px 10px', color: 'var(--accent-soft)' }}>ещё {taste.data.liked.length - 8}</Link> : null}
            </div>
          </section>
        ) : null}
      </aside>

      <section className="col" style={{ gap: 20, minWidth: 0 }}>
        {isNew ? (
          <Editor key="new" top={null} onSaved={(t) => { replace(t); pick(t.id); }} />
        ) : sel ? (
          <Editor key={sel.id} top={sel} mine={mine} setMine={setMine} onSaved={replace} onDeleted={() => { tops.setData((d) => d && { items: d.items.filter((x) => x.id !== sel.id) }); setSp({}, { replace: true }); toast('Топ удалён'); }} />
        ) : tops.loading ? <Skeleton h={400} r={22} /> : null}
      </section>
    </main>
  );
}

function Editor({ top, mine = {}, setMine, onSaved, onDeleted }: { top: Top | null; mine?: Record<number, Status>; setMine?: (f: (m: Record<number, Status>) => Record<number, Status>) => void; onSaved: (t: Top) => void; onDeleted?: () => void }) {
  const toast = useToast();
  const [prompt, setPrompt] = useState(top?.prompt || '');
  const [name, setName] = useState(top?.name || '');
  const [busy, setBusy] = useState<'' | 'build' | 'copy' | 'drop'>('');
  const [all, setAll] = useState(false);
  const [paste, setPaste] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [droppedN, setDroppedN] = useState(0);
  const items = top?.items || [];
  const changed = top ? prompt.trim() !== top.prompt.trim() : !!prompt.trim();

  const build = async () => {
    setBusy('build');
    try {
      const r = top
        ? await api.put<{ top: Top }>('/api/tops/' + top.id, { prompt, rebuild: true })
        : await api.post<{ top: Top }>('/api/tops', { prompt, name });
      onSaved(r.top);
      setDroppedN(0);
      toast(top ? 'Топ обновлён' : 'Топ собран и сохранён');
    } catch (e: any) { toast(e.message); } finally { setBusy(''); }
  };
  const copy = async () => {
    setBusy('copy');
    try {
      const r = await api.post<{ text: string }>('/api/tops/claude-prompt', { prompt });
      await navigator.clipboard.writeText(r.text);
      toast({ text: 'Запрос скопирован. Вставь его в Claude, а ответ — сюда.', action: { label: 'Вставить ответ', run: () => setPaste(true) } });
    } catch (e: any) { toast(e.message || 'Не получилось скопировать'); } finally { setBusy(''); }
  };
  const drop = async (it: TopItem) => {
    if (!top) return;
    try {
      const r = await api.post<{ top: Top }>(`/api/tops/${top.id}/drop`, { animeId: it.id });
      onSaved(r.top);
      setDroppedN((n) => n + 1);
    } catch (e: any) { toast(e.message); }
  };
  const plan = async (it: TopItem) => {
    const cur = mine[it.id];
    try {
      if (cur === 'planned') {
        await api.del('/api/entries/' + it.id);
        setMine?.((m) => { const n = { ...m }; delete n[it.id]; return n; });
      } else if (!cur) {
        await api.put('/api/entries/' + it.id, { status: 'planned' });
        setMine?.((m) => ({ ...m, [it.id]: 'planned' }));
        toast(`«${it.title}» в планах`);
      }
    } catch (e: any) { toast(e.message); }
  };
  const rename = async () => {
    setRenaming(false);
    if (!top || !name.trim() || name === top.name) return setName(top?.name || '');
    const r = await api.put<{ top: Top }>('/api/tops/' + top.id, { name }).catch(() => null);
    if (r) onSaved(r.top);
  };
  const del = async () => {
    if (!top || !confirm(`Удалить топ «${top.name}»?`)) return;
    await api.del('/api/tops/' + top.id).catch(() => {});
    onDeleted?.();
  };

  const shown = all ? items : items.slice(0, 10);
  const meta = top ? `${items.length} ${plural(items.length, 'тайтл', 'тайтла', 'тайтлов')} · обновлён ${new Date(top.updatedAt * 1000).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })}` : 'Новый';

  return (
    <>
      <div className="card col" style={{ padding: 24, gap: 16 }}>
        <div className="row" style={{ alignItems: 'baseline', gap: 12 }}>
          {renaming ? (
            <input className="field" autoFocus value={name} onChange={(e) => setName(e.target.value)} onBlur={rename} onKeyDown={(e) => e.key === 'Enter' && rename()} maxLength={80} aria-label="Название топа" style={{ fontSize: 24, fontWeight: 800, maxWidth: 520 }} />
          ) : (
            <h2 style={{ fontSize: 30, fontWeight: 800, letterSpacing: '-0.02em' }}>{top ? top.name : 'Новый топ'}</h2>
          )}
          <span className="muted" style={{ fontSize: 15 }}>{meta}</span>
          {top ? (
            <span className="row" style={{ marginLeft: 'auto', gap: 6 }}>
              <button className="icon-btn" aria-label="Переименовать" title="Переименовать" onClick={() => setRenaming(true)}><I.edit size={16} /></button>
              <button className="icon-btn" aria-label="Удалить топ" title="Удалить топ" onClick={del}><I.trash size={16} /></button>
            </span>
          ) : null}
        </div>
        <label className="lbl">
          Что хочешь посмотреть? Пиши как другу
          <textarea className="field" rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)} maxLength={1000}
            placeholder="Например: спокойное и уютное, как Фрирен, до 26 серий, без исекаев"
            onKeyDown={(e) => (e.metaKey || e.ctrlKey) && e.key === 'Enter' && build()} style={{ resize: 'vertical', minHeight: 84, lineHeight: 1.5 }} />
        </label>
        {top?.rules.length ? (
          <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
            {top.rules.map((r) => <span key={r} className="chip accent" style={{ height: 30, fontSize: 13 }}>{r}</span>)}
          </div>
        ) : null}
        <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
          <button className="btn primary" disabled={!!busy} onClick={build}>
            <I.refresh size={16} />{busy === 'build' ? 'Собираю, это до минуты…' : top ? (changed ? 'Пересобрать по запросу' : 'Обновить топ') : 'Собрать топ'}
          </button>
          <button className="btn ghost" disabled={!!busy} onClick={copy}><I.copy size={16} />{busy === 'copy' ? 'Готовлю…' : 'Скопировать запрос для Claude'}</button>
          <button className="btn ghost" disabled={!!busy} onClick={() => setPaste(true)}><I.paste size={16} />Вставить ответ Claude</button>
          {droppedN ? <span className="muted" style={{ fontSize: 14, marginLeft: 6 }}>Убрано {droppedN}: следующий топ это учтёт</span> : null}
        </div>
      </div>

      {busy === 'build' && !items.length ? Array.from({ length: 5 }, (_, i) => <Skeleton key={i} h={120} r={20} />) : null}
      {items.length ? (
        <ol className="col" style={{ gap: 10, listStyle: 'none', margin: 0, padding: 0, opacity: busy === 'build' ? 0.5 : 1, transition: 'opacity .2s' }}>
          {shown.map((it, i) => {
            const st = mine[it.id];
            return (
              <li key={it.id} className="lift" style={{ display: 'grid', gridTemplateColumns: '44px 72px minmax(0, 1fr) auto', gap: 18, alignItems: 'center', padding: '12px 16px 12px 12px', borderRadius: 20, background: 'var(--card)' }}>
                <span style={{ fontSize: 26, fontWeight: 800, textAlign: 'center', color: i < 3 ? 'var(--accent-soft)' : 'var(--muted-2)' }}>{i + 1}</span>
                <Link to={'/anime/' + it.url} className="pz" style={{ borderRadius: 12 }}><Poster src={it.poster} alt={'Постер «' + it.title + '»'} /></Link>
                <span className="col" style={{ gap: 6, minWidth: 0 }}>
                  <Link to={'/anime/' + it.url} style={{ fontWeight: 700, fontSize: 18, lineHeight: 1.25 }}>{it.title}</Link>
                  <span style={{ fontSize: 15, color: 'var(--text-2)', lineHeight: 1.4 }}>{it.why}</span>
                  <span className="row" style={{ gap: 14, fontSize: 14, color: 'var(--muted)', flexWrap: 'wrap' }}>
                    {it.mal || it.rating ? <span className="row" style={{ gap: 4, fontWeight: 700, color: 'var(--text)' }}><I.star size={13} style={{ color: 'var(--yellow)' }} />{(it.mal || it.rating)!.toFixed(it.mal ? 2 : 1)}<span className="muted" style={{ fontWeight: 500 }}>{it.mal ? 'MAL' : 'Yummy'}</span></span> : null}
                    {it.episodes ? <span>{it.episodes}</span> : null}
                    {it.hooks ? <span style={{ color: it.hooks === 'Да' ? 'var(--green)' : 'var(--muted)' }}>{it.hooks === 'Да' ? 'Цепляет сразу' : it.hooks === 'Средне' ? 'Раскачивается' : 'Раскачивается долго'}</span> : null}
                  </span>
                </span>
                <span className="row" style={{ gap: 8 }}>
                  {st && st !== 'planned' ? (
                    <span className="chip outline" style={{ height: 38, fontSize: 14 }}>{STATUS_LABEL[st]}</span>
                  ) : (
                    <button aria-pressed={st === 'planned'} onClick={() => plan(it)} className="row" style={{ height: 38, padding: '0 14px', borderRadius: 999, border: 0, gap: 6, fontSize: 14, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap', background: st ? 'var(--green)' : '#ffffff14', color: st ? 'var(--green-bg)' : 'var(--text-2)' }}>
                      {st ? <I.check size={14} /> : <I.plus size={14} />}{st ? 'В планах' : 'В планы'}
                    </button>
                  )}
                  <button className="icon-btn" aria-label={'Не то, убрать «' + it.title + '» из топа'} title="Не то, убрать из топа" onClick={() => drop(it)} style={{ width: 38, height: 38 }}><I.x size={16} /></button>
                </span>
              </li>
            );
          })}
        </ol>
      ) : top && busy !== 'build' ? (
        <div className="empty dashed">Топ пустой. Поменяй запрос и нажми «Пересобрать».</div>
      ) : !top && busy !== 'build' ? (
        <div className="empty dashed">Здесь появятся 20 тайтлов под твой запрос. Каждый можно убрать кнопкой ×, и следующий топ это учтёт.</div>
      ) : null}
      {items.length > 10 && !all ? <button className="btn ghost" style={{ alignSelf: 'center' }} onClick={() => setAll(true)}>Показать все {items.length}</button> : null}
      {paste ? <PasteModal top={top} prompt={prompt} onClose={() => setPaste(false)} onSaved={(t, missed) => { setPaste(false); onSaved(t); toast(missed.length ? `Сохранено. Не нашёл на Yummy: ${missed.slice(0, 3).join(', ')}${missed.length > 3 ? '…' : ''}` : 'Ответ Claude сохранён как топ'); }} /> : null}
    </>
  );
}

function PasteModal({ top, prompt, onClose, onSaved }: { top: Top | null; prompt: string; onClose: () => void; onSaved: (t: Top, missed: string[]) => void }) {
  const [text, setText] = useState('');
  const [mode, setMode] = useState<'new' | 'replace'>(top ? 'replace' : 'new');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const n = useMemo(() => text.split('\n').filter((l) => /^\s*(\d+[.)]|[-•*])\s+/.test(l)).length, [text]);
  const save = async () => {
    setBusy(true);
    setErr('');
    try {
      const r = await api.post<{ top: Top; missed: string[] }>('/api/tops/import-text', { text, prompt, topId: mode === 'replace' ? top?.id : undefined, name: 'Топ от Claude' });
      onSaved(r.top, r.missed);
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <Modal onClose={onClose} label="Ответ Claude">
      <h2 className="h3">Вставь ответ Claude</h2>
      <p className="muted" style={{ margin: 0, fontSize: 15 }}>Нужен пронумерованный список: «1. Название — почему». Тайтлы найдём на Yummy Anime.</p>
      <textarea className="field" rows={10} autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder={'1. Фрирен — спокойное путешествие…\n2. …'} style={{ resize: 'vertical' }} />
      {top ? (
        <div className="seg" role="radiogroup" aria-label="Куда сохранить" style={{ alignSelf: 'flex-start' }}>
          <button role="radio" aria-checked={mode === 'replace'} onClick={() => setMode('replace')} style={{ height: 34, fontSize: 14 }}>Заменить «{top.name.length > 18 ? top.name.slice(0, 16) + '…' : top.name}»</button>
          <button role="radio" aria-checked={mode === 'new'} onClick={() => setMode('new')} style={{ height: 34, fontSize: 14 }}>Новый топ</button>
        </div>
      ) : null}
      {err ? <div className="err" style={{ fontSize: 15 }}>{err}</div> : null}
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        <span className="muted" style={{ marginRight: 'auto', fontSize: 14 }}>{n ? `Нашёл пунктов: ${n}` : ''}</span>
        <button className="btn ghost sm" onClick={onClose}>Отмена</button>
        <button className="btn primary sm" disabled={!n || busy} onClick={save}>{busy ? 'Ищу на Yummy…' : 'Сохранить'}</button>
      </div>
    </Modal>
  );
}
