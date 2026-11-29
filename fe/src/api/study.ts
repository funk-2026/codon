import type { ImportScope } from './teacher';
import type { MediaMap } from '@/src/rich/ast';
import { apiFetch, qs } from './client';

export type PulseItem = {
  id: string;
  title: string;
  body: string;
  media_id?: string | null;
  topic_id?: string | null;
  topic_name?: string;
  subject_order?: number;
  subject_id: string;
  subject_name: string;
  chapter_id: string;
  chapter_name: string;
  chapter_order: number;
  order_index: number;
  read: boolean;
};
export const listPulse = (courseId?: string) => apiFetch<{ items: PulseItem[]; media?: MediaMap }>(`/pulse${qs({ course_id: courseId })}`).then((r) => r.items ?? []);
/** Pulse items with their resolved images. */
export const listPulseWithMedia = (courseId?: string) =>
  apiFetch<{ items: PulseItem[]; media?: MediaMap }>(`/pulse${qs({ course_id: courseId })}`).then((r) => ({ items: r.items ?? [], media: r.media ?? {} }));
export const markPulseRead = (id: string) => apiFetch<{ read: boolean }>(`/pulse/${id}/read`, { method: 'POST' });

export type DoneRow = { id: string; name: string; subject: string; chapter: string; at: string };
export const listPulseReads = () =>
  apiFetch<{ items: { id: string; title: string; subject: string; chapter: string; read_at: string }[] }>('/me/pulse/reads').then((r) =>
    (r.items ?? []).map((x): DoneRow => ({ id: x.id, name: x.title, subject: x.subject, chapter: x.chapter, at: x.read_at })),
  );
export const listFlashcardActivity = () => apiFetch<{ items: DoneRow[] }>('/me/flashcards/activity').then((r) => r.items ?? []);

export type SchemaStatus = 'yet_to_read' | 'yet_to_revise' | 'confident';
/** `expected` is the number in brackets: exam questions expected (null when not set). */
export type SchemaTopic = { id: string; name: string; expected?: number | null; total: number; by_year: Record<string, number>; status: SchemaStatus };
export type SchemaChapter = { id: string; name: string; expected?: number | null; topics: SchemaTopic[] };
export type SchemaSubject = { id: string; name: string; expected?: number | null; chapters: SchemaChapter[] };
export type SchemaOverview = { subjects: SchemaSubject[]; years: string[] };
/** Never trusts the server for arrays: a missing list is empty, so screens can't crash on it (CR-004 section 2). */
export const normalizeSchema = (r: Partial<SchemaOverview> | null | undefined): SchemaOverview => ({
  subjects: (r?.subjects ?? []).map((s) => ({ ...s, chapters: (s.chapters ?? []).map((c) => ({ ...c, topics: (c.topics ?? []).map((t) => ({ ...t, by_year: t.by_year ?? {} })) })) })),
  years: r?.years ?? [],
});
export const getSchema = (courseId?: string) => apiFetch<SchemaOverview>(`/schema${qs({ course_id: courseId })}`).then(normalizeSchema);
export type SchemaTopicDetail = { id: string; name: string; subject: string; chapter: string; total: number; rows: { year: string; subtopic: string; questions: number }[] };
export const getSchemaTopic = (id: string) => apiFetch<SchemaTopicDetail>(`/schema/topics/${id}`);
export const setSchemaStatus = (id: string, status: SchemaStatus) => apiFetch<{ status: string }>(`/schema/topics/${id}/status`, { method: 'PUT', body: JSON.stringify({ status }) });
export const listSchemaCompletions = () => apiFetch<{ items: DoneRow[] }>('/me/schema/completions').then((r) => r.items ?? []);

// ── Teacher / admin ────────────────────────────────────────────────────────
export const createPulse = (b: { course_id: string; subject_id: string; chapter_id: string; topic_id?: string; title: string; body: string; media_id?: string }) =>
  apiFetch<{ id: string }>('/teacher/pulse', { method: 'POST', body: JSON.stringify(b) });
export const listTeacherPulse = (courseId?: string) => apiFetch<{ items: PulseItem[] }>(`/teacher/pulse${qs({ course_id: courseId })}`).then((r) => r.items ?? []);
export const deletePulse = (id: string) => apiFetch<{ deleted: boolean }>(`/teacher/pulse/${id}`, { method: 'DELETE' });

export type SchemaImportRow = { subject: string; chapter: string; topic: string; year: string; subtopic: string; questions: number };
export const importSchema = (courseId: string, rows: SchemaImportRow[]) =>
  apiFetch<{ rows: number; topics: number; new_topics: number }>('/admin/schema/import', { method: 'POST', body: JSON.stringify({ course_id: courseId, rows }) });

export const updatePulse = (id: string, b: { title?: string; body?: string; topic_id?: string; media_id?: string }) => apiFetch<{ id: string }>(`/teacher/pulse/${id}`, { method: 'PATCH', body: JSON.stringify(b) });
export const movePulse = (id: string, direction: 'up' | 'down') => apiFetch<{ moved: boolean }>(`/teacher/pulse/${id}/move`, { method: 'POST', body: JSON.stringify({ direction }) });

export type ManagedTopic = { id: string; name: string; subject_id: string; subject: string; chapter_id: string; chapter: string; expected?: number | null; total: number; rows: number };
export const listManagedTopics = (courseId?: string) => apiFetch<{ topics: ManagedTopic[] }>(`/teacher/schema/topics${qs({ course_id: courseId })}`).then((r) => r.topics ?? []);
export const createManagedTopic = (b: { course_id: string; subject_id: string; chapter_id: string; name: string }) => apiFetch<{ id: string }>('/teacher/schema/topics', { method: 'POST', body: JSON.stringify(b) });
export const renameManagedTopic = (id: string, name: string) => apiFetch<{ id: string }>(`/teacher/schema/topics/${id}`, { method: 'PATCH', body: JSON.stringify({ name }) });
export const deleteManagedTopic = (id: string) => apiFetch<{ deleted: boolean }>(`/teacher/schema/topics/${id}`, { method: 'DELETE' });
export const saveTopicYears = (id: string, rows: { year: string; subtopic: string; questions: number }[]) =>
  apiFetch<{ rows: number }>(`/teacher/schema/topics/${id}/years`, { method: 'PUT', body: JSON.stringify({ rows }) });

// ── CR-004 imports ─────────────────────────────────────────────────────────
export type PulseImportRow = { subject: string; chapter: string; topic: string; subtopic: string; explanation: string; media_id?: string; image?: string };
/** CR6 additions shared by the Pulse and Flashcard uploads: the scope and the images ZIP. */
export type BulkOptions = { scope?: ImportScope; bundle_key?: string };
export const importPulse = (courseId: string, rows: PulseImportRow[], opts: BulkOptions = {}) =>
  apiFetch<{ rows: number; created: number; updated: number; skipped?: string[] }>('/teacher/pulse/import', { method: 'POST', body: JSON.stringify({ course_id: courseId, rows, ...opts }) });
export type CardImportRow = { subject: string; chapter: string; topic: string; front: string; back: string; media_id?: string; front_image?: string; back_image?: string };
export const importFlashcards = (courseId: string, rows: CardImportRow[], opts: BulkOptions = {}) =>
  apiFetch<{ cards: number; decks: number; published: boolean; skipped?: string[] }>('/teacher/flashcards/import', { method: 'POST', body: JSON.stringify({ course_id: courseId, rows, ...opts }) });
