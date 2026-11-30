import { apiFetch } from './client';
import { Course } from './profile';
export type { Course };

export type ListCoursesResponse = {
  courses: Course[];
};

/** GET /api/v1/courses */
export function listCourses(): Promise<ListCoursesResponse> {
  return apiFetch<ListCoursesResponse>('/courses', { method: 'GET' });
}

export type Chapter = {
  id: string;
  subject_id: string;
  name: string;
  description: string;
  order_index: number;
  content_count?: number;
  test_count?: number;
  /** The number in brackets in Schema (expected exam questions). */
  expected?: number | null;
  topics?: Topic[];
  /** Content types switched off for this chapter in Course Structure (hidden from students). */
  hidden_types?: ContentSwitch[];
  /** The chapter's round icon (CR6); resolve it through the curriculum's media map. */
  icon_media_id?: string | null;
};

/** The four content types an admin can switch off per subject or chapter. */
export type ContentSwitch = 'qbank' | 'videos' | 'pulse' | 'flashcards';

/** Is this type switched on for students in this subject (and chapter, when given)? */
export const switchedOn = (type: ContentSwitch, subject?: { hidden_types?: ContentSwitch[] }, chapter?: { hidden_types?: ContentSwitch[] }) =>
  !(subject?.hidden_types ?? []).includes(type) && !(chapter?.hidden_types ?? []).includes(type);

export type Topic = { id: string; name: string; order_index: number; expected?: number | null };

export type Subject = {
  id: string;
  course_id: string;
  name: string;
  description: string;
  order_index: number;
  expected?: number | null;
  chapters: Chapter[];
  /** Content types switched off for the whole subject. */
  hidden_types?: ContentSwitch[];
  /** The subject's round icon (CR6). */
  icon_media_id?: string | null;
};

export type CurriculumResponse = {
  course: Course & { subjects: Subject[] };
  /** Subject and chapter icons by media id (CR6). */
  media?: import('@/src/rich/ast').MediaMap;
};

/** GET /api/v1/courses/:id/curriculum */
export function getCurriculum(courseId: string): Promise<CurriculumResponse> {
  return apiFetch<CurriculumResponse>(`/courses/${courseId}/curriculum`, { method: 'GET' });
}

// Chapter creation/editing is admin-only — see createChapter/updateChapter in
// @/src/api/admin.
