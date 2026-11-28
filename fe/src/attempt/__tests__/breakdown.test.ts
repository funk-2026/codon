import { sortBreakdown } from '../breakdown';
import type { BreakdownRow } from '@/src/api/attempts';

const row = (name: string, attempted: number, correct: number): BreakdownRow => ({
  name, total: 10, attempted, correct, wrong: attempted - correct, accuracy: attempted ? correct / attempted : 0,
} as BreakdownRow);

describe('sortBreakdown', () => {
  it('puts the highest percentage first and the lowest last', () => {
    const out = sortBreakdown([row('Physics', 10, 4), row('Biology', 10, 9), row('Chemistry', 10, 6)]);
    expect(out.map((r) => r.name)).toEqual(['Biology', 'Chemistry', 'Physics']);
  });
  it('sends rows with nothing attempted to the end, even below 0%', () => {
    const out = sortBreakdown([row('Skipped', 0, 0), row('Zero', 5, 0), row('Half', 4, 2)]);
    expect(out.map((r) => r.name)).toEqual(['Half', 'Zero', 'Skipped']);
  });
  it('keeps the original order on ties', () => {
    const out = sortBreakdown([row('A', 2, 1), row('B', 4, 2)]);
    expect(out.map((r) => r.name)).toEqual(['A', 'B']);
  });
});
