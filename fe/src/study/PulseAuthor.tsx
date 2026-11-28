import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { InputField, PrimaryButton, Screen, ScreenHeader, SecondaryButton, SelectField, TextButton, useToast } from '@/src/components';
import { useTheme } from '@/src/theme/ThemeProvider';
import { getCurriculum } from '@/src/api/courses';
import { createPulse, deletePulse, listTeacherPulse, movePulse, updatePulse, type PulseItem } from '@/src/api/study';
import { useWorkingCourse } from '@/src/course/useWorkingCourse';
import { WorkingCourseBar } from '@/src/course/WorkingCourseBar';
import { useMediaUpload } from '@/src/media/useMediaUpload';
import { useAuth } from '@/src/auth/AuthContext';
import { ROUTES } from '@/src/navigation/routes';
import { PULSE_MAX } from '@/src/csv/parse';

/** Teachers and admins add one-minute Pulse items under a chapter. They show to students straight away. */
export function PulseAuthor() {
  const { color, type, space, radius } = useTheme();
  const { show } = useToast();
  const qc = useQueryClient();
  const router = useRouter();
  const { user } = useAuth();
  const courseId = useWorkingCourse().courseId ?? undefined;
  const [subjectId, setSubjectId] = useState<string | undefined>();
  const [chapterId, setChapterId] = useState<string | undefined>();
  const [topicId, setTopicId] = useState<string | undefined>();
  const [imageId, setImageId] = useState<string | undefined>();
  const image = useMediaUpload('pulse_image', { onReady: (it) => setImageId(it.mediaId) });
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [editId, setEditId] = useState<string | null>(null);

  const tree = useQuery({ queryKey: ['curriculum-tree', courseId], queryFn: () => getCurriculum(courseId as string), enabled: !!courseId, select: (r) => r.course.subjects ?? [] });
  const mine = useQuery({ queryKey: ['teacher-pulse', courseId], queryFn: () => listTeacherPulse(courseId), enabled: !!courseId });
  const subjects = tree.data ?? [];
  const chapters = subjects.find((s) => s.id === subjectId)?.chapters ?? [];
  const topics = chapters.find((c) => c.id === chapterId)?.topics ?? [];
  const reset = () => { setTitle(''); setBody(''); setImageId(undefined); image.clear(); };

  const add = useMutation({
    mutationFn: () => createPulse({ course_id: courseId!, subject_id: subjectId!, chapter_id: chapterId!, ...(topicId ? { topic_id: topicId } : {}), title: title.trim(), body: body.trim(), ...(imageId ? { media_id: imageId } : {}) }),
    onSuccess: () => {
      reset();
      void qc.invalidateQueries({ queryKey: ['teacher-pulse'] });
      void qc.invalidateQueries({ queryKey: ['pulse'] });
      show('Pulse item added', 'success');
    },
    onError: () => show('Couldn’t save. Your text is still here.', 'error'),
  });
  const save = useMutation({
    mutationFn: () => updatePulse(editId!, { title: title.trim(), body: body.trim(), ...(imageId ? { media_id: imageId } : {}) }),
    onSuccess: () => {
      setEditId(null);
      reset();
      void qc.invalidateQueries({ queryKey: ['teacher-pulse'] });
      void qc.invalidateQueries({ queryKey: ['pulse'] });
      show('Changes saved', 'success');
    },
    onError: () => show('Couldn’t save your changes.', 'error'),
  });
  const move = useMutation({
    mutationFn: (v: { id: string; dir: 'up' | 'down' }) => movePulse(v.id, v.dir),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['teacher-pulse'] });
      void qc.invalidateQueries({ queryKey: ['pulse'] });
    },
  });
  const startEdit = (p: PulseItem) => {
    setEditId(p.id);
    setTitle(p.title);
    setBody(p.body);
  };
  const del = useMutation({
    mutationFn: (id: string) => deletePulse(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['teacher-pulse'] });
      void qc.invalidateQueries({ queryKey: ['pulse'] });
    },
    onError: () => show('Couldn’t delete it.', 'error'),
  });
  const ready = !!courseId && !!subjectId && !!chapterId && title.trim().length >= 1 && (body.trim().length >= 10 || !!imageId) && body.length <= PULSE_MAX;
  const importRoute = (user?.role === 'admin' ? ROUTES.admin.pulseImport : ROUTES.teacher.pulseImport) as Href;

  return (
    <Screen>
      <ScreenHeader title="Pulse items" />
      <ScrollView contentContainerStyle={{ padding: space.md, gap: space.md, paddingBottom: space['3xl'] }} keyboardShouldPersistTaps="handled">
        <Text style={[type['type/body-m'], { color: color('text/secondary') }]}>A Pulse item is a one-minute read for a subtopic: an explanation and, if you like, an image. Students see it as soon as you add it.</Text>
        <WorkingCourseBar />
        <SecondaryButton label="Upload a CSV instead" onPress={() => router.push(importRoute)} />
        <SelectField label="Subject" value={subjectId} options={subjects.map((s) => ({ value: s.id, label: s.name }))} onChange={(v) => { setSubjectId(v); setChapterId(undefined); setTopicId(undefined); }} disabled={subjects.length === 0} />
        <SelectField label="Chapter" value={chapterId} options={chapters.map((c) => ({ value: c.id, label: c.name }))} onChange={(v) => { setChapterId(v); setTopicId(undefined); }} disabled={!subjectId} disabledHint={!subjectId ? 'Pick a subject first' : undefined} />
        <SelectField label="Topic" value={topicId} allowClear options={topics.map((t) => ({ value: t.id, label: t.name }))} onChange={setTopicId} disabled={!chapterId || topics.length === 0} disabledHint={!chapterId ? 'Pick a chapter first' : 'This chapter has no topics in Course Structure'} />
        <InputField label="Subtopic name" value={title} onChangeText={setTitle} maxLength={120} />
        <InputField label="Explanation" value={body} onChangeText={setBody} multiline maxLength={PULSE_MAX} helperText={`${body.length} / ${PULSE_MAX}. **bold**, __underline__, # Heading`} />
        <SecondaryButton label={imageId ? 'Explanation image added. Change it' : image.busy ? 'Uploading image…' : 'Add an explanation image'} onPress={() => void image.pickFromLibrary(false)} />
        {editId ? (
          <View style={{ gap: space.xs }}>
            <PrimaryButton label="Save changes" onPress={() => save.mutate()} loading={save.isPending} disabled={title.trim().length < 1 || body.length > PULSE_MAX} />
            <TextButton label="Cancel editing" onPress={() => { setEditId(null); reset(); }} />
          </View>
        ) : (
          <PrimaryButton label="Add item" onPress={() => add.mutate()} loading={add.isPending} disabled={!ready} />
        )}

        {courseId ? (
          <View style={{ gap: space.xs }}>
            <Text style={[type['type/overline'], { color: color('text/tertiary') }]}>ALREADY ADDED ({mine.data?.length ?? 0})</Text>
            {(mine.data ?? []).map((p, i, all) => (
              <View key={p.id} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, backgroundColor: color('bg/surface'), borderRadius: radius.md, padding: space.sm }}>
                <View style={{ flex: 1 }}>
                  <Text style={[type['type/body-m-medium'], { color: color('text/primary') }]} numberOfLines={2}>{p.title}</Text>
                  <Text style={[type['type/caption'], { color: color('text/tertiary') }]}>{p.subject_name} › {p.chapter_name}{p.topic_name ? ` › ${p.topic_name}` : ''}{p.media_id ? ' · image' : ''}</Text>
                </View>
                <TextButton label="↑" onPress={() => move.mutate({ id: p.id, dir: 'up' })} disabled={i === 0 || all[i - 1].chapter_id !== p.chapter_id} />
                <TextButton label="↓" onPress={() => move.mutate({ id: p.id, dir: 'down' })} disabled={i === all.length - 1 || all[i + 1].chapter_id !== p.chapter_id} />
                <TextButton label="Edit" onPress={() => startEdit(p)} />
                <TextButton label="Delete" onPress={() => del.mutate(p.id)} />
              </View>
            ))}
          </View>
        ) : null}
      </ScrollView>
    </Screen>
  );
}
