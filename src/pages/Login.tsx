import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import type { User } from '../../shared/types';
import { Ambient } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';

export default function Login({ mode }: { mode: 'login' | 'register' }) {
  const { setUser } = useAuth();
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const [login, setLogin] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const reg = mode === 'register';
  const next = sp.get('next')?.startsWith('/') ? sp.get('next')! : '/';

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setBusy(true);
    try {
      const r = await api.post<{ user: User }>(reg ? '/api/auth/register' : '/api/auth/login', reg ? { login, name, password } : { login, password });
      setUser(r.user);
      nav(next, { replace: true });
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page">
      <Ambient />
      <main className="wrap" style={{ display: 'flex', justifyContent: 'center', paddingTop: 72 }}>
        <form onSubmit={submit} className="card col" style={{ width: 420, padding: 32, gap: 18 }}>
          <h1 className="h2" style={{ fontSize: 30 }}>{reg ? 'Регистрация' : 'Вход'}</h1>
          <label className="lbl">
            Логин
            <input className="field" autoComplete="username" value={login} onChange={(e) => setLogin(e.target.value)} required minLength={3} maxLength={32} autoFocus />
            {reg ? <span className="faint" style={{ fontSize: 13, fontWeight: 400 }}>Латиница, цифры, точка, дефис</span> : null}
          </label>
          {reg ? (
            <label className="lbl">
              Как тебя называть
              <input className="field" autoComplete="nickname" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder="Необязательно" />
            </label>
          ) : null}
          <label className="lbl">
            Пароль
            <input className="field" type="password" autoComplete={reg ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} required minLength={reg ? 8 : 1} />
            {reg ? <span className="faint" style={{ fontSize: 13, fontWeight: 400 }}>Не короче 8 символов</span> : null}
          </label>
          {err ? <div className="err" role="alert" style={{ fontSize: 15 }}>{err}</div> : null}
          <button className="btn primary" disabled={busy} type="submit">{busy ? 'Секунду…' : reg ? 'Создать аккаунт' : 'Войти'}</button>
          <div className="muted" style={{ fontSize: 15, textAlign: 'center' }}>
            {reg ? <>Уже есть аккаунт? <Link className="link" to={'/login' + (next !== '/' ? '?next=' + encodeURIComponent(next) : '')}>Войти</Link></> : <>Нет аккаунта? <Link className="link" to={'/register' + (next !== '/' ? '?next=' + encodeURIComponent(next) : '')}>Зарегистрироваться</Link></>}
          </div>
        </form>
      </main>
    </div>
  );
}
