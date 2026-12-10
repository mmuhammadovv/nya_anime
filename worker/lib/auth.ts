import type { Env } from '../env';
import type { User } from '../../shared/types';
import { HttpError, now } from './http';

const ITER = 100_000;
const COOKIE = 'nya_s';
const SESSION_DAYS = 60;

const b64 = (buf: ArrayBuffer | Uint8Array) => {
  const u = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  for (const c of u) s += String.fromCharCode(c);
  return btoa(s);
};

export const randomToken = (bytes = 32) => {
  const u = crypto.getRandomValues(new Uint8Array(bytes));
  return [...u].map((b) => b.toString(16).padStart(2, '0')).join('');
};

export async function hashPassword(password: string, salt?: string) {
  const s = salt ?? b64(crypto.getRandomValues(new Uint8Array(16)));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(s), iterations: ITER },
    key,
    256,
  );
  return { hash: b64(bits), salt: s };
}

/** Сравнение без утечки по времени */
export function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

export interface UserRow {
  id: number;
  login: string;
  name: string;
  role: string;
  tg_chat_id: number | null;
  tg_username: string | null;
  notify_episodes: number;
  notify_reports: number;
  ai_day: string | null;
  ai_used: number;
}

export const toUser = (r: UserRow): User => ({
  id: r.id,
  login: r.login,
  name: r.name,
  role: r.role === 'admin' ? 'admin' : 'user',
  telegram: { linked: !!r.tg_chat_id, username: r.tg_username },
  notifyEpisodes: !!r.notify_episodes,
  notifyReports: !!r.notify_reports,
});

const USER_COLS = 'u.id, u.login, u.name, u.role, u.tg_chat_id, u.tg_username, u.notify_episodes, u.notify_reports, u.ai_day, u.ai_used';

export function readCookie(req: Request, name = COOKIE) {
  const c = req.headers.get('cookie') || '';
  for (const part of c.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return v.join('=');
  }
  return null;
}

export async function currentUser(req: Request, env: Env): Promise<UserRow | null> {
  const token = readCookie(req);
  if (!token) return null;
  const row = await env.DB.prepare(
    `SELECT ${USER_COLS} FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ? AND s.expires_at > ?`,
  )
    .bind(token, now())
    .first<UserRow>();
  return row ?? null;
}

export async function requireUser(req: Request, env: Env) {
  const u = await currentUser(req, env);
  if (!u) throw new HttpError(401, 'Нужно войти');
  return u;
}

export async function userById(env: Env, id: number) {
  return env.DB.prepare(`SELECT ${USER_COLS} FROM users u WHERE u.id = ?`).bind(id).first<UserRow>();
}

export async function createSession(env: Env, userId: number, secure: boolean) {
  const token = randomToken();
  const exp = now() + SESSION_DAYS * 86400;
  await env.DB.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').bind(token, userId, exp).run();
  return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${secure ? '; Secure' : ''}`;
}

export async function destroySession(req: Request, env: Env) {
  const token = readCookie(req);
  if (token) await env.DB.prepare('DELETE FROM sessions WHERE token = ?').bind(token).run();
  return `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}
