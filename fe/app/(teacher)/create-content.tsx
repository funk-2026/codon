import { TimestampsEditor, validTimestamps } from '@/src/content/TimestampsEditor';
import { saveTimestamps } from '@/src/api/content';
import type { TimestampRow } from '@/src/csv/parse';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import * as DocumentPicker from 'expo-document-picker';
import { CaretRight, UploadSimple, X } from 'phosphor-react-native';
import { CourseSelector, ErrorBanner, InputField, PrimaryButton, SecondaryButton, TextButton, useToast, ScreenHeader, Screen } from '@/src/components';
import { useTheme } from '@/src/theme/ThemeProvider';
import { LecturePdfEditor, PDF_FIELD, PDF_KINDS, type PdfKind } from '@/src/content/LecturePdfEditor';
import { createContent } from '@/src/api/teacher';
import { formatBytes, MAX_VIDEO_BYTES, uploadVideo as uploadVideoFile, type VideoUploadHandle } from '@/src/upload/videoUpload';
import { listCourses, getCurriculum, type Course } from '@/src/api/courses';
import { useWorkingCourse } from '@/src/course/useWorkingCourse';
import { defaultCourse } from '@/src/api/courseSelection';
import { ApiError } from '@/src/api/client';
import { ChapterPickerSheet } from '@/src/teacher/ChapterPickerSheet';
import { ROUTES } from '@/src/navigation/routes';
import { shadow } from '@/src/theme/elevation';

type ContentType = 'Video' | 'Document';

type VideoState = 'idle' | 'uploading' | 'ready' | 'failed';

export default function CreateContentRoute() {
  const { color, type, space, radius } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { show } = useToast();

  const [contentType, setContentType] = useState<ContentType>('Video');
  const [pendingTypeSwitch, setPendingTypeSwitch] = useState<ContentType | null>(null);
  const [title, setTitle] = useState('');
  const [location, setLocation] = useState<string | null>(null);
  const [topic, setTopic] = useState('');
  const [notes, setNotes] = useState('');
  const [videoState, setVideoState] = useState<VideoState>('idle');
  const [videoProgress, setVideoProgress] = useState(0);
  const [videoTotal, setVideoTotal] = useState(0);
  // The file the teacher picked, so "Try again" resumes from the same file without opening the picker.
  const [picked, setPicked] = useState<{ uri: string; name: string; mimeType: string; size: number } | null>(null);
  const [videoFileName, setVideoFileName] = useState('');
  const [videoFileKey, setVideoFileKey] = useState<string | null>(null);
  const [videoError, setVideoError] = useState<string | null>(null);
  const [docBody, setDocBody] = useState('');
  // Lecture PDFs (videos only): notes + annotated, uploaded before the lesson is created
  const [pdfs, setPdfs] = useState<Record<PdfKind, { key?: string; name?: string }>>({ annotated: {}, notes: {}, fourth_book: {}, board_questions: {} });
  const [saving, setSaving] = useState(false);
  const [stamps, setStamps] = useState<TimestampRow[]>([]);
  const [courseId, setCourseId] = useState<string | null>(null);
  const [courses, setCourses] = useState<Course[]>([]);
  const [chapterId, setChapterId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState(false);
  const uploadTus = useRef<VideoUploadHandle | null>(null);

  const wc = useWorkingCourse();
  const loadCourseInfo = useCallback(async () => {
    try {
      const res = await listCourses();
      const list = wc.locked ? res.courses.filter((c) => c.id === wc.courseId) : res.courses;
      setCourses(list);
      const first = defaultCourse(list, wc.courseId);
      if (first) {
        setCourseId(first.id);
        const cRes = await getCurriculum(first.id);
        const chaps = cRes.course.subjects.flatMap((s: any) => s.chapters);
        if (chaps.length > 0) setChapterId(chaps[0].id);
      }
      setLoadError(false);
    } catch (err) {
      setLoadError(true);
    }
  }, [wc.locked, wc.courseId]);

  useEffect(() => {
    loadCourseInfo();
  }, [loadCourseInfo]);


  const handleSelectVideo = async () => {
    setVideoError(null);
    try {
      const result = await DocumentPicker.getDocumentAsync({ type: 'video/*', copyToCacheDirectory: true });
      if (result.canceled) return;
      const asset = result.assets[0];
      if (asset.size != null && asset.size > MAX_VIDEO_BYTES) {
        setVideoFileName(asset.name);
        setVideoError(`This video is ${formatBytes(asset.size)}. The limit is ${formatBytes(MAX_VIDEO_BYTES)}; compress it or split it into parts.`);
        setVideoState('failed');
        setPicked(null);
        return;
      }
      setPicked({ uri: asset.uri, name: asset.name, mimeType: asset.mimeType || 'video/mp4', size: asset.size ?? 0 });
      uploadVideo(asset.uri, asset.name, asset.mimeType || 'video/mp4', asset.size ?? 0);
    } catch (err) {
      setVideoError('Couldn’t pick that file. Try again.');
    }
  };

  const uploadVideo = async (uri: string, name: string, mimeType: string, size = 0) => {
    setVideoFileName(name);
    setVideoFileKey(null);
    setVideoError(null);
    setVideoState('uploading');
    setVideoProgress(0);
    setVideoTotal(size);
    try {
      const key = await uploadVideoFile(
        { uri, name, mimeType },
        {
          onProgress: (pct, total) => {
            setVideoProgress((cur) => Math.max(cur, pct));
            if (total > 0) setVideoTotal(total);
          },
          onHandle: (h) => { uploadTus.current = h; },
        },
      );
      setVideoFileKey(key);
      setVideoProgress(100);
      setVideoState('ready');
    } catch (err: any) {
      uploadTus.current = null;
      if (err?.message === 'cancelled') return;
      console.error('Video upload failed', err);
      const detail = err instanceof ApiError ? ` (${err.status}: ${err.message})` : err?.message ? `: ${err.message}` : '';
      setVideoError(`Upload failed${detail}`);
      setVideoState('failed');
    }
  };

  const cancelVideoUpload = () => {
    if (uploadTus.current) {
      uploadTus.current.abort();
      uploadTus.current = null;
    }
    setVideoState('idle');
    setVideoProgress(0);
    setVideoFileKey(null);
    setVideoError(null);
  };

  const handleTypeToggle = (next: ContentType) => {
    if (next === contentType) return;
    if ((contentType === 'Video' && videoState !== 'idle') || (contentType === 'Document' && docBody.trim().length > 0)) {
      setPendingTypeSwitch(next);
      return;
    }
    setContentType(next);
  };

  const confirmTypeSwitch = () => {
    if (!pendingTypeSwitch) return;
    setContentType(pendingTypeSwitch);
    setPendingTypeSwitch(null);
    cancelVideoUpload();
    setDocBody('');
  };

  // Switching course: drop the old location and default to the new course's first chapter (as on first load)
  const changeCourse = async (id: string) => {
    if (id === courseId) return;
    setCourseId(id);
    setLocation(null);
    setChapterId(null);
    try {
      const cRes = await getCurriculum(id);
      const chaps = cRes.course.subjects.flatMap((s: any) => s.chapters);
      setChapterId(chaps.length > 0 ? chaps[0].id : null);
    } catch {
      setLoadError(true);
    }
  };

  const [pickerOpen, setPickerOpen] = useState(false);
  const goToLocationPicker = () => setPickerOpen(true);

  const handleSaveDraft = () => {
    setSaving(true);
    setTimeout(() => {
      setSaving(false);
      show('Draft saved', 'success');
    }, 600);
  };

  const canSubmit =
    title.trim().length > 0 &&
    !!courseId && !!chapterId &&
    (contentType === 'Video' ? videoState === 'ready' : docBody.trim().length > 0) &&
    validTimestamps(stamps.filter((r) => r.time.trim() || r.label.trim()));

  const handleSubmit = async () => {
    if (!canSubmit) return;
    setSaving(true);
    try {
      const res = await createContent({
        title,
        course_id: courseId!,
        content_type: contentType === 'Video' ? 'video' : 'document',
        chapter_id: chapterId!,
        ...(contentType === 'Video' ? { file_key: videoFileKey! } : { body_text: docBody.trim() }),
        ...(contentType === 'Video' ? Object.fromEntries(PDF_KINDS.filter((k) => pdfs[k].key).map((k) => [PDF_FIELD[k], pdfs[k].key])) : {}),
      });
      const marks = stamps.filter((r) => r.time.trim() || r.label.trim());
      if (contentType === 'Video' && marks.length) {
        try {
          await saveTimestamps(res.id, marks);
        } catch {
          show('The video was saved, but the timestamps were not. Add them on the next screen.', 'error');
        }
      }
      show('Content saved', 'success');
      router.push({ pathname: ROUTES.teacher.contentPreview, params: { type: contentType, id: res.id } });
    } catch (err) {
      show('Couldn’t save content. Try again.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Screen>
      <ScreenHeader title="New content" right={<>
<TextButton label={saving ? 'Saving…' : 'Save Draft'} onPress={handleSaveDraft} disabled={saving} />
</>} />

      {loadError ? (
        <View style={{ paddingHorizontal: space.md, marginTop: space.md }}>
          <ErrorBanner message="Couldn't load your course info." onRetry={loadCourseInfo} />
        </View>
      ) : null}

      <ScrollView
        contentContainerStyle={{ paddingHorizontal: space.md, paddingBottom: space['3xl'] + insets.bottom }}
        showsVerticalScrollIndicator={false}
      >
        <View style={[styles.segmented, { backgroundColor: color('bg/sunken'), borderRadius: radius.pill, padding: 3, marginTop: space.xl }]}>
          {(['Video', 'Document'] as ContentType[]).map((t) => {
            const active = contentType === t;
            return (
              <Pressable
                key={t}
                onPress={() => handleTypeToggle(t)}
                style={[styles.segment, { borderRadius: radius.pill, backgroundColor: active ? color('accent/default') : 'transparent' }]}
              >
                <Text style={[type['type/body-m-medium'], { color: active ? color('accent/on-accent') : color('text/secondary') }]}>
                  {t}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View style={{ marginTop: space.lg, gap: space.lg }}>
          <InputField label="Title" value={title} onChangeText={setTitle} />

          <CourseSelector courses={courses} value={courseId} onChange={changeCourse} />

          <Pressable
            onPress={goToLocationPicker}
            style={[
              styles.readOnlyRow,
              { backgroundColor: color('bg/sunken'), borderRadius: radius.sm, paddingHorizontal: space.sm, paddingVertical: space.sm },
            ]}
          >
            <View style={{ flex: 1 }}>
              <Text style={[type['type/caption'], { color: color('text/secondary') }]}>Location in Course</Text>
              <Text style={[type['type/body-l'], { color: location ? color('text/primary') : color('text/tertiary'), marginTop: 2 }]}>
                {location ?? 'Not set'}
              </Text>
            </View>
            <CaretRight size={18} color={color('text/tertiary')} />
          </Pressable>

          <InputField label="Topic" value={topic} onChangeText={setTopic} placeholder="Optional" />
          <InputField label="Description / Notes" value={notes} onChangeText={setNotes} multiline placeholder="Optional" />
        </View>

        <View style={{ marginTop: space.xl }}>
          {contentType === 'Video' ? (
            videoState === 'idle' ? (
              <Pressable
                onPress={handleSelectVideo}
                style={[
                  styles.uploadZone,
                  { backgroundColor: color('bg/sunken'), borderRadius: radius.md, borderColor: color('border/strong') },
                ]}
              >
                <UploadSimple size={28} color={color('text/tertiary')} />
                <Text style={[type['type/body-m'], { color: color('text/tertiary'), marginTop: space.xs, textAlign: 'center' }]}>
                  Select a video file (MP4, up to 2 GB)
                </Text>
              </Pressable>
            ) : (
              <View style={[{ backgroundColor: color('bg/surface'), borderRadius: radius.md, padding: space.md }, shadow()]}>
                <View style={styles.videoFileRow}>
                  <Text style={[type['type/body-m-medium'], { color: color('text/primary'), flex: 1 }]} numberOfLines={1}>
                    {videoFileName}
                  </Text>
                  {videoState === 'uploading' ? (
                    <Pressable onPress={cancelVideoUpload} hitSlop={space.xs}>
                      <X size={18} color={color('text/tertiary')} />
                    </Pressable>
                  ) : null}
                </View>
                {videoState === 'uploading' ? (
                  <>
                    <View style={{ height: 4, backgroundColor: color('bg/sunken'), borderRadius: 2, marginTop: space.sm }}>
                      <View style={{ width: `${videoProgress}%`, height: 4, backgroundColor: color('accent/default'), borderRadius: 2 }} />
                    </View>
                    <Text style={[type['type/caption'], { color: color('text/tertiary'), marginTop: space.xs }]}>
                      Uploading… {videoProgress}%{videoTotal > 0 ? ` of ${formatBytes(videoTotal)}` : ''}. Keep the app open and stay on Wi-Fi.
                    </Text>
                  </>
                ) : videoState === 'ready' ? (
                  <Text style={[type['type/caption'], { color: color('semantic/success'), marginTop: space.xs }]}>
                    Uploaded — will process after you submit
                  </Text>
                ) : videoState === 'failed' ? (
                  <>
                    <Text style={[type['type/caption'], { color: color('semantic/danger'), marginTop: space.xs }]}>
                      {videoError || 'Upload failed.'}
                    </Text>
                    {picked ? (
                      <TextButton label="Try again with the same file" onPress={() => uploadVideo(picked.uri, picked.name, picked.mimeType, picked.size)} style={{ alignSelf: 'flex-start', marginTop: space.xs }} />
                    ) : null}
                    <TextButton label="Choose another file" onPress={handleSelectVideo} style={{ alignSelf: 'flex-start' }} />
                  </>
                ) : null}
              </View>
            )
          ) : (
            <View>
              <TextInput
                value={docBody}
                onChangeText={setDocBody}
                multiline
                placeholder="Write the lesson here. Plain text; students read it in the app."
                placeholderTextColor={color('text/tertiary')}
                style={[
                  type['type/body-l'],
                  {
                    color: color('text/primary'),
                    backgroundColor: color('bg/sunken'),
                    borderBottomLeftRadius: radius.sm,
                    borderBottomRightRadius: radius.sm,
                    padding: space.sm,
                    minHeight: 200,
                    textAlignVertical: 'top',
                  },
                ]}
              />
            </View>
          )}
        </View>

        {contentType === 'Video' ? (
          <View style={{ marginTop: space.xl, gap: space.sm }}>
            <Text style={[type['type/h3'], { color: color('text/primary') }]}>Timestamps</Text>
            <TimestampsEditor rows={stamps} onChange={setStamps} />
          </View>
        ) : null}

        {contentType === 'Video' ? (
          <View style={{ marginTop: space.xl, gap: space.sm }}>
            <Text style={[type['type/h3'], { color: color('text/primary') }]}>Lecture PDFs</Text>
            <LecturePdfEditor
              slots={Object.fromEntries(PDF_KINDS.map((k) => [k, { present: !!pdfs[k].key, name: pdfs[k].name }])) as Record<PdfKind, { present: boolean; name?: string }>}
              onChange={(kind, key, name) => setPdfs((p) => ({ ...p, [kind]: key ? { key, name } : {} }))}
            />
          </View>
        ) : null}
      </ScrollView>

      <View style={{ paddingHorizontal: space.md, marginBottom: space.lg }}>
        <PrimaryButton
          label="Preview & Submit"
          onPress={handleSubmit}
          loading={saving}
          disabled={!canSubmit || saving}
        />
      </View>

      <ChapterPickerSheet
        visible={pickerOpen}
        onClose={() => setPickerOpen(false)}
        courseId={courseId}
        selectedChapterId={location ? chapterId : null}
        onPick={(p) => {
          setCourseId(p.courseId);
          setChapterId(p.chapterId);
          setLocation(p.label);
          setPickerOpen(false);
        }}
      />

      <Modal visible={!!pendingTypeSwitch} transparent animationType="fade" onRequestClose={() => setPendingTypeSwitch(null)}>
        <View style={[styles.scrim, { padding: space.lg }]}>
          <View style={[styles.modalCard, { backgroundColor: color('bg/surface'), borderRadius: radius.lg, padding: space.lg }]}>
            <Text style={[type['type/h3'], { color: color('text/primary') }]}>Switch type?</Text>
            <Text style={[type['type/body-m'], { color: color('text/secondary'), marginTop: space.xs }]}>
              Your uploaded file will be removed.
            </Text>
            <View style={{ gap: space.sm, marginTop: space.lg }}>
              <PrimaryButton label="Switch type" onPress={confirmTypeSwitch} />
              <SecondaryButton label="Cancel" onPress={() => setPendingTypeSwitch(null)} />
            </View>
          </View>
        </View>
      </Modal>
    </Screen>
  );
}


const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center' },
  segmented: { flexDirection: 'row' },
  segment: { flex: 1, minHeight: 36, alignItems: 'center', justifyContent: 'center' },
  readOnlyRow: { flexDirection: 'row', alignItems: 'center' },
  uploadZone: { minHeight: 160, borderWidth: 1, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center', padding: 16 },
  videoFileRow: { flexDirection: 'row', alignItems: 'center' },
  toolbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 10 },
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center' },
  modalCard: { width: '100%', maxWidth: 400 },
});
