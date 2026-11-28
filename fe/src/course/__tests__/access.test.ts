import { courseAccess } from '../access';
import type { Subscription } from '@/src/api/profile';

const sub = (course: string, trial: boolean, end: string): Subscription =>
  ({ id: 'x', user_id: 'u', plan_id: 'p', course_id: course, status: 'active', start_date: '2026-11-01', end_date: end, auto_renew: false,
    plan: { id: 'p', name: trial ? 'Free for 3 days' : 'Plan A', course_id: course, duration_days: 3, price_paise: trial ? 0 : 100, currency: 'INR', benefits: [], is_active: true, is_trial: trial } });

describe('courseAccess', () => {
  const now = new Date('2026-11-28T10:00:00Z').getTime();
  it('Paid beats a trial; Free when nothing is active', () => {
    expect(courseAccess('neet', [sub('neet', true, '2026-11-30'), sub('neet', false, '2027-01-01')], now).kind).toBe('paid');
    expect(courseAccess('neet', [sub('neet', true, '2026-11-30')], now)).toMatchObject({ kind: 'trial', label: 'Free trial' });
    expect(courseAccess('c10', [sub('neet', false, '2027-01-01')], now)).toEqual({ kind: 'free', label: 'Free' });
    expect(courseAccess('neet', [sub('neet', false, '2026-11-01')], now).kind).toBe('free');
  });
});
