import type { Subscription } from '@/src/api/profile';

/** What a student has in a course: Paid (a bought plan), Free trial (the 3-day plan) or Free (view only). */
export type CourseAccess = { kind: 'paid' | 'trial' | 'free'; label: string; endsOn?: string };

const day = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

export function courseAccess(courseId: string, subs: Subscription[] | undefined, now = Date.now()): CourseAccess {
  const live = (subs ?? []).filter((s) => s.course_id === courseId && s.status === 'active' && new Date(s.end_date).getTime() >= now);
  const paid = live.find((s) => !s.plan?.is_trial);
  if (paid) return { kind: 'paid', label: 'Paid', endsOn: day(paid.end_date) };
  const trial = live.find((s) => s.plan?.is_trial);
  if (trial) return { kind: 'trial', label: 'Free trial', endsOn: day(trial.end_date) };
  return { kind: 'free', label: 'Free' };
}
