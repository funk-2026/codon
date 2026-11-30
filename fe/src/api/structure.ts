import type { ContentSwitch } from './courses';
import { apiFetch, qs } from './client';

/** Course Structure (CR-004 sections 14, 15, 20, 21). */
export type NodeKind = 'subject' | 'chapter' | 'topic';

export type Usage = {
  chapters: number; topics: number; videos: number; tests: number; questions: number;
  flashcard_decks: number; pulse_items: number; schema_rows: number; attempted_tests: number;
};

export const usageTotal = (u: Usage) => u.chapters + u.topics + u.videos + u.tests + u.questions + u.flashcard_decks + u.pulse_items + u.schema_rows;

/** "3 videos, 2 tests and 14 Schema rows" — only what is there. */
export function usageText(u: Usage): string {
  const parts: [number, string, string][] = [
    [u.chapters, 'chapter', 'chapters'], [u.topics, 'topic', 'topics'], [u.videos, 'video', 'videos'], [u.tests, 'test', 'tests'],
    [u.questions, 'question', 'questions'], [u.flashcard_decks, 'flashcard deck', 'flashcard decks'], [u.pulse_items, 'Pulse item', 'Pulse items'],
    [u.schema_rows, 'Schema row', 'Schema rows'],
  ];
  const list = parts.filter(([n]) => n > 0).map(([n, one, many]) => `${n} ${n === 1 ? one : many}`);
  if (list.length === 0) return 'nothing';
  return list.length === 1 ? list[0] : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
}

export const getUsage = (kind: NodeKind, id: string) => apiFetch<Usage>(`/admin/structure/${kind}/${id}/usage`);

/** Deletes a node; with force it removes everything under it. */
export function deleteNode(kind: NodeKind, id: string, force: boolean) {
  const path = kind === 'subject' ? `/admin/subjects/${id}` : kind === 'chapter' ? `/admin/chapters/${id}` : `/admin/topics/${id}`;
  return apiFetch<{ message: string }>(`${path}${force ? '?force=true' : ''}`, { method: 'DELETE' });
}

export const moveNode = (kind: NodeKind, id: string, direction: 'up' | 'down') =>
  apiFetch<{ moved: boolean }>('/admin/structure/move', { method: 'POST', body: JSON.stringify({ kind, id, direction }) });

export const setExpected = (kind: NodeKind, id: string, expected: number | null) =>
  apiFetch<{ expected: number | null }>(`/teacher/structure/${kind}/${id}/expected`, { method: 'PUT', body: JSON.stringify({ expected }) });

export const renameTopic = (id: string, name: string) => apiFetch<{ id: string }>(`/admin/topics/${id}`, { method: 'PATCH', body: JSON.stringify({ name }) });
export const createTopic = (chapterId: string, name: string) =>
  apiFetch<{ id: string; name: string }>(`/teacher/chapters/${chapterId}/topics`, { method: 'POST', body: JSON.stringify({ name }) });

export type StructureRow = { course: string; subject: string; chapter: string; topic: string };
export const importStructure = (rows: StructureRow[]) =>
  apiFetch<{ rows: number; created: { subjects: number; chapters: number; topics: number } }>('/admin/structure/import', { method: 'POST', body: JSON.stringify({ rows }) });

export type ChapterItem = { id: string; title: string; status?: string; detail?: string };
export type ChapterContents = {
  chapter: { id: string; name: string; subject_id: string; hidden_types?: ContentSwitch[] };
  /** Types switched off for the whole subject (they override the chapter's own switches). */
  subject_hidden?: ContentSwitch[];
  subject_name?: string;
  videos: ChapterItem[]; qbank: ChapterItem[]; test_series: ChapterItem[]; pulse: ChapterItem[];
  flashcards: ChapterItem[]; schema: ChapterItem[]; topics: ChapterItem[];
};
export const getChapterContents = (id: string) => apiFetch<ChapterContents>(`/admin/chapters/${id}/contents`);

/** Show or hide one content type to students for a subject (all its chapters) or one chapter (CR additions A1). */
export const setContentSwitch = (kind: 'subject' | 'chapter', id: string, type: ContentSwitch, on: boolean) =>
  apiFetch<{ hidden_types: ContentSwitch[] }>(`/admin/structure/${kind}/${id}/switches`, { method: 'PUT', body: JSON.stringify({ type, on }) });

export const SWITCH_LABEL: Record<ContentSwitch, string> = { qbank: 'QBank', videos: 'Videos', pulse: 'Pulse', flashcards: 'Flash Cards' };
export const SWITCH_ORDER: ContentSwitch[] = ['qbank', 'videos', 'pulse', 'flashcards'];

// ── Board papers ────────────────────────────────────────────────────────────
export type BoardSubject = { id: string; board_id: string; name: string; order_index: number; papers: number };
export type Board = { id: string; course_id: string; name: string; order_index: number; subjects: BoardSubject[] };
export type BoardPaper = { id: string; title: string; file_name?: string; size_bytes: number; is_active: boolean; order_index: number };

export const listBoards = (courseId?: string) => apiFetch<{ boards: Board[] }>(`/board-papers${qs({ course_id: courseId })}`).then((r) => r.boards ?? []);
export const listBoardPapers = (subjectId: string) =>
  apiFetch<{ board: { name: string }; subject: { name: string }; papers: BoardPaper[] }>(`/board-papers/subjects/${subjectId}`);
export const adminListBoards = (courseId: string) => apiFetch<{ boards: Board[] }>(`/admin/board-papers/boards${qs({ course_id: courseId })}`).then((r) => r.boards ?? []);
export const createBoard = (courseId: string, name: string) => apiFetch<{ id: string }>('/admin/board-papers/boards', { method: 'POST', body: JSON.stringify({ course_id: courseId, name }) });
export const renameBoard = (id: string, name: string) => apiFetch(`/admin/board-papers/boards/${id}`, { method: 'PATCH', body: JSON.stringify({ name }) });
export const deleteBoard = (id: string) => apiFetch(`/admin/board-papers/boards/${id}`, { method: 'DELETE' });
export const createBoardSubject = (boardId: string, name: string) =>
  apiFetch<{ id: string }>(`/admin/board-papers/boards/${boardId}/subjects`, { method: 'POST', body: JSON.stringify({ name }) });
export const renameBoardSubject = (id: string, name: string) => apiFetch(`/admin/board-papers/subjects/${id}`, { method: 'PATCH', body: JSON.stringify({ name }) });
export const deleteBoardSubject = (id: string) => apiFetch(`/admin/board-papers/subjects/${id}`, { method: 'DELETE' });
export const addBoardPapers = (subjectId: string, papers: { file_key: string; file_name: string; size_bytes?: number; title?: string }[]) =>
  apiFetch<{ papers: BoardPaper[] }>(`/admin/board-papers/subjects/${subjectId}/papers`, { method: 'POST', body: JSON.stringify({ papers }) });
export const moveBoardItem = (kind: 'board' | 'subject' | 'paper', id: string, direction: 'up' | 'down') =>
  apiFetch('/admin/board-papers/move', { method: 'POST', body: JSON.stringify({ kind, id, direction }) });

// ── Teacher course access ───────────────────────────────────────────────────
export const setTeacherCourse = (userId: string, courseId: string | null) =>
  apiFetch(`/admin/users/${userId}/teacher-course`, { method: 'PATCH', body: JSON.stringify({ course_id: courseId }) });

/** Set (media id) or remove ('') a subject's or chapter's round icon (CR6). Teachers can do this in their course. */
export const setStructureIcon = (kind: 'subject' | 'chapter', id: string, mediaId: string) =>
  apiFetch<{ icon_media_id: string | null; media: Record<string, import('@/src/rich/ast').MediaView> }>(`/teacher/structure/${kind}/${id}/icon`, { method: 'PUT', body: JSON.stringify({ media_id: mediaId }) });
