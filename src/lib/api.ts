// Обращения к серверу. Ошибки сервера приходят как { error: '...' } и превращаются в ApiError.
export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function req<T>(method: string, path: string, data?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    credentials: 'same-origin',
    headers: data !== undefined ? { 'content-type': 'application/json' } : undefined,
    body: data !== undefined ? JSON.stringify(data) : undefined,
  });
  let j: any = null;
  try {
    j = await res.json();
  } catch {
    /* пустой ответ */
  }
  if (!res.ok) throw new ApiError(res.status, j?.error || 'Сервер не отвечает. Проверь интернет и попробуй ещё раз.');
  return j as T;
}

export const api = {
  get: <T>(p: string) => req<T>('GET', p),
  post: <T>(p: string, d: unknown = {}) => req<T>('POST', p, d),
  put: <T>(p: string, d: unknown = {}) => req<T>('PUT', p, d),
  del: <T>(p: string) => req<T>('DELETE', p),
};

export const qs = (o: Record<string, string | number | boolean | undefined | null | (string | number)[]>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) {
    if (v === undefined || v === null || v === '' || v === false) continue;
    if (Array.isArray(v)) v.forEach((x) => p.append(k, String(x)));
    else p.set(k, v === true ? '1' : String(v));
  }
  const s = p.toString();
  return s ? '?' + s : '';
};
