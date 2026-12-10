export const plural = (n: number, a: string, b: string, c: string) =>
  n % 10 === 1 && n % 100 !== 11 ? a : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? b : c;

export const eps = (n: number) => `${n} ${plural(n, 'серия', 'серии', 'серий')}`;

/** Время по Ташкенту (UTC+5), не зависит от часового пояса браузера. */
const TZ = 5 * 3600;
export const tash = (unix: number) => new Date((unix + TZ) * 1000);
export const hhmm = (unix: number) => {
  const d = tash(unix);
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
};
export const dayIndex = (unix: number) => Math.floor((unix + TZ) / 86400);
export const WEEKDAY = ['Воскресенье', 'Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота'];
export const WD = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
export const MONTH_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];

export function countdown(sec: number) {
  if (sec <= 0) return 'уже вышла';
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (d > 0) return `${d} д ${h} ч`;
  if (h > 0) return `${h} ч ${String(m).padStart(2, '0')} мин`;
  return `${m} мин`;
}

export const ord = (n: number) => `${n}-я`;

export const fmtDate = (unix: number) => {
  const d = tash(unix);
  return `${d.getUTCDate()} ${MONTH_GEN[d.getUTCMonth()]}`;
};
