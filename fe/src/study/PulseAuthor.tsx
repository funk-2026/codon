import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { EmptyState, InputField, PrimaryButton, Screen, ScreenHeader, SecondaryButton, SelectField, SkeletonBlock, TextButton, useToast } from '@/src/components';
import { useTheme } from '@/src/theme/ThemeProvider';
import { getCurriculum } from '@/src/api/courses';
import { createPulse, listTeacherPulse, movePulse, updatePulse, type PulseItem } from '@/src/api/study';
import { useWorkingCourse } from '@/src/course/useWorkingCourse';
import { CourseLine } from '@/src/course/CourseLine';
import { useMediaUpload } from '@/src/media/useMediaUpload';
import { PULSE_MAX } from '@/src/csv/parse';

/**
 * Add one Pulse item, or edit one (`?id=`), opened from the Pulse list (CR7). A Pulse item is a one-minute read for a
 * subtopic: an explanation and, if you like, an image. Students see it as soon as it is saved.
 */
export function PulseAuthor() {
  const { space, radius } = useTheme();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const courseId = useWorkingCourse().courseId ?? undefined;
  const list = useQuery({ queryKey: ['teacher-pulse', courseId], queryFn: () => listTeacherPulse(courseId), enabled: !!courseId && !!id });
  const item = id ? list.data?.find((p) => p.id === id) : undefined;

  if (id && list.isPending) {
    return (
      <Screen>
        <ScreenHeader title="Edit Pulse item" />
        <View style={{ padding: space.md, gap: space.sm }}>
          <SkeletonBlock height={56} radius={radius.md} />
          <SkeletonBlock height={160} radius={radius.md} />
        </View>
      </Screen>
    );
  }
  if (id && !item) {
    return (
      <Screen>
        <ScreenHeader title="Edit Pulse item" />
        <EmptyState title="This item is gone" description="It may have been deleted, or it belongs to another course." />
      </Screen>
    );
  }
  // Keyed so switching between items starts from that item's text.
  return <PulseForm key={item?.id ?? 'new'} courseId={courseId} item={item} siblings={list.data ?? []} />;
}

function PulseForm({ courseId, item, siblings }: { courseId?: string; item?: PulseItem; siblings: PulseItem[] }) {
  const { color, type, space } = useTheme();
  const { show } = useToast();
  const qc = useQueryClient();
  const router = useRouter();
  const [subjectId, setSubjectId] = useState<string | undefined>();
  const [chapterId, setChapterId] = useState<string | undefined>();
  const [topicId, setTopicId] = useState<string | undefined>();
  const [imageId, setImageId] = useState<string | undefined>(item?.media_id ?? undefined);
  const image = useMediaUpload('pulse_image', { onReady: (it) => setImageId(it.mediaId) });
  const [title, setTitle] = useState(item?.title ?? '');
  const [body, setBody] = useState(item?.body ?? '');

  const tree = useQuery({ queryKey: ['curriculum-tree', courseId], queryFn: () => getCurriculum(courseId as string), enabled: !!courseId && !item, select: (r) => r.course.subjects ?? [] });
  const subjects = tree.data ?? [];
  const chapters = subjects.find((s) => s.id === subjectId)?.chapters ?? [];
  const topics = chapters.find((c) => c.id === chapterId)?.topics ?? [];
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['teacher-pulse'] });
    void qc.invalidateQueries({ queryKey: ['pulse'] });
  };

  const add = useMutation({
    mutationFn: () => createPulse({ course_id: courseId!, subject_id: subjectId!, chapter_id: chapterId!, ...(topicId ? { topic_id: topicId } : {}), title: title.trim(), body: body.trim(), ...(imageId ? { media_id: imageId } : {}) }),
    onSuccess: () => {
      setTitle('');
      setBody('');
      setImageId(undefined);
      image.clear();
      refresh();
      show('Pulse item added. Add another, or go back to the list.', 'success');
    },
    onError: () => show('Couldn’t save. Your text is still here.', 'error'),
  });
  const save = useMutation({
    mutationFn: () => updatePulse(item!.id, { title: title.trim(), body: body.trim(), ...(imageId ? { media_id: imageId } : {}) }),
    onSuccess: () => {
      refresh();
      show('Changes saved', 'success');
      router.back();
    },
    onError: () => show('Couldn’t save your changes.', 'error'),
  });
  const move = useMutation({
    mutationFn: (dir: 'up' | 'down') => movePulse(item!.id, dir),
    onSuccess: () => {
      refresh();
      show('Moved', 'success');
    },
    onError: () => show('Couldn’t move it.', 'error'),
  });

  // Neighbours in the same chapter decide whether it can move earlier or later.
  const sameChapter = item ? siblings.filter((p) => p.chapter_id === item.chapter_id) : [];
  const at = item ? sameChapter.findIndex((p) => p.id === item.id) : -1;
  const ready = !!courseId && !!subjectId && !!chapterId && title.trim().length >= 1 && (body.trim().length >= 10 || !!imageId) && body.length <= PULSE_MAX;

  return (
    <Screen>
      <ScreenHeader title={item ? 'Edit Pulse item' : 'New Pulse item'} />
      <ScrollView contentContainerStyle={{ padding: space.md, gap: space.md, paddingBottom: space['3xl'] }} keyboardShouldPersistTaps="handled">
        <Text style={[type['type/body-m'], { color: color('text/secondary') }]}>A Pulse item is a one-minute read for a subtopic: an explanation and, if you like, an image. Students see it as soon as you save it.</Text>
        <CourseLine />
        {item ? (
          <Text style={[type['type/body-m-medium'], { color: color('text/secondary') }]}>
            {item.subject_name} › {item.chapter_name}{item.topic_name ? ` › ${item.topic_name}` : ''}
          </Text>
        ) : (
          <>
            <SelectField label="Subject" value={subjectId} options={subjects.map((s) => ({ value: s.id, label: s.name }))} onChange={(v) => { setSubjectId(v); setChapterId(undefined); setTopicId(undefined); }} disabled={subjects.length === 0} />
            <SelectField label="Chapter" value={chapterId} options={chapters.map((c) => ({ value: c.id, label: c.name }))} onChange={(v) => { setChapterId(v); setTopicId(undefined); }} disabled={!subjectId} disabledHint={!subjectId ? 'Pick a subject first' : undefined} />
            <SelectField label="Topic" value={topicId} allowClear options={topics.map((t) => ({ value: t.id, label: t.name }))} onChange={setTopicId} disabled={!chapterId || topics.length === 0} disabledHint={!chapterId ? 'Pick a chapter first' : 'This chapter has no topics in Course Structure'} />
          </>
        )}
        <InputField label="Subtopic name" value={title} onChangeText={setTitle} maxLength={120} />
        <InputField label="Explanation" value={body} onChangeText={setBody} multiline maxLength={PULSE_MAX} helperText={`${body.length} / ${PULSE_MAX}. **bold**, __underline__, # Heading`} />
        <SecondaryButton label={imageId ? 'Explanation image added. Change it' : image.busy ? 'Uploading image…' : 'Add an explanation image'} onPress={() => void image.pickFromLibrary(false)} />
        {item ? (
          <View style={{ gap: space.sm }}>
            <PrimaryButton label="Save changes" onPress={() => save.mutate()} loading={save.isPending} disabled={title.trim().length < 1 || body.length > PULSE_MAX} />
            {sameChapter.length > 1 ? (
              <View style={{ flexDirection: 'row', justifyContent: 'center', gap: space.lg }}>
                <TextButton label="Move earlier in chapter" onPress={() => move.mutate('up')} disabled={at <= 0 || move.isPending} />
                <TextButton label="Move later" onPress={() => move.mutate('down')} disabled={at < 0 || at >= sameChapter.length - 1 || move.isPending} />
              </View>
            ) : null}
          </View>
        ) : (
          <PrimaryButton label="Add item" onPress={() => add.mutate()} loading={add.isPending} disabled={!ready} />
        )}
      </ScrollView>
    </Screen>
  );
}
