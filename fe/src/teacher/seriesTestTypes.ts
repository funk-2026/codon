import type { ExamKind, SeriesTest } from '@/src/api/exams';

/** The three types the Test Series screen shows (CR7). */
export type SeriesType = 'grand' | 'mini' | 'subject';
export const SERIES_TYPES: { key: SeriesType; label: string; chip: string }[] = [
  { key: 'grand', label: 'Grand test', chip: 'Grand' },
  { key: 'mini', label: 'Mini test', chip: 'Mini' },
  { key: 'subject', label: 'Subject-wise test', chip: 'Subject-wise' },
];
export const SERIES_TYPE_LABEL: Record<SeriesType, string> = { grand: 'Grand test', mini: 'Mini test', subject: 'Subject-wise test' };

/** Grand covers full mocks and previous-year papers; Mini covers part-syllabus and one-chapter tests. */
export function seriesTypeOf(kind: ExamKind): SeriesType {
  if (kind === 'full' || kind === 'pyq') return 'grand';
  if (kind === 'subject') return 'subject';
  return 'mini';
}

type Fits = Pick<SeriesTest, 'kind' | 'exam_style' | 'has_subject' | 'has_chapter'>;

/** Why a test can't become this type, or null when it can. */
export function whyNot(t: Fits, to: SeriesType): string | null {
  if (to === 'grand' && t.exam_style === 'school') return 'School-style tests can’t be Grand tests';
  if (to === 'subject' && !t.has_subject) return 'Needs a subject; set it in the test editor';
  if (to === 'mini' && !t.has_subject && !t.has_chapter) return 'Needs a subject or chapter; set it in the test editor';
  return null;
}

/** The kind to save for a chosen type, keeping the test's own kind when it is already of that type. */
export function kindFor(t: Fits, to: SeriesType): ExamKind {
  if (seriesTypeOf(t.kind) === to) return t.kind;
  if (to === 'grand') return 'full';
  if (to === 'subject') return 'subject';
  return t.has_chapter ? 'chapter' : 'part';
}

export function filterSeriesTests<T extends Pick<SeriesTest, 'kind'>>(tests: T[], chip: SeriesType | 'all'): T[] {
  return chip === 'all' ? tests : tests.filter((t) => seriesTypeOf(t.kind) === chip);
}
