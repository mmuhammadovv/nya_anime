export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export const json = (data: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(data), {
    ...init,
    headers: { 'content-type': 'application/json; charset=utf-8', ...(init.headers || {}) },
  });

export const bad = (msg: string) => new HttpError(400, msg);
export const notFound = (msg = 'Не найдено') => new HttpError(404, msg);

export async function body<T = Record<string, unknown>>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw bad('Ожидался JSON');
  }
}

export type Handler<C> = (req: Request, ctx: C, params: Record<string, string>) => Promise<Response> | Response;

/** Простой роутер: шаблоны вида /api/anime/:id */
export class Router<C> {
  private routes: { method: string; parts: string[]; h: Handler<C> }[] = [];
  on(method: string, path: string, h: Handler<C>) {
    this.routes.push({ method, parts: path.split('/').filter(Boolean), h });
    return this;
  }
  get(p: string, h: Handler<C>) { return this.on('GET', p, h); }
  post(p: string, h: Handler<C>) { return this.on('POST', p, h); }
  put(p: string, h: Handler<C>) { return this.on('PUT', p, h); }
  del(p: string, h: Handler<C>) { return this.on('DELETE', p, h); }

  match(method: string, pathname: string) {
    const parts = pathname.split('/').filter(Boolean);
    for (const r of this.routes) {
      if (r.method !== method || r.parts.length !== parts.length) continue;
      const params: Record<string, string> = {};
      let ok = true;
      for (let i = 0; i < parts.length; i++) {
        const p = r.parts[i];
        if (p.startsWith(':')) params[p.slice(1)] = decodeURIComponent(parts[i]);
        else if (p !== parts[i]) { ok = false; break; }
      }
      if (ok) return { h: r.h, params };
    }
    return null;
  }
}

export const now = () => Math.floor(Date.now() / 1000);

export const intParam = (v: string | null | undefined, def: number, min = 0, max = 1e9) => {
  const n = Number.parseInt(v ?? '', 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
};
