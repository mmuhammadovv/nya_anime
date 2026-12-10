import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode, type SVGProps } from 'react';
import type { Status } from '../../shared/types';
import { STATUS_LABEL } from '../../shared/types';

// ---------- Иконки (обводка 2px, 24×24) ----------
type IP = SVGProps<SVGSVGElement> & { size?: number };
const Svg = ({ size = 18, children, ...p }: IP & { children: ReactNode }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...p}>
    {children}
  </svg>
);
export const I = {
  play: (p: IP) => <Svg {...p} fill="currentColor" stroke="none"><path d="M7 4.5v15l12-7.5z" /></Svg>,
  plus: (p: IP) => <Svg {...p} strokeWidth={2.5}><path d="M12 5v14M5 12h14" /></Svg>,
  x: (p: IP) => <Svg {...p} strokeWidth={2.4}><path d="M7 7l10 10M17 7L7 17" /></Svg>,
  check: (p: IP) => <Svg {...p} strokeWidth={3}><path d="M5 12.5l4.5 4.5L19 7.5" /></Svg>,
  star: (p: IP) => <Svg {...p} fill="currentColor" stroke="none"><path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z" /></Svg>,
  starLine: (p: IP) => <Svg {...p}><path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z" /></Svg>,
  search: (p: IP) => <Svg {...p}><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></Svg>,
  grid: (p: IP) => <Svg {...p} fill="currentColor" stroke="none"><rect x="3" y="3" width="8" height="8" rx="2" /><rect x="13" y="3" width="8" height="8" rx="2" /><rect x="3" y="13" width="8" height="8" rx="2" /><rect x="13" y="13" width="8" height="8" rx="2" /></Svg>,
  list: (p: IP) => <Svg {...p} fill="currentColor" stroke="none"><rect x="3" y="4" width="18" height="4" rx="1.5" /><rect x="3" y="10" width="18" height="4" rx="1.5" /><rect x="3" y="16" width="18" height="4" rx="1.5" /></Svg>,
  chevron: (p: IP) => <Svg {...p} strokeWidth={2.5}><path d="M6 9l6 6 6-6" /></Svg>,
  bell: (p: IP) => <Svg {...p}><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z" /><path d="M10 20.5a2 2 0 0 0 4 0" /></Svg>,
  eyeOff: (p: IP) => <Svg {...p}><path d="M3 3l18 18" /><path d="M10.6 5.1A10 10 0 0 1 12 5c5 0 9 4.5 10 7-.4 1-1.3 2.4-2.6 3.7M6.6 6.6C4.4 8 2.8 10.2 2 12c1 2.5 5 7 10 7 1.9 0 3.6-.6 5-1.5" /><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" /></Svg>,
  refresh: (p: IP) => <Svg {...p}><path d="M20 12a8 8 0 1 1-2.3-5.7" /><path d="M20 4v5h-5" /></Svg>,
  copy: (p: IP) => <Svg {...p}><rect x="8" y="8" width="12" height="12" rx="2.5" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" /></Svg>,
  trash: (p: IP) => <Svg {...p}><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></Svg>,
  edit: (p: IP) => <Svg {...p}><path d="M4 20h4L19 9l-4-4L4 16z" /></Svg>,
  send: (p: IP) => <Svg {...p}><path d="M21 3L3 11l7 3 3 7z" /><path d="M21 3l-11 11" /></Svg>,
  external: (p: IP) => <Svg {...p}><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></Svg>,
  clock: (p: IP) => <Svg {...p}><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></Svg>,
  paste: (p: IP) => <Svg {...p}><rect x="5" y="4" width="14" height="17" rx="2.5" /><path d="M9 4V3h6v1M9 10h6M9 14h6" /></Svg>,
};

// ---------- Постер с откатом на полноразмерный jpg ----------
export function Poster({ src, alt, className, style }: { src: string | null | undefined; alt: string; className?: string; style?: React.CSSProperties }) {
  const [s, setS] = useState(src || '');
  useEffect(() => {
    setS(src || '');
  }, [src]);
  if (!s) return <div className={'poster ' + (className || '')} style={style} role="img" aria-label={alt} />;
  return (
    <img
      src={s}
      alt={alt}
      loading="lazy"
      className={'poster ' + (className || '')}
      style={style}
      onError={() => {
        const full = s.replace('/posters/big/', '/posters/full/').replace(/\.webp$/, '.jpg');
        setS(full !== s ? full : '');
      }}
    />
  );
}

/** Подсветка страницы размытым постером текущего тайтла. */
export function Ambient({ src }: { src?: string | null }) {
  return (
    <>
      {src ? <img className="ambient" src={src} alt="" aria-hidden="true" /> : null}
      <div className="ambient-fade" />
    </>
  );
}

export function Switch({ on }: { on: boolean }) {
  return <span className={'switch' + (on ? ' on' : '')} aria-hidden="true" />;
}

const STATUS_CLASS: Record<Status, string> = { watching: 'red', planned: 'white', completed: 'green', paused: 'outline', dropped: 'outline' };
export function StatusChip({ status, episode, total, className }: { status: Status; episode?: number; total?: number | null; className?: string }) {
  const tail = status === 'watching' && episode ? ` · ${episode}${total ? '/' + total : ''}` : '';
  return <span className={`chip ${STATUS_CLASS[status]} ${className || ''}`}>{STATUS_LABEL[status] + tail}</span>;
}

export function Skeleton({ h = 20, w = '100%', r }: { h?: number | string; w?: number | string; r?: number }) {
  return <div className="skeleton" style={{ height: h, width: w, borderRadius: r }} />;
}

// ---------- Уведомления внизу экрана ----------
type ToastT = { text: string; action?: { label: string; run: () => void } };
const ToastCtx = createContext<(t: ToastT | string) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [t, setT] = useState<ToastT | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const show = useCallback((x: ToastT | string) => {
    setT(typeof x === 'string' ? { text: x } : x);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setT(null), 5000);
  }, []);
  return (
    <ToastCtx.Provider value={show}>
      {children}
      {t ? (
        <div className="toast" role="status">
          <span>{t.text}</span>
          {t.action ? (
            <button className="link" onClick={() => { t.action!.run(); setT(null); }}>
              {t.action.label}
            </button>
          ) : null}
        </div>
      ) : null}
    </ToastCtx.Provider>
  );
}

export function Modal({ children, onClose, label }: { children: ReactNode; onClose: () => void; label: string }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={label}>
        {children}
      </div>
    </div>
  );
}

/** Загрузка данных с перезапросом. */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [n, setN] = useState(0);
  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    fn()
      .then((d) => alive && setData(d))
      .catch((e) => alive && setError(e.message || 'Ошибка'))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, n]);
  return { data, setData, error, loading, reload: () => setN((x) => x + 1) };
}

export function ErrorBox({ text, retry }: { text: string; retry?: () => void }) {
  return (
    <div className="empty">
      <div className="err" style={{ marginBottom: retry ? 12 : 0 }}>{text}</div>
      {retry ? <button className="btn ghost sm" onClick={retry}>Попробовать ещё раз</button> : null}
    </div>
  );
}
