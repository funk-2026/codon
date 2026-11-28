import type { BreakdownRow } from '@/src/api/attempts';

/**
 * Result page breakdowns, highest percentage first and lowest last (CR additions G4). Rows with nothing attempted
 * have no percentage, so they go to the end; ties keep the server's order (Course Structure order).
 */
export function sortBreakdown(rows: BreakdownRow[]): BreakdownRow[] {
  return rows
    .map((r, i) => ({ r, i }))
    .sort((a, b) => {
      const ea = a.r.attempted === 0;
      const eb = b.r.attempted === 0;
      if (ea !== eb) return ea ? 1 : -1;
      if (!ea && b.r.accuracy !== a.r.accuracy) return b.r.accuracy - a.r.accuracy;
      return a.i - b.i;
    })
    .map((x) => x.r);
}
