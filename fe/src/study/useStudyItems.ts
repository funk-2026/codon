import { useEffect, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/src/auth/AuthContext';
import { listPulseWithMedia } from '@/src/api/study';
import type { MediaMap } from '@/src/rich/ast';
import { useDecks } from '@/src/queries/discover';
import type { ChapterItem } from './logic';

export type StudyKind = 'pulse' | 'flashcards';
export type StudyItem = ChapterItem & { id: string; title: string; meta: string; done: boolean; locked: boolean; /** Cards due or new; 0 means caught up, so the deck opens plain revision. */ queued: number; body?: string; mediaId?: string | null };

const MAX_PAGES = 20;

/** The items of Pulse or Flashcards in one shape, so one list screen serves both. Decks without a chapter sit under "General". */
export function useStudyItems(kind: StudyKind) {
  const { user } = useAuth();
  const course = user?.selected_course_id ?? undefined;
  const pulse = useQuery({ queryKey: ['pulse', course], queryFn: () => listPulseWithMedia(course), enabled: kind === 'pulse' });
  const decks = useDecks(kind === 'flashcards' ? course : null, '');
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = decks;
  const pages = decks.data?.pages.length ?? 0;
  useEffect(() => {
    if (kind === 'flashcards' && hasNextPage && !isFetchingNextPage && pages < MAX_PAGES) void fetchNextPage();
  }, [kind, hasNextPage, isFetchingNextPage, fetchNextPage, pages]);

  const items = useMemo<StudyItem[]>(() => {
    if (kind === 'pulse') {
      return (pulse.data?.items ?? []).map((p) => ({ id: p.id, title: p.title, meta: [p.topic_name, p.read ? 'Read' : ''].filter(Boolean).join(' · '), done: p.read, locked: false, queued: 0, body: p.body, mediaId: p.media_id, chapter_id: p.chapter_id, chapter_name: p.chapter_name, chapter_order: p.chapter_order, subject_name: p.subject_name, subject_order: p.subject_order }));
    }
    return (decks.data?.pages.flatMap((pg) => pg.decks) ?? []).map((d) => ({
      id: d.id,
      title: d.title,
      meta: `${d.card_count} cards${d.progress?.due ? ` · ${d.progress.due} due` : ''}`,
      done: d.card_count > 0 && (d.progress?.learned ?? 0) >= d.card_count,
      locked: !!d.locked,
      queued: d.progress ? d.progress.due + d.progress.new : d.card_count,
      chapter_id: d.chapter_id ?? 'none',
      chapter_name: d.chapter_name ?? 'General',
      chapter_order: d.chapter_order ?? 9999,
      subject_name: d.subject_name ?? 'General',
      subject_order: d.subject_order ?? 9999,
      topic_order: d.topic_order ?? 0,
    }));
  }, [kind, pulse.data, decks.data]);

  const q = kind === 'pulse' ? pulse : decks;
  const media: MediaMap = (kind === 'pulse' ? pulse.data?.media : undefined) ?? {};
  return { items, media, isPending: q.isPending, isError: q.isError, refetch: () => void q.refetch() };
}
