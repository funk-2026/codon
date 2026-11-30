import type { PulseItem } from '@/src/api/study';

/** "All" plus one chip per subject that has items, in the order the items come (course order). */
export function pulseSubjectChips(items: Pick<PulseItem, 'subject_id' | 'subject_name'>[]): { key: string; label: string }[] {
  const seen = new Map<string, string>();
  for (const p of items) if (!seen.has(p.subject_id)) seen.set(p.subject_id, p.subject_name);
  return [{ key: 'all', label: 'All' }, ...[...seen].map(([key, label]) => ({ key, label }))];
}

/** Items of one subject (or all), whose title contains the search text (any case). */
export function filterPulse<T extends Pick<PulseItem, 'subject_id' | 'title'>>(items: T[], f: { subjectId: string; query: string }): T[] {
  const q = f.query.trim().toLowerCase();
  return items.filter((p) => (f.subjectId === 'all' || p.subject_id === f.subjectId) && (!q || p.title.toLowerCase().includes(q)));
}
