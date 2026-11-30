/** Sort by on the Video and QBank tabs (CR6). Default keeps the Course Structure order. */
export type SortKey = 'default' | 'name' | 'most' | 'least';
export const SORT_OPTIONS: { key: SortKey; label: string }[] = [
  { key: 'default', label: 'Default' },
  { key: 'name', label: 'Name A–Z' },
  { key: 'most', label: 'Most completed' },
  { key: 'least', label: 'Least completed' },
];

/** Columns for a tile grid: two on a phone, more on a wide tablet screen. */
export const gridColumns = (width: number) => (width >= 1000 ? 4 : width >= 680 ? 3 : 2);

type Sortable = { name: string; done: number; total: number };
const share = (x: Sortable) => (x.total > 0 ? x.done / x.total : 0);

/** Sorted copy; ties keep the Course Structure order. */
export function sortCards<T extends Sortable>(items: T[], key: SortKey): T[] {
  const indexed = items.map((it, i) => ({ it, i }));
  const cmp: Record<SortKey, (a: { it: T; i: number }, b: { it: T; i: number }) => number> = {
    default: (a, b) => a.i - b.i,
    name: (a, b) => a.it.name.localeCompare(b.it.name, undefined, { sensitivity: 'base' }) || a.i - b.i,
    most: (a, b) => share(b.it) - share(a.it) || a.i - b.i,
    least: (a, b) => share(a.it) - share(b.it) || a.i - b.i,
  };
  return indexed.sort(cmp[key]).map((x) => x.it);
}
