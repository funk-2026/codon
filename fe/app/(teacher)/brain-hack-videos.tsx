import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BottomSheet, ConfirmDialog, EmptyState, InputField, PrimaryButton, Screen, ScreenHeader, SelectField, SkeletonBlock, StatusBadge, TextButton, useToast, type BadgeStatus } from '@/src/components';
import { useTheme } from '@/src/theme/ThemeProvider';
import { useAuth } from '@/src/auth/AuthContext';
import { useWorkingCourse } from '@/src/course/useWorkingCourse';
import { WorkingCourseBar } from '@/src/course/WorkingCourseBar';
import { formatBytes, MAX_VIDEO_BYTES, uploadVideo } from '@/src/upload/videoUpload';
import {
  createBrainHackApi, deleteBrainHack, getBrainHackCategories, listTeacherBrainHackVideos, moveBrainHack, submitBrainHack, updateBrainHackApi, type TeacherBrainHack,
} from '@/src/api/discover';

const BADGE: Record<string, { status: BadgeStatus; label: string }> = {
  draft: { status: 'draft', label: 'Draft' }, pending_review: { status: 'pending', label: 'In review' }, approved: { status: 'approved', label: 'Approved' },
  rejected: { status: 'rejected', label: 'Changes needed' }, published: { status: 'published', label: 'Live' },
};
const nameOf = (file: string) => file.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || 'Video';

/**
 * Brain Hack videos (CR-004 section 24): choose one or many videos from the phone or Google Drive (the same picker and
 * upload as video lectures), and they become Video 1, Video 2, Video 3 in the order added. Rename, move or delete after.
 * An admin's videos go live at once; a teacher's go to review.
 */
export default function BrainHackVideosRoute() {
  const { color, type, space, radius } = useTheme();
  const { show } = useToast();
  const qc = useQueryClient();
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const { courseId } = useWorkingCourse();
  const list = useQuery({ queryKey: ['teacher', 'brain-hack-videos', courseId], queryFn: () => listTeacherBrainHackVideos(courseId ?? undefined), enabled: !!courseId });
  const cats = useQuery({ queryKey: ['brain-hack-categories'], queryFn: getBrainHackCategories, select: (r) => (r.categories as (string | { key: string; label: string })[]).map((c) => (typeof c === 'string' ? c : c.label ?? c.key)) });
  const [category, setCategory] = useState<string | undefined>();
  const [progress, setProgress] = useState<{ file: string; n: number; of: number; pct: number } | null>(null);
  const [rename, setRename] = useState<TeacherBrainHack | null>(null);
  const [title, setTitle] = useState('');
  const [removing, setRemoving] = useState<TeacherBrainHack | null>(null);
  const [busy, setBusy] = useState(false);
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['teacher', 'brain-hack-videos'] }); void qc.invalidateQueries({ queryKey: ['brain-hacks'] }); };
  const videos = list.data ?? [];
  const cat = category ?? cats.data?.[0] ?? 'Speed Reading';

  const addVideos = async () => {
    const r = await DocumentPicker.getDocumentAsync({ type: 'video/*', copyToCacheDirectory: true, multiple: true });
    if (r.canceled || !r.assets?.length) return;
    const big = r.assets.find((a) => a.size && a.size > MAX_VIDEO_BYTES);
    if (big) return show(`${big.name} is ${formatBytes(big.size ?? 0)}; the limit is ${formatBytes(MAX_VIDEO_BYTES)}.`, 'error');
    let done = 0;
    for (const [i, a] of r.assets.entries()) {
      try {
        setProgress({ file: a.name, n: i + 1, of: r.assets.length, pct: 0 });
        const key = await uploadVideo({ uri: a.uri, name: a.name, mimeType: a.mimeType || 'video/mp4' }, { onProgress: (pct) => setProgress({ file: a.name, n: i + 1, of: r.assets.length, pct }), onHandle: () => {} });
        const h = await createBrainHackApi({ title: nameOf(a.name), category: cat, kind: 'video', video_file_key: key, ...(courseId ? { course_id: courseId } : {}) });
        // An admin's video is live at once (the server publishes it); a teacher's goes to review.
        if (!isAdmin) await submitBrainHack(h.id);
        done++;
      } catch (e) {
        show(`${a.name}: ${e instanceof Error ? e.message : 'upload failed'}. The others carry on.`, 'error');
      }
    }
    setProgress(null);
    refresh();
    if (done) show(`${done} video${done === 1 ? '' : 's'} added${isAdmin ? '' : ' and sent for review'}`, 'success');
  };

  return (
    <Screen>
      <ScreenHeader title="Brain Hack videos" />
      <ScrollView contentContainerStyle={{ padding: space.md, gap: space.sm, paddingBottom: space['3xl'] }}>
        <WorkingCourseBar />
        <SelectField label="Category for new videos" value={cat} options={(cats.data ?? [cat]).map((c) => ({ value: c, label: c }))} onChange={setCategory} />
        <PrimaryButton label={progress ? `Uploading ${progress.n} of ${progress.of} (${progress.pct}%)…` : 'Add videos from Google Drive or phone'} onPress={() => void addVideos()} disabled={!!progress || !courseId} />
        <Text style={[type['type/caption'], { color: color('text/tertiary') }]}>In the picker, open Drive (or Files) and select one or many videos. Keep the app open while they upload.</Text>
        {list.isPending ? <SkeletonBlock height={120} radius={radius.lg} /> : videos.length === 0 ? (
          <EmptyState title="No videos yet" description="Add videos; students see them as Video 1, Video 2, Video 3." />
        ) : videos.map((v, i) => {
          const b = BADGE[v.status] ?? BADGE.draft;
          return (
            <View key={v.id} style={{ backgroundColor: color('bg/surface'), borderRadius: radius.md, padding: space.sm, gap: 4 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
                <Text style={[type['type/h3'], { color: color('text/primary'), flex: 1 }]} numberOfLines={2}>Video {i + 1} · {v.title}</Text>
                <StatusBadge status={b.status} label={b.label} />
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Text style={[type['type/caption'], { color: color('text/tertiary'), flex: 1 }]}>{v.category}{v.video_file_key ? '' : ' · link video'}</Text>
                <TextButton label="↑" onPress={() => void moveBrainHack(v.id, 'up').then(refresh)} disabled={i === 0} />
                <TextButton label="↓" onPress={() => void moveBrainHack(v.id, 'down').then(refresh)} disabled={i === videos.length - 1} />
                <TextButton label="Rename" onPress={() => { setTitle(v.title); setRename(v); }} />
                <TextButton label="Delete" onPress={() => setRemoving(v)} />
              </View>
            </View>
          );
        })}
      </ScrollView>
      <BottomSheet visible={!!rename} onClose={() => setRename(null)} title="Rename video">
        <View style={{ gap: space.sm, paddingHorizontal: space.lg, paddingBottom: space.lg }}>
          <InputField label="Title" value={title} onChangeText={setTitle} maxLength={120} />
          <PrimaryButton label="Save" loading={busy} disabled={title.trim().length < 3} onPress={async () => {
            if (!rename) return;
            setBusy(true);
            try {
              await updateBrainHackApi(rename.id, { title: title.trim() });
              refresh();
              setRename(null);
            } catch {
              show('Live or in-review videos can’t be renamed by a teacher.', 'error');
            } finally {
              setBusy(false);
            }
          }} />
        </View>
      </BottomSheet>
      <ConfirmDialog visible={!!removing} title={`Delete “${removing?.title ?? ''}”?`} message="Students stop seeing it; the numbers of the videos after it move up." confirmLabel="Delete" tone="danger" loading={busy}
        onConfirm={async () => {
          if (!removing) return;
          setBusy(true);
          try { await deleteBrainHack(removing.id); refresh(); } catch { show('Couldn’t delete it.', 'error'); } finally { setBusy(false); setRemoving(null); }
        }}
        onCancel={() => setRemoving(null)} />
    </Screen>
  );
}
