import { apiFetch, arr, qs } from './client';
import { Test } from './tests';
import type { MediaMap, RichFormat } from '@/src/rich/ast';

export type Confidence = 'sure' | 'unsure' | 'guess';
export type Option = 'A' | 'B' | 'C' | 'D';

export type StudentAttempt = {
  id: string;
  user_id: string;
  test_id: string;
  test?: Test;
  status: 'in_progress' | 'submitted';
  started_at: string;
  submitted_at?: string;
  time_taken_seconds?: number;
  score?: number;
  total_marks?: number;
  correct_count?: number;
  wrong_count?: number;
  unattempted_count?: number;
  mode?: 'exam' | 'tutor';
  /** Server-side deadline for timed tests. The client never decides expiry. */
  expires_at?: string;
  attempt_no?: number;
  auto_submitted?: boolean;
  /** The attempt that counts for rank (first one, or the first in a live window). */
  official?: boolean;
};

export type AttemptAnswer = {
  id: string;
  attempt_id: string;
  question_id: string;
  selected_option?: Option;
  is_correct?: boolean;
  marks_awarded?: number;
  answered_at?: string;
  position?: number;
  marked_for_review?: boolean;
  time_spent_seconds?: number;
  confidence?: Confidence;
  revealed_at?: string;
};

export type StartAttemptResponse = {
  attempt: StudentAttempt;
  answers: AttemptAnswer[];
  /** Server clock at response time — used to correct device clock skew. */
  server_now: string;
  /** Attempt is open on another device: show read-only and offer takeover. */
  active_elsewhere: boolean;
};

/** POST /api/v1/tests/:id/attempts — starts or resumes. 409 `attempt_expired` if it ran out. */
// A custom module is solved once from its Start screen. A second solve sends the module's code, remembered here
// when the student typed it in Challenges.
const customCodes = new Map<string, string>();
export const rememberCustomCode = (testId: string, code: string) => customCodes.set(testId, code);

export function startAttempt(testId: string): Promise<StartAttemptResponse> {
  const code = customCodes.get(testId);
  customCodes.delete(testId);
  return apiFetch<StartAttemptResponse>(`/tests/${testId}/attempts`, { method: 'POST', ...(code ? { headers: { 'X-Custom-Code': code } } : {}) });
}

/**
 * Partial update: omitted fields are untouched, `selected_option: null` clears
 * the answer, toggling `marked_for_review` never wipes the answer.
 */
export type UpsertAnswerRequest = {
  selected_option?: Option | null;
  time_spent_seconds?: number;
  marked_for_review?: boolean;
  confidence?: Confidence | null;
  /** Client time of the change; server keeps the newest (last-write-wins). */
  answered_at?: string;
};

/** PUT /api/v1/attempts/:id/answers/:qid */
export function upsertAnswer(
  attemptId: string,
  questionId: string,
  data: UpsertAnswerRequest,
): Promise<{ message: string }> {
  return apiFetch<{ message: string }>(`/attempts/${attemptId}/answers/${questionId}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
}

export type BatchResult = { question_id: string; ok: boolean; code?: string; error?: string };

/** PUT /api/v1/attempts/:id/answers — up to 200 queued updates (offline recovery). */
export function batchUpsertAnswers(
  attemptId: string,
  answers: (UpsertAnswerRequest & { question_id: string })[],
): Promise<{ results: BatchResult[] }> {
  return apiFetch(`/attempts/${attemptId}/answers`, { method: 'PUT', body: JSON.stringify({ answers }) });
}

export type RevealResponse = {
  question_id: string;
  correct_option: Option;
  explanation: string | null;
  is_correct: boolean;
  marks: number;
  content_format: RichFormat | string;
  media: MediaMap;
  ref_book?: string;
  ref_edition?: string;
  ref_pages?: string;
  /** Percent of students who chose each option; absent until enough have answered. */
  option_shares?: Record<string, number>;
  percent_correct?: number;
};

/** POST /api/v1/attempts/:id/answers/:qid/reveal — tutor mode only; locks the answer. */
export function revealAnswer(attemptId: string, questionId: string): Promise<RevealResponse> {
  return apiFetch<RevealResponse>(`/attempts/${attemptId}/answers/${questionId}/reveal`, { method: 'POST' });
}

/** POST /api/v1/attempts/:id/takeover — move an attempt open elsewhere to this device. */
export function takeoverAttempt(attemptId: string): Promise<{ message: string }> {
  return apiFetch(`/attempts/${attemptId}/takeover`, { method: 'POST' });
}

/** POST /api/v1/attempts/:id/submit */
export function submitAttempt(attemptId: string, timeTakenSeconds?: number): Promise<StudentAttempt> {
  return apiFetch<StudentAttempt>(`/attempts/${attemptId}/submit`, {
    method: 'POST',
    body: JSON.stringify(timeTakenSeconds != null ? { time_taken_seconds: timeTakenSeconds } : {}),
  });
}

export type BreakdownRow = {
  id?: string;
  name: string;
  total: number;
  attempted: number;
  correct: number;
  wrong: number;
  /** correct ÷ attempted (0 when nothing attempted). */
  accuracy: number;
  marks: number;
};

export type AttemptBreakdown = {
  subjects: BreakdownRow[];
  chapters: BreakdownRow[];
  difficulty: BreakdownRow[];
};

export type AttemptResultResponse = {
  attempt: StudentAttempt;
  /** Any list may be empty (questions without metadata) — hide the section, don't fabricate. */
  breakdown?: AttemptBreakdown;
  /** Test Series only, once enough students have finished: where this score sits among them. */
  cohort?: {
    rank?: number;
    total: number;
    /** Only once enough students have a score; hidden for a small group. */
    top_percent?: number;
    percentile?: number;
    avg_score?: number | null;
    top_score?: number;
    /** A practice attempt is placed against the official cohort, so the rank is an estimate. */
    estimated?: boolean;
    /** The test shows rank to subscribers only. */
    locked?: boolean;
  };
  /** QBank modules only: progress in the subject, bookmarks saved from this module, and the share of peers beaten (once enough peers). */
  qbank?: { solved: number; total: number; bookmarks: number; peers?: number; better_than_pct?: number };
  /** A live test keeps the score back until results open. */
  pending?: boolean;
  results_at?: string;
};

/** GET /api/v1/attempts/:id/result */
export function getAttemptResult(attemptId: string): Promise<AttemptResultResponse> {
  return apiFetch<AttemptResultResponse>(`/attempts/${attemptId}/result`, { method: 'GET' }).then((r) => ({
    ...r,
    breakdown: r.breakdown && {
      subjects: arr(r.breakdown.subjects),
      chapters: arr(r.breakdown.chapters),
      difficulty: arr(r.breakdown.difficulty),
    },
  }));
}

export type ReviewFilter = 'all' | 'correct' | 'wrong' | 'unattempted' | 'marked' | 'bookmarked';

export type ReviewItem = {
  question_id: string;
  position: number;
  content_format: RichFormat | string;
  question_text: string;
  option_a: string;
  option_b: string;
  option_c: string;
  option_d: string;
  correct_option: Option;
  explanation: string | null;
  selected_option: Option | null;
  is_correct: boolean | null;
  marks_awarded: number | null;
  marked_for_review: boolean;
  time_spent_seconds?: number;
  confidence?: Confidence;
  question_meta: {
    subject_id?: string;
    subject?: string;
    chapter_id?: string;
    chapter?: string;
    difficulty?: 'easy' | 'medium' | 'hard';
    ncert_class?: number;
    ncert_page?: number;
    /** The tag chip under the question, and the References block under the explanation. */
    tags?: string[];
    ref_book?: string;
    ref_edition?: string;
    ref_pages?: string;
  };
  bookmarked: boolean;
  reported_by_me: boolean;
  my_rating?: number;
  cohort_correct_pct?: number;
  /** Percent of students who chose each option (A to D); absent until enough students answered. */
  option_shares?: Record<string, number>;
  my_note?: string;
};

export type AttemptReviewResponse = {
  attempt_id: string;
  review: ReviewItem[];
  next_cursor: string | null;
  media: MediaMap;
  /** First page only: every subject of the attempt (course order) and how many answers were tagged each confidence. */
  facets?: { subjects: { id: string; name: string }[]; confidence: Partial<Record<Confidence, number>> };
};

export type ReviewScope = { subject_id?: string; chapter_id?: string; difficulty?: string; confidence?: Confidence[] };

/** GET /api/v1/attempts/:id/review — pass `limit` to paginate (cursor = last position). */
export function getAttemptReview(
  attemptId: string,
  opts: { filter?: ReviewFilter; limit?: number; cursor?: string | null } & ReviewScope = {},
): Promise<AttemptReviewResponse> {
  return apiFetch<AttemptReviewResponse>(
    `/attempts/${attemptId}/review${qs({
      filter: opts.filter, limit: opts.limit, cursor: opts.cursor ?? undefined, subject_id: opts.subject_id,
      chapter_id: opts.chapter_id, difficulty: opts.difficulty, confidence: opts.confidence?.length ? opts.confidence.join(',') : undefined,
    })}`,
    { method: 'GET' },
  ).then((r) => ({ ...r, review: arr(r.review), media: r.media ?? {} }));
}

/** POST /attempts/:id/discard — throws away an attempt that is still in progress (not a live exam's official attempt). */
export const discardAttempt = (attemptId: string) => apiFetch<{ discarded: boolean }>(`/attempts/${attemptId}/discard`, { method: 'POST' });
