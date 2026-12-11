import { useRef, useState } from 'react';
import type { User } from '../../shared/types';
import { I, Switch, useLoad, useToast } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';

export default function Settings() {
  const { user, setUser } = useAuth();
  if (!user) return null;
  return (
    <main className="wrap col" style={{ gap: 24, maxWidth: 880 }}>
      <h1 className="h1">Настройки</h1>
      <Telegram user={user} setUser={setUser} />
      <Profile user={user} setUser={setUser} />
      <Data />
      {user.role === 'admin' ? <Admin /> : null}
    </main>
  );
}

function Card({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return (
    <section className="card col" style={{ padding: 28, gap: 16 }}>
      <div className="col" style={{ gap: 4 }}>
        <h2 className="h3" style={{ fontSize: 22 }}>{title}</h2>
        {sub ? <p className="muted" style={{ margin: 0, fontSize: 15, lineHeight: 1.5 }}>{sub}</p> : null}
      </div>
      {children}
    </section>
  );
}

function Telegram({ user, setUser }: { user: User; setUser: (u: User) => void }) {
  const toast = useToast();
  const [code, setCode] = useState<{ code: string; bot: string | null; configured: boolean } | null>(null);
  const put = async (p: Partial<{ notifyEpisodes: boolean; notifyReports: boolean }>) => {
    try { const r = await api.put<{ user: User }>('/api/me', p); setUser(r.user); } catch (e: any) { toast(e.message); }
  };
  const getCode = async () => {
    try { setCode(await api.post('/api/me/telegram/code')); } catch (e: any) { toast(e.message); }
  };
  const unlink = async () => {
    if (!confirm('Отвязать Telegram? Уведомления перестанут приходить.')) return;
    const r = await api.del<{ user: User }>('/api/me/telegram');
    setUser(r.user);
  };
  return (
    <Card title="Telegram" sub="Бот присылает новые серии того, что смотришь, и отчёт по анонсам по понедельникам. Кнопки в боте сразу меняют трекер на сайте.">
      {user.telegram.linked ? (
        <div className="row" style={{ gap: 12 }}>
          <span className="chip green">Привязан{user.telegram.username ? ' · @' + user.telegram.username : ''}</span>
          <button className="btn ghost sm" onClick={async () => { try { const x = await api.post<{ sent: number }>('/api/reports/send'); toast(`Отчёт отправлен в Telegram (${x.sent})`); } catch (e: any) { toast(e.message); } }}>Прислать отчёт сейчас</button>
          <button className="btn ghost sm" onClick={unlink}>Отвязать</button>
        </div>
      ) : code ? (
        <div className="col" style={{ gap: 12 }}>
          {!code.configured ? <div className="err" style={{ fontSize: 15 }}>Бот ещё не настроен владельцем сайта: нет токена. Код сработает, когда бот появится.</div> : null}
          <ol style={{ margin: 0, paddingLeft: 22, lineHeight: 1.8, color: 'var(--text-2)' }}>
            <li>Открой бота {code.bot ? <a className="link" href={`https://t.me/${code.bot}?start=${code.code}`} target="_blank" rel="noreferrer">@{code.bot}</a> : 'в Telegram'}</li>
            <li>Нажми «Запустить» или отправь: <code style={{ background: '#0000004d', padding: '2px 8px', borderRadius: 8, fontWeight: 700 }}>/start {code.code}</code></li>
            <li>Обнови эту страницу. Код действует 15 минут.</li>
          </ol>
          {code.bot ? <a className="btn primary sm" style={{ alignSelf: 'flex-start', boxShadow: 'none' }} href={`https://t.me/${code.bot}?start=${code.code}`} target="_blank" rel="noreferrer"><I.send size={14} />Открыть бота</a> : null}
        </div>
      ) : (
        <button className="btn primary sm" style={{ alignSelf: 'flex-start', boxShadow: 'none' }} onClick={getCode}>Привязать Telegram</button>
      )}
      <div className="col" style={{ gap: 10, paddingTop: 4 }}>
        <Toggle on={user.notifyEpisodes} label="Новые серии" sub="Для тайтлов в «Смотрю» и «В планах», кроме скрытых из календаря" onClick={() => put({ notifyEpisodes: !user.notifyEpisodes })} />
        <Toggle on={user.notifyReports} label="Отчёт по анонсам" sub="Понедельник, 9:00 по Ташкенту" onClick={() => put({ notifyReports: !user.notifyReports })} />
      </div>
    </Card>
  );
}

function Toggle({ on, label, sub, onClick }: { on: boolean; label: string; sub: string; onClick: () => void }) {
  return (
    <button className="row" aria-pressed={on} onClick={onClick} style={{ gap: 14, border: 0, background: 'none', padding: 0, cursor: 'pointer', textAlign: 'left' }}>
      <Switch on={on} />
      <span className="col"><span style={{ fontWeight: 600 }}>{label}</span><span className="muted" style={{ fontSize: 14 }}>{sub}</span></span>
    </button>
  );
}

function Profile({ user, setUser }: { user: User; setUser: (u: User) => void }) {
  const toast = useToast();
  const [name, setName] = useState(user.name);
  const [oldP, setOldP] = useState('');
  const [newP, setNewP] = useState('');
  const saveName = async () => {
    try { const r = await api.put<{ user: User }>('/api/me', { name }); setUser(r.user); toast('Имя сохранено'); } catch (e: any) { toast(e.message); }
  };
  const savePass = async (e: React.FormEvent) => {
    e.preventDefault();
    try { await api.put('/api/me', { oldPassword: oldP, password: newP }); setOldP(''); setNewP(''); toast('Пароль изменён'); } catch (e: any) { toast(e.message); }
  };
  return (
    <Card title="Профиль" sub={`Логин: ${user.login}`}>
      <div className="row" style={{ gap: 10, alignItems: 'flex-end' }}>
        <label className="lbl grow">Как тебя называть<input className="field" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} /></label>
        <button className="btn ghost" disabled={name === user.name} onClick={saveName}>Сохранить</button>
      </div>
      <form className="row" style={{ gap: 10, alignItems: 'flex-end' }} onSubmit={savePass}>
        <input type="text" autoComplete="username" value={user.login} readOnly hidden />
        <label className="lbl grow">Старый пароль<input className="field" type="password" autoComplete="current-password" value={oldP} onChange={(e) => setOldP(e.target.value)} required /></label>
        <label className="lbl grow">Новый пароль<input className="field" type="password" autoComplete="new-password" value={newP} onChange={(e) => setNewP(e.target.value)} minLength={8} required /></label>
        <button className="btn ghost" type="submit">Сменить пароль</button>
      </form>
    </Card>
  );
}

function Data() {
  const toast = useToast();
  const file = useRef<HTMLInputElement>(null);
  const imp = async (f: File) => {
    try {
      const d = JSON.parse(await f.text());
      const r = await api.post<{ imported: number }>('/api/me/import', d);
      toast(`Загружено записей: ${r.imported}`);
    } catch (e: any) { toast(e.message || 'Файл не читается'); }
  };
  return (
    <Card title="Мои данные" sub="Трекер, топы, скрытое и решения по анонсам одним файлом. Можно перенести в другой аккаунт.">
      <div className="row" style={{ gap: 10 }}>
        <a className="btn ghost sm" href="/api/me/export" download>Скачать JSON</a>
        <button className="btn ghost sm" onClick={() => file.current?.click()}>Загрузить из файла</button>
        <input ref={file} type="file" accept="application/json,.json" hidden onChange={(e) => e.target.files?.[0] && imp(e.target.files[0])} />
      </div>
    </Card>
  );
}

function Admin() {
  const toast = useToast();
  const users = useLoad(() => api.get<{ items: { id: number; login: string; name: string; role: string; created_at: number; tg: number }[] }>('/api/admin/users'), []);
  const hook = async () => {
    try { const r = await api.post<{ ok: boolean; hook: string }>('/api/admin/telegram/webhook'); toast(r.ok ? 'Бот подключён: ' + r.hook : 'Telegram не принял вебхук'); } catch (e: any) { toast(e.message); }
  };
  const seed = async () => {
    if (!confirm('Загрузить архив (просмотренное из Топ-100 и два архивных топа) ещё раз? Существующие записи не пропадут.')) return;
    try { const r = await api.post<{ entries: number }>('/api/admin/seed'); toast('Архив загружен: ' + r.entries); } catch (e: any) { toast(e.message); }
  };
  return (
    <Card title="Админ" sub="Видно только владельцу.">
      <div className="row" style={{ gap: 10 }}>
        <button className="btn ghost sm" onClick={hook}><I.send size={14} />Подключить бота к сайту</button>
        <button className="btn ghost sm" onClick={seed}>Загрузить архив заново</button>
      </div>
      <div className="col" style={{ gap: 6 }}>
        <span style={{ fontWeight: 700, fontSize: 15 }}>Пользователи: {users.data?.items.length ?? '…'}</span>
        {users.data?.items.map((u) => (
          <div key={u.id} className="row" style={{ gap: 12, fontSize: 14, padding: '8px 12px', borderRadius: 12, background: '#ffffff08' }}>
            <span style={{ fontWeight: 600, width: 160 }} className="ellipsis">{u.login}</span>
            <span className="muted grow ellipsis">{u.name}</span>
            {u.role === 'admin' ? <span className="chip accent" style={{ height: 24, fontSize: 12 }}>админ</span> : null}
            {u.tg ? <span className="chip" style={{ height: 24, fontSize: 12 }}>Telegram</span> : null}
            <span className="faint">{new Date(u.created_at * 1000).toLocaleDateString('ru-RU')}</span>
          </div>
        ))}
      </div>
    </Card>
  );
}
