import { apiFetch, qs } from './client';

export type ExamStyle = 'neet' | 'school';
export type ExamKind = 'chapter' | 'subject' | 'part' | 'full' | 'pyq';
export type ExamDelivery = 'anytime' | 'live';
export type ExamPhase = 'anytime' | 'upcoming' | 'live' | 'ended';

export type ExamCard = {
  id: string;
  title: string;
  kind: ExamKind;
  exam_style: ExamStyle;
  delivery: ExamDelivery;
  phase: ExamPhase;
  opens_at?: string;
  /** When the test was created; files an anytime test under a month when it has no live date. */
  created_at?: string;
  last_start_at?: string;
  ends_at?: string;
  results_at?: string;
  results_released: boolean;
  late_entry_minutes: number;
  duration_minutes?: number;
  total_questions: number;
  requires_subscription: boolean;
  course_id: string;
  exam_year?: number;
  author_name?: string;
  /** What a Subject-wise or Mini test covers. */
  subject_name?: string;
  chapter_name?: string;
  series?: { id: string; title: string };
  registered: boolean;
  my_attempt?: { id: string; status: string; official: boolean; submitted_at?: string; score?: number; total_marks?: number };
};

/** GET /exams — published tests, each with where it stands for this student. */
export const listExams = (courseId?: string) =>
  apiFetch<{ tests: ExamCard[]; server_now: string }>(`/exams${qs({ course_id: courseId })}`);

export const registerForExam = (id: string) => apiFetch<{ registered: boolean }>(`/tests/${id}/register`, { method: 'POST' });
export const unregisterFromExam = (id: string) => apiFetch<{ registered: boolean }>(`/tests/${id}/register`, { method: 'DELETE' });

export type BoardEntry = { rank: number; name: string; score: number; is_me: boolean };
export type Leaderboard = {
  total: number;
  /** false for school-style tests: only your own position is shown. */
  public: boolean;
  entries: BoardEntry[];
  me?: { rank: number; score: number; total: number; estimated: boolean };
  locked?: boolean;
};
/** The top ten (or the whole board with `all`) plus where I stand. */
export const getLeaderboard = (testId: string, all = false) => apiFetch<Leaderboard>(`/tests/${testId}/leaderboard${all ? '?limit=all' : ''}`);

export type SectionStat = {
  name: string;
  total: number;
  correct: number;
  wrong: number;
  skipped: number;
  marks: number;
  negative: number;
  seconds: number;
  cohort_avg?: number;
  cohort_top?: number;
  top100_avg?: number;
  max_marks?: number;
};
export type AttemptAnalysis = {
  sections: SectionStat[];
  hurried: { position: number; seconds: number }[];
  leave_count: number;
  leave_seconds: number;
  cohort?: { total: number; avg_score: number; top_score: number };
};
export const getAnalysis = (attemptId: string) => apiFetch<AttemptAnalysis>(`/attempts/${attemptId}/analysis`);

/** Counts one time the student left the app during an exam. */
export const reportLeftApp = (attemptId: string, seconds: number) =>
  apiFetch<{ status: string }>(`/attempts/${attemptId}/leave`, { method: 'POST', body: JSON.stringify({ seconds }) });

// ── Teacher ────────────────────────────────────────────────────────────────
export type SeriesRow = { id: string; course_id: string; title: string; description?: string };
export const listSeries = (courseId?: string) => apiFetch<{ series: SeriesRow[] }>(`/teacher/series${qs({ course_id: courseId })}`);
export const createSeries = (b: { course_id: string; title: string }) =>
  apiFetch<SeriesRow>('/teacher/series', { method: 'POST', body: JSON.stringify(b) });

// ── Admin ──────────────────────────────────────────────────────────────────
export type AdminExam = {
  id: string;
  title: string;
  kind: ExamKind;
  exam_style: ExamStyle;
  phase: ExamPhase;
  opens_at?: string;
  ends_at?: string;
  results_at?: string;
  extra_minutes: number;
  registered: number;
  started: number;
  in_progress: number;
  submitted: number;
  results_released: boolean;
};
export const adminListExams = () => apiFetch<{ exams: AdminExam[]; server_now: string }>('/admin/exams');
export const adminExtendExam = (id: string, minutes: number) =>
  apiFetch<{ extended_by: number }>(`/admin/exams/${id}/extend`, { method: 'POST', body: JSON.stringify({ minutes }) });
export const adminSetResultsAt = (id: string, resultsAt: string) =>
  apiFetch<{ results_at: string }>(`/admin/exams/${id}/results-at`, { method: 'POST', body: JSON.stringify({ results_at: resultsAt }) });
export type RescoreResult = { attempts: number; changed: number; max_drop: number; max_rise: number; applied: boolean };
export const adminRescoreExam = (id: string, dryRun: boolean) =>
  apiFetch<RescoreResult>(`/admin/exams/${id}/rescore`, { method: 'POST', body: JSON.stringify({ dry_run: dryRun }) });

// ── Grand Test performance analysis ─────────────────────────────────────────
export type GrandPart = { name: string; subject?: string; total: number; attempted: number; correct: number; marks: number; percent: number; percentile?: number };
export type GrandAttempt = {
  attempt_id: string;
  test_id: string;
  title: string;
  at: string;
  score: number;
  total_marks: number;
  percent: number;
  rank?: number;
  cohort: number;
  percentile?: number;
  subjects: GrandPart[];
  chapters: GrandPart[];
};
/** GET /exams/grand-analysis — every Grand Test I have taken with results out, oldest first. */
export const getGrandAnalysis = () => apiFetch<{ attempts: GrandAttempt[]; min_attempts: number }>('/exams/grand-analysis');

export const renameSeries = (id: string, title: string) => apiFetch<{ title: string }>(`/teacher/series/${id}`, { method: 'PATCH', body: JSON.stringify({ title }) });
export const deleteSeries = (id: string) => apiFetch<{ deleted: boolean }>(`/teacher/series/${id}`, { method: 'DELETE' });

// ── Admin: the tests of a course's Test Series (CR7) ────────────────────────
export type SeriesTest = {
  id: string;
  title: string;
  kind: ExamKind;
  exam_style: ExamStyle;
  status: 'draft' | 'pending_review' | 'approved' | 'rejected' | 'published';
  delivery: ExamDelivery;
  opens_at?: string;
  series_id?: string;
  series_title?: string;
  /** Whether the test names a subject / a chapter; Subject-wise and Mini tests need one. */
  has_subject: boolean;
  has_chapter: boolean;
  /** Student attempts, all of which go if the test is deleted. */
  attempts: number;
  created_at: string;
};
export const adminListSeriesTests = (courseId: string) =>
  apiFetch<{ tests: SeriesTest[] | null }>(`/admin/series-tests${qs({ course_id: courseId })}`).then((r) => r.tests ?? []);
/** series_id "" takes the test out of its series. */
export const adminUpdateSeriesTest = (id: string, b: { title?: string; kind?: ExamKind; series_id?: string }) =>
  apiFetch<SeriesTest>(`/admin/series-tests/${id}`, { method: 'PATCH', body: JSON.stringify(b) });
export const adminDeleteSeriesTest = (id: string) => apiFetch<{ deleted: boolean }>(`/admin/series-tests/${id}`, { method: 'DELETE' });
