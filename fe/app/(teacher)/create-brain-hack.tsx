import { useEffect, useMemo, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { InputField, PrimaryButton, SegmentedControl, SelectField, TextButton, useToast, ScreenHeader, Screen } from '@/src/components';
import { formatDuration, parseDuration } from '@/src/brainhack/duration';
import { useTheme } from '@/src/theme/ThemeProvider';
import { RichField, plainText, type MediaMap, type MediaView } from '@/src/rich';
import { ApiError } from '@/src/api/client';
import { createBrainHackApi, getBrainHackCategories, getTeacherBrainHack, submitBrainHack, updateBrainHackApi } from '@/src/api/discover';
import { ROUTES } from '@/src/navigation/routes';
import { useContentHub } from '@/src/navigation/useContentHub';
import { ArticleView } from '@/src/brainhack/ArticleView';

const DEFAULT_CATS = ['Speed Reading', 'Fourth Book', 'Sleep', 'Breathing'];
const MAX_BODY = 4000;

/** Reading time at ~200 words/minute, minimum 1. */
const readMinutes = (body: string) => Math.max(1, Math.round(plainText(body, 'rich_v1').split(/\s+/).filter(Boolean).length / 200));

export default function CreateBrainHackRoute() {
  const { color, type, space } = useTheme();
  const router = useRouter();
  const contentHub = useContentHub();
  const insets = useSafeAreaInsets();
  const { show } = useToast();

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<string | undefined>();
  const [cats, setCats] = useState<string[]>(DEFAULT_CATS);
  const [newCat, setNewCat] = useState('');
  const [body, setBody] = useState('');
  const [intro, setIntro] = useState('');
  const [takeaway, setTakeaway] = useState('');
  const [author, setAuthor] = useState('');
  const [preview, setPreview] = useState(false);
  const [kind, setKind] = useState<'article' | 'video'>('article');
  const [videoUrl, setVideoUrl] = useState('');
  const [length, setLength] = useState('');
  const [media, setMedia] = useState<MediaMap>({});
  const [savedId, setSavedId] = useState<string | null>(null);
  const [busy, setBusy] = useState<null | 'draft' | 'submit'>(null);
  const [touched, setTouched] = useState(false);
  // Edit mode: reopen a draft / rejected hack (from My Content → Brain Hack).
  const { id: editId } = useLocalSearchParams<{ id?: string }>();
  const [loadingExisting, setLoadingExisting] = useState(!!editId);

  useEffect(() => {
    if (!editId) return;
    getTeacherBrainHack(String(editId))
      .then((r) => {
        const h = r.brain_hack;
        setTitle(h.title);
        setCategory(h.category);
        setBody(h.body);
        setIntro(h.intro ?? '');
        setTakeaway(h.takeaway ?? '');
        setAuthor(h.author_line ?? '');
        setKind(h.kind === 'video' ? 'video' : 'article');
        setVideoUrl(h.video_url ?? '');
        setLength(formatDuration(h.duration_seconds));
        setMedia(r.media);
        setSavedId(h.id);
        setCats((c) => (c.includes(h.category) ? c : [...c, h.category]));
      })
      .catch(() => show('Couldn’t load this Brain Hack.', 'error'))
      .finally(() => setLoadingExisting(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editId]);

  useEffect(() => {
    getBrainHackCategories().then((r) => setCats((r.categories as any[]).map((c) => (typeof c === 'string' ? c : c.label ?? c.key)))).catch(() => {});
  }, []);

  const errors = useMemo(() => ({
    title: title.trim().length < 3 ? 'Give it a title (at least 3 characters).' : title.length > 120 ? 'Keep the title under 120 characters.' : null,
    category: (newCat.trim() || category) ? (newCat.trim().length > 30 ? 'Keep a new category under 30 characters.' : null) : 'Pick a category or type a new one.',
    body: kind === 'video' ? null : plainText(body, 'rich_v1').trim().length < 20 && !/!\[/.test(body) ? 'Write the tip (at least a couple of sentences).' : body.length > MAX_BODY ? 'Too long.' : null,
    video: kind === 'article' || !videoUrl ? null : !/^https:\/\/\S+$/.test(videoUrl.trim()) ? 'Paste the video link. It must start with https://' : null,
    length: kind === 'article' || !length.trim() ? null : parseDuration(length) == null ? 'Use minutes and seconds, like 2:30.' : null,
  }), [title, category, newCat, body, kind, videoUrl, length]);
  const valid = !errors.title && !errors.category && !errors.body && !errors.video && !errors.length;

  const save = async (submit: boolean) => {
    setTouched(true);
    if (!valid) return show('Fix the highlighted fields first.', 'error');
    setBusy(submit ? 'submit' : 'draft');
    try {
      const payload = kind === 'video'
        ? { title: title.trim(), category: (newCat.trim() || category)!, kind: 'video' as const, video_url: videoUrl.trim(), duration_seconds: parseDuration(length) ?? 0 }
        : { title: title.trim(), category: (newCat.trim() || category)!, kind: 'article' as const, body: body.trim(), read_minutes: readMinutes(body), intro: intro.trim(), takeaway: takeaway.trim(), author_line: author.trim() };
      let id = savedId;
      if (id) await updateBrainHackApi(id, payload);
      else id = (await createBrainHackApi(payload)).id;
      setSavedId(id);
      if (submit) {
        await submitBrainHack(id);
        show('Submitted for review', 'success');
        router.replace(contentHub);
      } else show('Draft saved', 'success');
    } catch (e) {
      show(
        e instanceof ApiError && e.status === 403 ? 'You don’t have permission to do that.'
        : e instanceof ApiError && e.code === 'locked' ? 'This Brain Hack is in review or live, so it can’t be edited.'
        : 'Couldn’t save. Your text is still here — try again.',
        'error',
      );
    } finally {
      setBusy(null);
    }
  };

  return (
    <Screen>
      <ScreenHeader title={editId ? 'Edit Brain Hack' : 'New Brain Hack'} right={<>
<TextButton label={busy === 'draft' ? 'Saving…' : 'Save draft'} onPress={() => save(false)} disabled={!!busy || loadingExisting} />
</>} />

      <ScrollView contentContainerStyle={{ padding: space.md, gap: space.lg, paddingBottom: 120 + insets.bottom }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <SegmentedControl options={[{ key: 'article' as const, label: 'Article' }, { key: 'video' as const, label: 'Video' }]} value={kind} onChange={setKind} />
        <InputField label="Title" value={title} onChangeText={setTitle} error={touched ? errors.title ?? undefined : undefined} />
        <SelectField label="Category" value={newCat.trim() ? undefined : category} options={cats.map((c) => ({ value: c, label: c }))} onChange={(v) => { setCategory(v); setNewCat(''); }} error={touched ? errors.category : null} />
        <InputField label="Or a new category" value={newCat} onChangeText={setNewCat} maxLength={30} helperText="It appears for students once a Brain Hack in it is published." />
        {kind === 'article' ? (
          <>
            <Text style={[type['type/caption'], { color: color('text/secondary') }]}>Template: Wellness article. Type the text; the app lays it out the same way for every article.</Text>
            <InputField label="Intro (optional)" value={intro} onChangeText={setIntro} maxLength={400} placeholder="One short line under the title" />
            <RichField
              label="Message" required value={body} onChange={setBody} media={media} onMedia={(v: MediaView) => setMedia((m) => ({ ...m, [v.id]: v }))}
              purpose="brain_hack_image" maxChars={MAX_BODY} minLines={8} placeholder="Type the message. **bold**, __underline__ and # Heading work here." error={touched ? errors.body : null} maxImages={3}
            />
            <InputField label="Key takeaway (optional)" value={takeaway} onChangeText={setTakeaway} maxLength={400} multiline />
            <InputField label="Author line (optional)" value={author} onChangeText={setAuthor} maxLength={120} placeholder="e.g. Dr. Yogesh Desarda" />
            <TextButton label={preview ? 'Hide preview' : 'Show preview'} onPress={() => setPreview((p) => !p)} />
            {preview ? (
              <View style={{ borderWidth: 1, borderColor: color('border/subtle'), borderRadius: 12, padding: space.sm }}>
                <ArticleView a={{ category: newCat.trim() || category || '', title, intro, body, takeaway, author_line: author }} media={media} />
              </View>
            ) : null}
          </>
        ) : !videoUrl ? (
          <View style={{ gap: space.sm }}>
            <Text style={[type['type/body-m'], { color: color('text/secondary') }]}>Brain Hack videos are uploaded from your phone or Google Drive, like video lectures, and play in the same player. Students see them as Video 1, Video 2, Video 3.</Text>
            <PrimaryButton label="Open Brain Hack videos" onPress={() => router.replace(ROUTES.teacher.brainHackVideos)} />
          </View>
        ) : (
          <>
            <InputField label="Video link" value={videoUrl} onChangeText={setVideoUrl} autoCapitalize="none" autoCorrect={false} keyboardType="url" placeholder="https://" error={touched ? errors.video ?? undefined : undefined} helperText="A link to the video file or stream." />
            <InputField label="Length (optional)" value={length} onChangeText={setLength} placeholder="2:30" keyboardType="numbers-and-punctuation" error={touched ? errors.length ?? undefined : undefined} />
          </>
        )}
        <Text style={[type['type/caption'], { color: color('text/tertiary') }]}>{kind === 'article' ? `About ${readMinutes(body)} min read · ` : ''}Goes to an admin for review before students see it.</Text>
      </ScrollView>

      {kind === 'video' && !videoUrl ? null : (
        <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: color('bg/surface'), borderTopWidth: 1, borderTopColor: color('border/subtle'), padding: space.md, paddingBottom: space.md + insets.bottom }}>
          <PrimaryButton label="Submit for review" onPress={() => save(true)} loading={busy === 'submit'} disabled={!!busy || loadingExisting} />
        </View>
      )}
    </Screen>
  );
}
