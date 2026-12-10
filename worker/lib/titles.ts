/** «Монолог фармацевта 3 | Часть 2» → «монолог фармацевта» */
export function baseTitle(t: string) {
  return t
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/\|.*$/, '')
    .replace(/[:—–-]\s.*$/, '')
    .replace(/\((?:19|20)\d\d\)/g, '')
    .replace(/\b(?:сезон|часть|фильм|tv|ova|ona)\b/g, '')
    .replace(/\s+\d+\s*$/, '')
    .replace(/[^a-zа-я0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
