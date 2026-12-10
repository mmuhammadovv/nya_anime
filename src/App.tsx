import type React from 'react';
import { lazy, Suspense, useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Header } from './components/Header';
import { useAuth } from './lib/auth';
import Home from './pages/Home';

const Title = lazy(() => import('./pages/Title'));
const Catalog = lazy(() => import('./pages/Catalog'));
const Calendar = lazy(() => import('./pages/Calendar'));
const Tops = lazy(() => import('./pages/Tops'));
const Tracker = lazy(() => import('./pages/Tracker'));
const Top100 = lazy(() => import('./pages/Top100'));
const Guides = lazy(() => import('./pages/Guides'));
const Reports = lazy(() => import('./pages/Reports'));
const Login = lazy(() => import('./pages/Login'));
const Settings = lazy(() => import('./pages/Settings'));

/** Страница только для вошедших: гостя отправляем на вход и возвращаем обратно. */
function Private({ children }: { children: React.ReactElement }) {
  const { user, ready } = useAuth();
  const loc = useLocation();
  if (!ready) return null;
  if (!user) return <Navigate to={'/login?next=' + encodeURIComponent(loc.pathname + loc.search)} replace />;
  return children;
}

export default function App() {
  const loc = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [loc.pathname]);
  return (
    <>
      <Header />
      <Suspense fallback={<div className="wrap" style={{ minHeight: '60vh' }} />}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/anime/:id" element={<Title />} />
          <Route path="/catalog" element={<Catalog />} />
          <Route path="/calendar" element={<Calendar />} />
          <Route path="/top100" element={<Top100 />} />
          <Route path="/guides" element={<Guides />} />
          <Route path="/tops" element={<Private><Tops /></Private>} />
          <Route path="/tracker" element={<Private><Tracker /></Private>} />
          <Route path="/reports" element={<Private><Reports /></Private>} />
          <Route path="/settings" element={<Private><Settings /></Private>} />
          <Route path="/login" element={<Login mode="login" />} />
          <Route path="/register" element={<Login mode="register" />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
    </>
  );
}

function NotFound() {
  return (
    <main className="wrap">
      <div className="empty" style={{ marginTop: 40 }}>
        <div className="h2" style={{ color: 'var(--text)', marginBottom: 8 }}>Такой страницы нет</div>
        <a className="link" href="/">На главную</a>
      </div>
    </main>
  );
}
