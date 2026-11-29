import type { MediaView } from '@/src/rich/ast';
import { apiFetch, qs } from './client';

export type QBankModule = {
  test_id: string;
  title: string;
  chapter_id: string;
  chapter_name: string;
  chapter_order: number;
  mcq_count: number;
  requires_subscription: boolean;
  locked: boolean;
  /** unattempted, paused (started, not finished) or completed. */
  state: 'unattempted' | 'paused' | 'completed';
  score_pct?: number;
  solved_at?: string;
  attempt_id?: string;
  /** Questions of this module I have answered (CR6 tile count). */
  answered?: number;
};
export type QBankSubject = {
  subject_id: string; name: string; completed: number; total: number; modules: QBankModule[];
  /** "120 / 1,240 questions" on the QBank tile (CR6). */
  questions_attempted?: number; questions_total?: number;
  icon_media_id?: string | null;
  /** The subject's round icon, resolved. */
  icon?: MediaView | null;
};

/** GET /qbank/overview: every QBank module by subject, with my result saved on it (and the subject's icon). */
export const getQBankOverview = (courseId?: string) =>
  apiFetch<{ subjects: QBankSubject[]; media?: Record<string, MediaView> }>(`/qbank/overview${qs({ course_id: courseId })}`)
    .then((r) => (r.subjects ?? []).map((s) => ({ ...s, icon: s.icon_media_id ? r.media?.[s.icon_media_id] ?? null : null })));
