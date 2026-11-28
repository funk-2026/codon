import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CaretDown, CaretRight, FilePdf } from 'phosphor-react-native';
import { BottomSheet, ConfirmDialog, EmptyState, InputField, PrimaryButton, Screen, ScreenHeader, SecondaryButton, SkeletonBlock, TextButton, useToast } from '@/src/components';
import { useTheme } from '@/src/theme/ThemeProvider';
import { shadow } from '@/src/theme/elevation';
import { useWorkingCourse } from '@/src/course/useWorkingCourse';
import { WorkingCourseBar } from '@/src/course/WorkingCourseBar';
import {
  addBoardPapers, adminListBoards, createBoard, createBoardSubject, deleteBoard, deleteBoardSubject, listBoardPapers, moveBoardItem, renameBoard, renameBoardSubject, type Board, type BoardSubject,
} from '@/src/api/structure';
import { adminDeleteReferenceDoc } from '@/src/api/reference';
import { pickAndUploadPdfs } from '@/src/content/lecturePdf';

type NameSheet = { kind: 'board' | 'subject'; mode: 'add' | 'rename'; id?: string; parent?: string; name: string };

/**
 * Board Question Papers (CR-004 section 13): create the boards, then the subjects under each board, then upload many
 * PDFs into a subject at once. Everything can be renamed, moved up or down, or deleted here.
 */
export default function AdminBoardPapersRoute() {
  const { color, type, space, radius } = useTheme();
  const { show } = useToast();
  const qc = useQueryClient();
  const { courseId } = useWorkingCourse();
  const key = ['admin', 'boards', courseId];
  const q = useQuery({ queryKey: key, queryFn: () => adminListBoards(courseId as string), enabled: !!courseId });
  const [openBoard, setOpenBoard] = useState<string | null>(null);
  const [openSubject, setOpenSubject] = useState<string | null>(null);
  const [sheet, setSheet] = useState<NameSheet | null>(null);
  const [removing, setRemoving] = useState<{ kind: 'board' | 'subject' | 'paper'; id: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [upload, setUpload] = useState<{ subject: string; done: number; total: number } | null>(null);
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['admin', 'boards'] }); void qc.invalidateQueries({ queryKey: ['board-papers'] }); };

  const saveName = async () => {
    if (!sheet || !sheet.name.trim() || !courseId) return;
    setBusy(true);
    try {
      if (sheet.kind === 'board') await (sheet.mode === 'add' ? createBoard(courseId, sheet.name.trim()) : renameBoard(sheet.id!, sheet.name.trim()));
      else await (sheet.mode === 'add' ? createBoardSubject(sheet.parent!, sheet.name.trim()) : renameBoardSubject(sheet.id!, sheet.name.trim()));
      refresh();
      setSheet(null);
    } catch (e) {
      show(e instanceof Error && e.message ? e.message : 'Couldn’t save.', 'error');
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!removing) return;
    setBusy(true);
    try {
      if (removing.kind === 'board') await deleteBoard(removing.id);
      else if (removing.kind === 'subject') await deleteBoardSubject(removing.id);
      else await adminDeleteReferenceDoc(removing.id);
      refresh();
      show('Deleted', 'success');
    } catch {
      show('Couldn’t delete. Try again.', 'error');
    } finally {
      setBusy(false);
      setRemoving(null);
    }
  };
  const uploadTo = async (s: BoardSubject) => {
    try {
      setUpload({ subject: s.id, done: 0, total: 0 });
      const files = await pickAndUploadPdfs((done, total) => setUpload({ subject: s.id, done, total }));
      if (files.length) {
        // up to 50 per request
        for (let i = 0; i < files.length; i += 50) {
          await addBoardPapers(s.id, files.slice(i, i + 50).map((f) => ({ file_key: f.key, file_name: f.name, size_bytes: f.size })));
        }
        show(`${files.length} paper${files.length === 1 ? '' : 's'} added to ${s.name}`, 'success');
        refresh();
        setOpenSubject(s.id);
      }
    } catch (e) {
      show(e instanceof Error ? e.message : 'The upload failed.', 'error');
    } finally {
      setUpload(null);
    }
  };
  const move = (kind: 'board' | 'subject' | 'paper', id: string, dir: 'up' | 'down') => moveBoardItem(kind, id, dir).then(refresh).catch(() => show('Couldn’t move it.', 'error'));

  const arrows = (kind: 'board' | 'subject' | 'paper', id: string, first: boolean, last: boolean) => (
    <>
      <TextButton label="↑" onPress={() => void move(kind, id, 'up')} disabled={first} />
      <TextButton label="↓" onPress={() => void move(kind, id, 'down')} disabled={last} />
    </>
  );

  return (
    <Screen>
      <ScreenHeader title="Board Question Papers" />
      <ScrollView contentContainerStyle={{ padding: space.md, gap: space.sm, paddingBottom: space['3xl'] }}>
        <WorkingCourseBar />
        <PrimaryButton label="Add a board" onPress={() => setSheet({ kind: 'board', mode: 'add', name: '' })} disabled={!courseId} />
        {q.isPending ? <SkeletonBlock height={120} radius={radius.lg} /> : (q.data ?? []).length === 0 ? (
          <EmptyState icon={<FilePdf size={32} color={color('text/tertiary')} />} title="No boards yet" description="Add a board (CBSE, ICSE, Maharashtra Board), then its subjects, then upload the PDFs." />
        ) : (
          (q.data ?? []).map((b: Board, bi, all) => {
            const bOpen = openBoard === b.id;
            return (
              <View key={b.id} style={[{ backgroundColor: color('bg/surface'), borderRadius: radius.lg, overflow: 'hidden' }, shadow()]}>
                <View style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: space.md, minHeight: 56 }}>
                  <Pressable onPress={() => setOpenBoard(bOpen ? null : b.id)} accessibilityRole="button" accessibilityState={{ expanded: bOpen }} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.xs, minHeight: 56 }}>
                    {bOpen ? <CaretDown size={16} color={color('text/tertiary')} /> : <CaretRight size={16} color={color('text/tertiary')} />}
                    <Text style={[type['type/h3'], { color: color('text/primary'), flex: 1 }]}>{b.name}</Text>
                  </Pressable>
                  {arrows('board', b.id, bi === 0, bi === all.length - 1)}
                  <TextButton label="Edit" onPress={() => setSheet({ kind: 'board', mode: 'rename', id: b.id, name: b.name })} />
                  <TextButton label="Delete" onPress={() => setRemoving({ kind: 'board', id: b.id, name: b.name })} />
                </View>
                {bOpen ? (
                  <View style={{ borderTopWidth: 1, borderTopColor: color('border/subtle'), padding: space.sm, gap: space.xs }}>
                    {b.subjects.map((s, si) => (
                      <SubjectBlock key={s.id} s={s} open={openSubject === s.id} onToggle={() => setOpenSubject(openSubject === s.id ? null : s.id)}
                        arrows={arrows('subject', s.id, si === 0, si === b.subjects.length - 1)}
                        onRename={() => setSheet({ kind: 'subject', mode: 'rename', id: s.id, name: s.name })}
                        onDelete={() => setRemoving({ kind: 'subject', id: s.id, name: s.name })}
                        onUpload={() => void uploadTo(s)}
                        uploading={upload?.subject === s.id ? upload : null}
                        onDeletePaper={(id, name) => setRemoving({ kind: 'paper', id, name })}
                        paperArrows={(id, first, last) => arrows('paper', id, first, last)} />
                    ))}
                    <SecondaryButton label={`Add a subject to ${b.name}`} onPress={() => setSheet({ kind: 'subject', mode: 'add', parent: b.id, name: '' })} />
                  </View>
                ) : null}
              </View>
            );
          })
        )}
      </ScrollView>
      <BottomSheet visible={!!sheet} onClose={() => setSheet(null)} title={sheet ? `${sheet.mode === 'add' ? 'Add' : 'Rename'} ${sheet.kind}` : ''}>
        <View style={{ gap: space.sm, paddingBottom: space.lg }}>
          <InputField label={sheet?.kind === 'board' ? 'Board name (e.g. CBSE)' : 'Subject name (e.g. Physics)'} value={sheet?.name ?? ''} onChangeText={(v) => setSheet((x) => (x ? { ...x, name: v } : x))} maxLength={80} />
          <PrimaryButton label="Save" onPress={saveName} loading={busy} disabled={!sheet?.name.trim()} />
        </View>
      </BottomSheet>
      <ConfirmDialog visible={!!removing} title={`Delete ${removing?.name ?? ''}?`}
        message={removing?.kind === 'paper' ? 'Students will no longer see this paper.' : `Everything under it, including its PDFs, is deleted. This can't be undone.`}
        confirmLabel="Delete" tone="danger" loading={busy} onConfirm={remove} onCancel={() => setRemoving(null)} />
    </Screen>
  );
}

function SubjectBlock({ s, open, onToggle, arrows, onRename, onDelete, onUpload, uploading, onDeletePaper, paperArrows }: {
  s: BoardSubject; open: boolean; onToggle: () => void; arrows: React.ReactNode; onRename: () => void; onDelete: () => void; onUpload: () => void;
  uploading: { done: number; total: number } | null; onDeletePaper: (id: string, name: string) => void; paperArrows: (id: string, first: boolean, last: boolean) => React.ReactNode;
}) {
  const { color, type, space, radius } = useTheme();
  const papers = useQuery({ queryKey: ['board-papers', 'subject', s.id], queryFn: () => listBoardPapers(s.id), enabled: open });
  return (
    <View style={{ backgroundColor: color('bg/sunken'), borderRadius: radius.md, padding: space.xs }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Pressable onPress={onToggle} accessibilityRole="button" style={{ flex: 1, minHeight: 44, justifyContent: 'center', paddingLeft: space.xs }}>
          <Text style={[type['type/body-m-medium'], { color: color('text/primary') }]}>{s.name}</Text>
          <Text style={[type['type/caption'], { color: color('text/tertiary') }]}>{s.papers} paper{s.papers === 1 ? '' : 's'}</Text>
        </Pressable>
        {arrows}
        <TextButton label="Edit" onPress={onRename} />
        <TextButton label="Delete" onPress={onDelete} />
      </View>
      <SecondaryButton label={uploading ? (uploading.total ? `Uploading ${uploading.done} of ${uploading.total}…` : 'Choosing…') : 'Upload PDFs (choose many)'} onPress={onUpload} disabled={!!uploading} />
      {open ? (papers.data?.papers ?? []).map((p, i, all) => (
        <View key={p.id} style={{ flexDirection: 'row', alignItems: 'center', minHeight: 40, paddingLeft: space.xs }}>
          <FilePdf size={16} color={color('accent/default')} />
          <Text style={[type['type/body-m'], { color: color('text/primary'), flex: 1, marginLeft: 6 }]} numberOfLines={1}>{p.title}</Text>
          {paperArrows(p.id, i === 0, i === all.length - 1)}
          <TextButton label="Delete" onPress={() => onDeletePaper(p.id, p.title)} />
        </View>
      )) : null}
    </View>
  );
}
