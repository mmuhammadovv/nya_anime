import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import type { AnimeCard } from '../../shared/types';
import { api, qs } from '../lib/api';
import { useAuth } from '../lib/auth';
import { I } from './ui';

const NAV: [string, string, boolean][] = [
  ['/', 'Главная', false],
  ['/catalog', 'Каталог', false],
  ['/top100', 'Топ-100', false],
  ['/tops', 'Мои топы', true],
  ['/tracker', 'Трекер', true],
  ['/calendar', 'Календарь', false],
  ['/guides', 'Гайды', false],
  ['/reports', 'Отчёты', true],
];

export function Header() {
  const { user } = useAuth();
  return (
    <header className="wrap header">
      <Link to="/" className="logo" aria-label="Nya Anime, на главную">
        Nya<span>.</span>
      </Link>
      <nav className="nav" aria-label="Разделы">
        {NAV.filter(([, , priv]) => !priv || user).map(([to, label]) => (
          <NavLink key={to} to={to} end={to === '/'}>
            {label}
          </NavLink>
        ))}
      </nav>
      <Search />
      {user ? <UserMenu /> : (
        <div className="row" style={{ gap: 8 }}>
          <Link to="/login" className="btn ghost sm">Войти</Link>
          <Link to="/register" className="btn primary sm" style={{ boxShadow: 'none' }}>Регистрация</Link>
        </div>
      )}
    </header>
  );
}

function Search() {
  const [q, setQ] = useState('');
  const [items, setItems] = useState<AnimeCard[] | null>(null);
  const [open, setOpen] = useState(false);
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const nav = useNavigate();

  // «/» — быстрый переход к поиску
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(t.tagName) && !t.isContentEditable) {
        e.preventDefault();
        input.current?.focus();
      }
    };
    const c = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener('keydown', k);
    window.addEventListener('mousedown', c);
    return () => {
      window.removeEventListener('keydown', k);
      window.removeEventListener('mousedown', c);
    };
  }, []);

  useEffect(() => {
    const s = q.trim();
    if (s.length < 2) {
      setItems(null);
      return;
    }
    const t = window.setTimeout(() => {
      api
        .get<{ items: AnimeCard[] }>('/api/anime/search' + qs({ q: s, limit: 8 }))
        .then((r) => {
          setItems(r.items);
          setSel(0);
        })
        .catch(() => setItems([]));
    }, 250);
    return () => window.clearTimeout(t);
  }, [q]);

  const go = (a: AnimeCard) => {
    setOpen(false);
    setQ('');
    input.current?.blur();
    nav('/anime/' + a.url);
  };

  return (
    <div className="search" ref={box}>
      <label>
        <I.search size={16} style={{ color: 'var(--muted-2)', flexShrink: 0 }} />
        <input
          ref={input}
          value={q}
          placeholder="Найти аниме"
          aria-label="Поиск аниме"
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (!items?.length) return;
            if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(items.length - 1, s + 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
            if (e.key === 'Enter') go(items[sel]);
            if (e.key === 'Escape') setOpen(false);
          }}
        />
        {!q ? <kbd>/</kbd> : null}
      </label>
      {open && items ? (
        <div className="search-pop" role="listbox" aria-label="Результаты поиска">
          {items.length ? (
            items.map((a, i) => (
              <a
                key={a.id}
                href={'/anime/' + a.url}
                className={i === sel ? 'sel' : ''}
                role="option"
                aria-selected={i === sel}
                onMouseEnter={() => setSel(i)}
                onClick={(e) => { e.preventDefault(); go(a); }}
              >
                <img src={a.poster || ''} alt="" />
                <div className="grow">
                  <div className="t clamp2">{a.title}</div>
                  <div className="s">{[a.kind, a.year, a.status].filter(Boolean).join(' · ')}</div>
                </div>
              </a>
            ))
          ) : (
            <div style={{ padding: 16, color: 'var(--muted)', fontSize: 15 }}>Ничего не нашлось. Попробуй другое название или английское.</div>
          )}
        </div>
      ) : null}
    </div>
  );
}

function UserMenu() {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const nav = useNavigate();
  useEffect(() => {
    const c = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener('mousedown', c);
    return () => window.removeEventListener('mousedown', c);
  }, []);
  if (!user) return null;
  return (
    <div style={{ position: 'relative' }} ref={ref}>
      <button className="avatar" aria-label="Меню аккаунта" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {(user.name || user.login).slice(0, 1).toUpperCase()}
      </button>
      {open ? (
        <div className="menu" onClick={() => setOpen(false)}>
          <div className="who">{user.name}{user.role === 'admin' ? ' · админ' : ''}</div>
          <Link to="/settings">Настройки и Telegram</Link>
          <button onClick={async () => { await logout(); nav('/'); }}>Выйти</button>
        </div>
      ) : null}
    </div>
  );
}
