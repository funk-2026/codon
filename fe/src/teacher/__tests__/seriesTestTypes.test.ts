import { filterSeriesTests, kindFor, seriesTypeOf, whyNot } from '../seriesTestTypes';

const t = (kind: 'full' | 'pyq' | 'subject' | 'part' | 'chapter', extra: Partial<{ exam_style: 'neet' | 'school'; has_subject: boolean; has_chapter: boolean }> = {}) => ({
  kind,
  exam_style: 'neet' as const,
  has_subject: true,
  has_chapter: true,
  ...extra,
});

describe('series test types', () => {
  it('groups kinds into Grand, Mini and Subject-wise', () => {
    expect(seriesTypeOf('full')).toBe('grand');
    expect(seriesTypeOf('pyq')).toBe('grand');
    expect(seriesTypeOf('part')).toBe('mini');
    expect(seriesTypeOf('chapter')).toBe('mini');
    expect(seriesTypeOf('subject')).toBe('subject');
  });

  it('filters by chip; All shows everything', () => {
    const list = [t('full'), t('chapter'), t('subject'), t('pyq')];
    expect(filterSeriesTests(list, 'all')).toHaveLength(4);
    expect(filterSeriesTests(list, 'grand').map((x) => x.kind)).toEqual(['full', 'pyq']);
    expect(filterSeriesTests(list, 'mini').map((x) => x.kind)).toEqual(['chapter']);
    expect(filterSeriesTests([t('full')], 'subject')).toEqual([]);
  });

  it('keeps the exact kind when the type does not change', () => {
    expect(kindFor(t('pyq'), 'grand')).toBe('pyq');
    expect(kindFor(t('part'), 'mini')).toBe('part');
  });

  it('picks a kind the test can hold', () => {
    expect(kindFor(t('full'), 'mini')).toBe('chapter');
    expect(kindFor(t('full', { has_chapter: false }), 'mini')).toBe('part');
    expect(kindFor(t('chapter'), 'grand')).toBe('full');
    expect(kindFor(t('full'), 'subject')).toBe('subject');
  });

  it('explains a type the test cannot take', () => {
    expect(whyNot(t('chapter', { exam_style: 'school' }), 'grand')).toMatch(/School/);
    expect(whyNot(t('full', { has_subject: false }), 'subject')).toMatch(/subject/);
    expect(whyNot(t('full', { has_subject: false, has_chapter: false }), 'mini')).toMatch(/subject or chapter/);
    expect(whyNot(t('full'), 'mini')).toBeNull();
  });
});
