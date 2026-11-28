import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, BackHandler, Pressable, ScrollView, StyleSheet, Text, View, type ScrollViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { X, GridFour, WarningCircle, FlagPennant, FlagBanner, Lock, Timer, ShareNetwork } from 'phosphor-react-native';
import {
  BottomSheet, EmptyState, ErrorBanner, PrimaryButton, SecondaryButton, SkeletonBlock, TextButton, useToast, Screen } from '@/src/components';
import { useTheme } from '@/src/theme/ThemeProvider';
import { RichContent, OptionCard, type OptionState } from '@/src/rich';
import { MediaPrefetcher } from '@/src/rich/MediaPrefetcher';
import { prefetchOrder } from '@/src/rich/prefetch';
import { BookmarkButton } from '@/src/bookmarks/BookmarkButton';
import { ReportSheet } from '@/src/social/ReportSheet';
import { QuestionTagRow, ReferencesBlock, shareQuestion } from '@/src/question/QuestionMeta';
import { questionShareText, timerLabel } from '@/src/question/logic';
import { useQuestionCountdown } from '@/src/attempt/useQuestionCountdown';
import { plainText } from '@/src/rich';
import { discardAttempt, submitAttempt, type Option } from '@/src/api/attempts';
import { ApiError } from '@/src/api/client';
import { useAttemptSession } from '@/src/attempt/useAttemptSession';
import { useAttemptTimer } from '@/src/attempt/useAttemptTimer';
import { useStopwatch } from '@/src/attempt/useStopwatch';
import { formatClock, nextUnanswered, paletteCounts, paletteStatus, timerLevel } from '@/src/attempt/logic';
import { paletteState, sectionsOf, type PaletteState } from '@/src/exam/logic';
import { reportLeftApp } from '@/src/api/exams';
import { track } from '@/src/analytics/track';
import { useScreenProtection } from '@/src/security/useScreenProtection';
import { ChipGroup } from '@/src/custom/ui';
import type { Confidence } from '@/src/api/attempts';
import { ROUTES } from '@/src/navigation/routes';
import { shadow } from '@/src/theme/elevation';
import { queryClient } from '@/src/queries/queryClient';
import { keys } from '@/src/queries/keys';

const LETTERS: Option[] = ['A', 'B', 'C', 'D'];
const CONFIDENCE: { key: Confidence; label: string }[] = [
  { key: 'sure', label: 'Sure' },
  { key: 'unsure', label: 'Unsure' },
  { key: 'guess', label: 'Guess' },
];

export default function TestQuestionRoute() {
  const { color, type, space, radius } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { show } = useToast();
  const { id } = useLocalSearchParams<{ id?: string }>();

  useScreenProtection();
  const S = useAttemptSession(id as string | undefined);
  const { questions, ids, answers, media, attempt, tutor, sync } = S;

  const [current, setCurrent] = useState(0);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [submitOpen, setSubmitOpen] = useState(false);
  const [exitOpen, setExitOpen] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const submitLock = useRef(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [revealing, setRevealing] = useState(false);
  const [tookOver, setTookOver] = useState(false);
  const [busyTakeover, setBusyTakeover] = useState(false);
  const scrollRef = useRef<ScrollViewInstance>(null);
  // Exam tests (Test Series module) get the exam-hall extras: sections, five palette states, leave-app tracking.
  const isExam = attempt?.test?.module_type === 'test_series';
  const [visited, setVisited] = useState<Set<string>>(() => new Set());

  const q = questions[current];
  const total = questions.length;
  const a = q ? answers[q.id] : undefined;
  const reveal = q ? S.reveals[q.id] : undefined;
  // Answer is final once checked (tutor) — even if the result itself hasn't loaded.
  const checked = !!reveal || !!a?.revealed;
  const counts = useMemo(() => paletteCounts(ids, answers), [ids, answers]);
  // FE-1.10: warm the image cache from the current question onwards (so later questions — and airplane mode — just work)
  const prefetchIds = useMemo(() => prefetchOrder(questions, current), [questions, current]);

  // ── navigation between questions ──
  const go = useCallback(
    (idx: number) => {
      if (idx < 0 || idx >= total) return;
      setCurrent(idx);
      setVisited((v) => (questions[idx] && !v.has(questions[idx].id) ? new Set(v).add(questions[idx].id) : v));
      scrollRef.current?.scrollTo({ y: 0, animated: false });
    },
    [total, questions],
  );

  // Leaving the app during an exam is counted (never penalised here); the clock keeps running.
  useEffect(() => {
    if (!isExam || !attempt?.id) return;
    const attemptId = attempt.id;
    let leftAt: number | null = null;
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'background' || st === 'inactive') {
        if (leftAt == null) leftAt = Date.now();
      } else if (st === 'active' && leftAt != null) {
        const secs = Math.round((Date.now() - leftAt) / 1000);
        leftAt = null;
        if (secs >= 2) void reportLeftApp(attemptId, secs).catch(() => undefined);
      }
    });
    return () => sub.remove();
  }, [isExam, attempt?.id]);

  const sections = useMemo(() => (isExam ? sectionsOf(questions.map((x) => x.section)) : []), [isExam, questions]);
  const currentSection = sections.find((sec) => current >= sec.from && current <= sec.to);
  const stateOf = (qid: string, i: number): PaletteState =>
    paletteState({ answered: !!answers[qid]?.selected, marked: !!answers[qid]?.marked, visited: visited.has(qid) || i === current });

  // bank time spent on the question we just left
  useEffect(() => {
    S.visit(q?.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q?.id]);
  useEffect(() => () => S.visit(undefined), []); // eslint-disable-line react-hooks/exhaustive-deps

  // ── finishing ──
  const toResult = useCallback(
    (attemptId: string, expired = false) => {
      router.replace({ pathname: ROUTES.student.testResult, params: { id: attemptId, ...(expired ? { expired: '1' } : {}) } });
    },
    [router],
  );

  const finish = useCallback(
    async (opts: { force?: boolean; expired?: boolean } = {}) => {
      if (!attempt || submitLock.current) return; // a second tap can never send a second submission
      submitLock.current = true;
      setSubmitting(true);
      setSubmitError(null);
      try {
        S.visit(undefined); // bank time on the current question before the final flush
        const saved = await sync.flushNow();
        if (!saved && !opts.force) {
          setSubmitError(`${sync.pending || 'Some'} answer${sync.pending === 1 ? '' : 's'} haven't saved yet — check your connection.`);
          submitLock.current = false;
          setSubmitting(false);
          return;
        }
        await submitAttempt(attempt.id);
        void queryClient.invalidateQueries({ queryKey: keys.attempts });
        void queryClient.invalidateQueries({ queryKey: keys.progress });
        track('test.submitted', { module: attempt.test?.module_type ?? null, answered: counts.answered, total: counts.total, expired: !!opts.expired });
        track('custom.submitted', { mode: attempt.mode ?? 'exam', answered: counts.answered, total: counts.total, expired: !!opts.expired });
        setSubmitOpen(false);
        toResult(attempt.id, opts.expired);
      } catch (e) {
        if (e instanceof ApiError && e.code === 'attempt_expired') {
          // the server already finalised it — that's a success from the student's point of view
          toResult(attempt.id, true);
          return;
        }
        setSubmitError('Couldn’t submit. Check your connection and try again.');
        submitLock.current = false;
        setSubmitting(false);
      }
    },
    [attempt, sync, counts, toResult, S.visit],
  );

  // server said the deadline passed while we were saving
  useEffect(() => {
    if (S.phase === 'expired' && S.expiredAttemptId) toResult(S.expiredAttemptId, true);
  }, [S.phase, S.expiredAttemptId, toResult]);

  const left = useAttemptTimer(S.phase === 'ready' ? S.deadline : null, () => {
    void finish({ force: true, expired: true });
  });
  const level = timerLevel(left);
  // Untimed tests (Q Bank, practice) show a stopwatch for the whole test instead of a countdown.
  const elapsed = useStopwatch(S.phase === 'ready' && left == null ? S.startedAt : null);
  useEffect(() => {
    if (left === 300) AccessibilityInfo.announceForAccessibility('5 minutes left');
    if (left === 60) AccessibilityInfo.announceForAccessibility('1 minute left');
  }, [left]);

  // permanently-refused saves (e.g. answer already revealed) → resync from the server
  useEffect(() => {
    if (S.rejected.length > 0) {
      show('Some answers couldn’t be saved and were refreshed.', 'error');
      void S.reload();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [S.rejected.length]);

  // Android back → exit dialog, never a silent exit mid-test
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (paletteOpen || submitOpen || reportOpen) return false; // sheets handle their own back
      setExitOpen(true);
      return true;
    });
    return () => sub.remove();
  }, [paletteOpen, submitOpen, reportOpen]);

  const locked = S.lockedElsewhere;

  const onReveal = async () => {
    if (!q) return;
    setRevealing(true);
    try {
      await S.reveal(q.id);
    } catch {
      show('Couldn’t check the answer. Try again.', 'error');
    } finally {
      setRevealing(false);
    }
  };

  const doTakeover = async () => {
    setBusyTakeover(true);
    try {
      await S.takeover();
      setTookOver(true);
    } catch {
      show('Couldn’t switch to this device. Try again.', 'error');
    } finally {
      setBusyTakeover(false);
    }
  };

  // Regular mode (QBank and Custom Module Regular): 2 minutes per question, restarting on each and running while the
  // answer is read. A Custom Module moves on by itself when it runs out; QBank only says so.
  const isCustom = attempt?.test?.module_type === 'custom';
  const qLeft = useQuestionCountdown(q?.id, 120, tutor && !!q && !locked, () => {
    if (isCustom && current < total - 1) go(current + 1);
    else show('Time’s up for this question.', 'error');
  });

  const optionState = (letter: Option): OptionState => {
    const selected = a?.selected === letter;
    if (reveal) {
      if (reveal.correct_option === letter) return selected ? 'correct' : 'missed';
      return selected ? 'wrong' : 'idle';
    }
    if (selected) return 'selected';
    return q && S.struck[q.id]?.includes(letter) ? 'struck' : 'idle';
  };

  const opts: [Option, string][] = q
    ? [['A', q.option_a], ['B', q.option_b], ['C', q.option_c], ['D', q.option_d]]
    : [];

  const isLast = current >= total - 1;

  return (
    <Screen>
      {/* Top bar */}
      <View style={{ paddingHorizontal: space.md, paddingTop: space.md }}>
        <View style={styles.topBar}>
          <Pressable
            onPress={() => setExitOpen(true)}
            hitSlop={space.xs}
            accessibilityRole="button"
            accessibilityLabel="Exit test"
            style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1, minWidth: 44, minHeight: 44, justifyContent: 'center' })}
          >
            <X size={24} color={color('text/primary')} />
          </Pressable>
          <Text style={[type['type/body-m-medium'], { color: color('text/primary') }]}>
            {total > 0 ? `Question ${current + 1} of ${total}` : 'Loading…'}
          </Text>
          {left != null ? (
            <View
              accessible
              accessibilityRole="timer"
              accessibilityLabel={`Time left ${formatClock(left)}`}
              style={{
                backgroundColor: level === 'danger' ? color('semantic/danger') : level === 'warning' ? color('semantic/warning') : color('bg/sunken'),
                borderRadius: radius.pill, paddingHorizontal: space.sm, paddingVertical: 4, minWidth: 64, alignItems: 'center',
              }}
            >
              <Text style={[type['type/body-m-medium'], { color: level === 'normal' ? color('text/primary') : color('text/inverse') }]}>
                {formatClock(left)}
              </Text>
            </View>
          ) : elapsed != null ? (
            <View
              accessible
              accessibilityRole="timer"
              accessibilityLabel={`Time taken ${formatClock(elapsed)}`}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: color('bg/sunken'), borderRadius: radius.pill, paddingHorizontal: space.sm, paddingVertical: 4, minWidth: 64, justifyContent: 'center' }}
            >
              <Timer size={14} color={color('text/secondary')} />
              <Text style={[type['type/body-m-medium'], { color: color('text/primary') }]}>{formatClock(elapsed)}</Text>
            </View>
          ) : (
            <View style={{ width: 44 }} />
          )}
        </View>
        <View style={{ height: 3, backgroundColor: color('bg/sunken'), borderRadius: 2, marginTop: space.xs }}>
          <View style={{ width: `${total ? ((current + 1) / total) * 100 : 0}%`, height: 3, backgroundColor: color('accent/default'), borderRadius: 2 }} />
        </View>
      </View>

      {S.phase === 'loading' ? (
        <View style={{ flex: 1, paddingHorizontal: space.md, marginTop: space.xl }}>
          <SkeletonBlock height={120} radius={radius.lg} />
          <View style={{ gap: space.sm, marginTop: space.lg }}>
            {[0, 1, 2, 3].map((i) => <SkeletonBlock key={i} height={56} radius={radius.md} />)}
          </View>
        </View>
      ) : S.phase === 'error' || S.phase === 'expired' ? (
        <EmptyState
          icon={<WarningCircle size={32} color={color('semantic/danger')} weight="fill" />}
          title={S.error instanceof ApiError && ['already_submitted', 'already_solved'].includes(String(S.error.code)) ? 'Already solved' : 'Couldn’t load this test'}
          description={
            S.error instanceof ApiError && ['already_submitted', 'already_solved', 'not_started', 'late_entry_closed'].includes(String(S.error.code))
              ? S.error.message
              : S.error instanceof ApiError && S.error.status === 403
              ? 'This test needs an active subscription.'
              : 'Couldn’t load your questions. Check your connection and try again.'
          }
          action={<TextButton label="Retry" onPress={S.reload} />}
          style={{ flex: 1, justifyContent: 'center' }}
        />
      ) : !q ? (
        <EmptyState
          icon={<WarningCircle size={32} color={color('semantic/danger')} weight="fill" />}
          title="No questions available"
          description="This test doesn’t have any questions to show right now."
          action={<TextButton label="Retry" onPress={S.reload} />}
          style={{ flex: 1, justifyContent: 'center' }}
        />
      ) : (
        <>
          {sections.length > 1 ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, flexShrink: 0, marginTop: space.sm }} contentContainerStyle={{ paddingHorizontal: space.md, gap: space.xs }}>
              {sections.map((sec) => {
                const on = sec === currentSection;
                const done = ids.slice(sec.from, sec.to + 1).filter((qid) => answers[qid]?.selected).length;
                return (
                  <Pressable
                    key={sec.name + sec.from}
                    onPress={() => go(sec.from)}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: on }}
                    style={{ minHeight: 40, paddingHorizontal: space.md, borderRadius: radius.pill, justifyContent: 'center', backgroundColor: on ? color('accent/tint') : color('bg/surface'), borderWidth: 1, borderColor: on ? color('accent/default') : color('border/subtle') }}
                  >
                    <Text style={[type['type/caption'], { color: on ? color('accent/default') : color('text/secondary') }]}>{sec.name} · {done}/{sec.to - sec.from + 1}</Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          ) : null}
          <ScrollView
            ref={scrollRef}
            style={{ flex: 1 }}
            contentContainerStyle={{ paddingHorizontal: space.md, paddingTop: space.md, paddingBottom: space.xl }}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            {locked ? (
              <View style={[styles.banner, { backgroundColor: color('semantic/warning-tint'), borderRadius: radius.md, padding: space.md, marginBottom: space.md }]}>
                <Lock size={20} color={color('semantic/warning')} weight="fill" />
                <View style={{ flex: 1 }}>
                  <Text style={[type['type/body-m-medium'], { color: color('text/primary') }]}>This test is open on another device</Text>
                  <Text style={[type['type/caption'], { color: color('text/secondary') }]}>You can look around, but answers can only be changed from one device.</Text>
                </View>
                <SecondaryButton label="Continue here" onPress={doTakeover} loading={busyTakeover} />
              </View>
            ) : null}
            {tookOver && !locked ? (
              <Text style={[type['type/caption'], { color: color('text/tertiary'), marginBottom: space.sm }]}>Moved to this device.</Text>
            ) : null}
            {sync.pending > 0 && sync.status === 'retrying' ? (
              <ErrorBanner
                message={`${sync.pending} answer${sync.pending === 1 ? '' : 's'} not saved yet — retrying.`}
                onRetry={() => void sync.flushNow()}
                style={{ marginBottom: space.md }}
              />
            ) : null}

            {/* Question tools */}
            <View style={[styles.tools, { marginBottom: space.xs }]}>
              <Pressable
                onPress={() => S.toggleMark(q.id)}
                disabled={locked}
                accessibilityRole="button"
                accessibilityState={{ selected: !!a?.marked, disabled: locked }}
                accessibilityLabel={a?.marked ? 'Remove mark for review' : 'Mark for review'}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: space.xs, opacity: locked ? 0.4 : 1 }}
              >
                <FlagPennant size={20} weight={a?.marked ? 'fill' : 'regular'} color={a?.marked ? color('semantic/warning') : color('text/secondary')} />
                <Text style={[type['type/body-m'], { color: a?.marked ? color('semantic/warning') : color('text/secondary') }]}>
                  {a?.marked ? 'Marked for review' : 'Mark for review'}
                </Text>
              </Pressable>
              <View style={{ flex: 1 }} />
              {tutor && qLeft != null ? (
                <View accessible accessibilityLabel={`Time left on this question ${timerLabel(qLeft)}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginRight: space.xs }}>
                  <Timer size={16} color={qLeft <= 15 ? color('semantic/danger') : color('text/secondary')} />
                  <Text style={[type['type/body-m-medium'], { color: qLeft <= 15 ? color('semantic/danger') : color('text/secondary') }]}>{timerLabel(qLeft)}</Text>
                </View>
              ) : null}
              {checked ? (
                <Pressable
                  onPress={() => void shareQuestion(questionShareText({ text: plainText(q.question_text, q.content_format), a: plainText(q.option_a, q.content_format), b: plainText(q.option_b, q.content_format), c: plainText(q.option_c, q.content_format), d: plainText(q.option_d, q.content_format) }))}
                  hitSlop={space.xs}
                  accessibilityRole="button"
                  accessibilityLabel="Share this question"
                  style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1, minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' })}
                >
                  <ShareNetwork size={22} color={color('text/secondary')} />
                </Pressable>
              ) : null}
              <BookmarkButton questionId={q.id} />
              <Pressable
                onPress={() => setReportOpen(true)}
                hitSlop={space.xs}
                accessibilityRole="button"
                accessibilityLabel="Report a problem with this question"
                style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1, minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' })}
              >
                <FlagBanner size={22} color={color('text/secondary')} />
              </Pressable>
            </View>

            <View style={{ paddingVertical: space.xs }}>
              <Text style={[type['type/overline'], { color: color('text/tertiary'), marginBottom: space['2xs'] }]}>QUESTION {current + 1}</Text>
              {q.section ? <Text style={[type['type/overline'], { color: color('accent/default'), marginBottom: space.xs }]}>{q.section.toUpperCase()}</Text> : null}
            <RichContent value={q.question_text} format={q.content_format} media={media} variant="stem" />
            <QuestionTagRow tags={q.tags} questionId={q.id} />
            </View>

            <View style={{ gap: space.sm, marginTop: space.lg }} accessibilityRole="radiogroup">
              {opts.map(([letter, val]) => (
                <OptionCard
                  key={letter}
                  letter={letter}
                  value={val}
                  format={q.content_format}
                  media={media}
                  state={optionState(letter)}
                  disabled={locked || checked}
                  share={reveal?.option_shares?.[letter]}
                  onPress={() => S.select(q.id, letter)}
                  onLongPress={() => S.toggleStrike(q.id, letter)}
                  longPressLabel={S.struck[q.id]?.includes(letter) ? `Restore option ${letter}` : `Cross out option ${letter}`}
                />
              ))}
            </View>
            {current === 0 && !checked && !locked ? (
              <Text style={[type['type/caption'], { color: color('text/tertiary'), textAlign: 'center', marginTop: space.xs }]}>
                Tip: long-press an option to cross it out.
              </Text>
            ) : null}

            {a?.selected && !checked && !locked ? (
              <View style={{ marginTop: space.md, gap: space.xs }}>
                <Text style={[type['type/caption'], { color: color('text/secondary') }]}>How sure are you? (optional)</Text>
                <ChipGroup
                  single
                  options={CONFIDENCE}
                  selected={a.confidence ? [a.confidence] : []}
                  onToggle={(k) => S.setConfidence(q.id, a.confidence === k ? undefined : k)}
                />
              </View>
            ) : null}

            {a?.selected && !checked && !locked ? (
              <View style={{ alignItems: 'center', marginTop: space.sm }}>
                <TextButton label="Clear my response" onPress={() => S.clear(q.id)} />
              </View>
            ) : null}

            {tutor && !checked ? (
              <PrimaryButton
                label="Check answer"
                onPress={onReveal}
                loading={revealing}
                disabled={!a?.selected || locked}
                style={{ marginTop: space.lg }}
              />
            ) : null}

            {reveal ? (
              <View style={{ marginTop: space.lg, paddingTop: space.md, gap: space.xs, borderTopWidth: 0.5, borderTopColor: color('border/subtle') }}>
                <Text style={[type['type/body-m-medium'], { color: reveal.is_correct ? color('semantic/success') : color('semantic/danger') }]}>
                  {reveal.is_correct ? 'Correct' : `Incorrect — the answer is ${reveal.correct_option}`}
                </Text>
                {reveal.explanation ? (
                  <RichContent value={reveal.explanation} format={reveal.content_format} media={media} variant="explanation" />
                ) : (
                  <Text style={[type['type/body-m'], { color: color('text/tertiary') }]}>No explanation for this question.</Text>
                )}
                {reveal.percent_correct != null ? <Text style={[type['type/body-m-medium'], { color: color('accent/default') }]}>{reveal.percent_correct}% of the people got this right</Text> : null}
                <ReferencesBlock book={reveal.ref_book} edition={reveal.ref_edition} pages={reveal.ref_pages} />
              </View>
            ) : null}
          </ScrollView>

          <MediaPrefetcher ids={prefetchIds} media={media} />

          {/* Bottom bar */}
          <View
            style={[
              styles.bottomBar,
              {
                backgroundColor: color('bg/surface'), borderTopColor: color('border/subtle'), borderTopWidth: 1,
                paddingHorizontal: space.md, paddingTop: space.sm, paddingBottom: space.sm + insets.bottom,
              },
            ]}
          >
            {current > 0 ? <SecondaryButton label="Previous" onPress={() => go(current - 1)} /> : <View style={{ width: 100 }} />}
            <Pressable
              onPress={() => setPaletteOpen(true)}
              hitSlop={space.xs}
              accessibilityRole="button"
              accessibilityLabel={`Question palette. ${counts.answered} of ${counts.total} answered`}
              style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1, minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' })}
            >
              <GridFour size={26} color={color('text/primary')} />
            </Pressable>
            <PrimaryButton
              label={isLast ? 'Review & Submit' : isExam ? 'Save & Next' : 'Next'}
              onPress={() => (isLast ? setSubmitOpen(true) : go(current + 1))}
            />
          </View>

          {/* Palette */}
          <BottomSheet visible={paletteOpen} onClose={() => setPaletteOpen(false)} title="Question Palette">
            <View style={[styles.legendRow, { gap: space.md, rowGap: space.xs, flexWrap: 'wrap' }]}>
              <LegendSwatch label="Answered" kind="answered" />
              <LegendSwatch label="Not answered" kind={isExam ? 'not_answered' : 'not_visited'} />
              {isExam ? <LegendSwatch label="Not visited" kind="not_visited" /> : null}
              <LegendSwatch label="Marked for review" kind="marked" />
              <LegendSwatch label="Answered and marked" kind="answered_marked" />
            </View>
            <Text style={[type['type/caption'], { color: color('text/secondary'), marginTop: space.xs }]}>
              {counts.answered} answered · {counts.unanswered} not answered · {counts.marked} marked
            </Text>
            <View style={[styles.paletteGrid, { marginTop: space.md, gap: space.sm, paddingTop: 6, paddingRight: 6 }]}>
              {ids.map((qid, i) => {
                const st = paletteStatus(answers[qid]);
                const answered = st === 'answered' || st === 'answered_marked';
                const marked = st === 'marked' || st === 'answered_marked';
                const isCurrent = i === current;
                const ps = stateOf(qid, i);
                const kind: CellKind = answered && marked ? 'answered_marked' : marked ? 'marked' : answered ? 'answered' : isExam && ps === 'not_answered' ? 'not_answered' : 'not_visited';
                return (
                  <PaletteCell
                    key={qid}
                    n={i + 1}
                    kind={kind}
                    current={isCurrent}
                    onPress={() => { setPaletteOpen(false); go(i); }}
                    label={`Question ${i + 1}, ${answered ? 'answered' : 'not answered'}${marked ? ', marked for review' : ''}${isCurrent ? ', current' : ''}`}
                  />
                );
              })}
            </View>
            <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.lg }}>
              <SecondaryButton
                label="Next unanswered"
                disabled={counts.unanswered === 0}
                onPress={() => {
                  const n = nextUnanswered(ids, answers, current);
                  setPaletteOpen(false);
                  if (n >= 0) go(n);
                }}
              />
              <PrimaryButton label="Submit test" onPress={() => { setPaletteOpen(false); setSubmitOpen(true); }} />
              {!(attempt?.test?.delivery === 'live' && attempt?.official) ? (
                <TextButton label="Discard test" onPress={() => { setPaletteOpen(false); setDiscardOpen(true); }} />
              ) : null}
            </View>
          </BottomSheet>

          {/* Submit confirmation */}
          <BottomSheet visible={submitOpen} onClose={() => setSubmitOpen(false)} title={counts.unanswered === 0 ? 'All done — ready to submit?' : 'Ready to submit?'} dismissable={!submitting}>
            <View style={{ gap: space.xs }}>
              <Text style={[type['type/body-m'], { color: color('text/secondary') }]}>
                You answered {counts.answered} of {counts.total} questions.
                {counts.unanswered > 0 ? ` ${counts.unanswered} unanswered ${counts.unanswered === 1 ? 'question scores' : 'questions score'} zero — they’re not counted as wrong.` : ''}
              </Text>
              {counts.marked > 0 ? (
                <Text style={[type['type/body-m'], { color: color('semantic/warning') }]}>{counts.marked} still marked for review.</Text>
              ) : null}
              {submitError ? (
                <Text style={[type['type/body-m'], { color: color('semantic/danger') }]} accessibilityLiveRegion="polite">{submitError}</Text>
              ) : null}
            </View>
            <View style={{ gap: space.sm, marginTop: space.lg }}>
              <PrimaryButton label="Submit" onPress={() => void finish()} loading={submitting} />
              {submitError && sync.pending > 0 ? (
                <TextButton label={`Submit anyway (${sync.pending} unsaved answer${sync.pending === 1 ? '' : 's'} won’t count)`} onPress={() => void finish({ force: true })} />
              ) : null}
              <SecondaryButton label="Keep working" onPress={() => setSubmitOpen(false)} disabled={submitting} />
            </View>
          </BottomSheet>

          <ReportSheet
            visible={reportOpen}
            onClose={() => setReportOpen(false)}
            questionId={q.id}
            attemptId={attempt?.id}
            context={tutor && reveal ? 'tutor' : 'runtime'}
          />
        </>
      )}

      <BottomSheet visible={discardOpen} onClose={() => setDiscardOpen(false)} title="Discard this test?" dismissable={!discarding}>
        <Text style={[type['type/body-m'], { color: color('text/secondary') }]}>
          Your answers are thrown away and nothing is saved. You can start the test again from the beginning.
        </Text>
        <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.lg }}>
          <SecondaryButton
            label="Discard"
            loading={discarding}
            onPress={async () => {
              if (!attempt) return;
              setDiscarding(true);
              try {
                await discardAttempt(attempt.id);
                void queryClient.invalidateQueries({ queryKey: keys.attempts });
                setDiscardOpen(false);
                router.dismissTo(ROUTES.student.practice);
              } catch {
                setDiscarding(false);
                setDiscardOpen(false);
              }
            }}
          />
          <PrimaryButton label="Keep going" onPress={() => setDiscardOpen(false)} />
        </View>
      </BottomSheet>

      {/* Exit confirmation */}
      <BottomSheet visible={exitOpen} onClose={() => setExitOpen(false)} title="Exit test?">
        <Text style={[type['type/body-m'], { color: color('text/secondary') }]}>
          Your answers are saved — you can resume anytime. {attempt?.test?.module_type === 'custom' ? 'The Start screen will say Resume.' : 'Find it again in Practice.'}
          {left != null ? ' The clock keeps running while you’re away.' : ''}
        </Text>
        <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.lg }}>
          <SecondaryButton
            label="Exit"
            onPress={() => {
              void sync.flushNow();
              // Back in the middle of a custom module pauses it: the Start screen then reads Resume.
              if (attempt?.test?.module_type === 'custom' && attempt.test_id) router.dismissTo({ pathname: ROUTES.student.customStart, params: { id: attempt.test_id } });
              else router.dismissTo(ROUTES.student.practice);
            }}
          />
          <PrimaryButton label="Stay" onPress={() => setExitOpen(false)} />
        </View>
      </BottomSheet>
    </Screen>
  );
}

type CellKind = 'answered' | 'not_answered' | 'not_visited' | 'marked' | 'answered_marked';

/** One look per palette state (CR additions G6): Marked for review is a solid amber tile, never just an outline. */
function useCellStyle(kind: CellKind) {
  const { color } = useTheme();
  switch (kind) {
    case 'answered': return { bg: color('accent/default'), border: color('accent/default'), ink: color('accent/on-accent') };
    case 'answered_marked': return { bg: color('accent/default'), border: color('accent/default'), ink: color('accent/on-accent') };
    case 'marked': return { bg: color('semantic/warning'), border: color('semantic/warning'), ink: '#FFFFFF' };
    case 'not_answered': return { bg: color('semantic/danger-tint'), border: color('semantic/danger'), ink: color('semantic/danger') };
    default: return { bg: color('bg/sunken'), border: color('border/strong'), ink: color('text/secondary') };
  }
}

function FlagBadge({ size }: { size: number }) {
  const { color } = useTheme();
  return (
    <View style={{ position: 'absolute', top: -5, right: -5, width: size, height: size, borderRadius: size / 2, backgroundColor: color('semantic/warning'), borderWidth: 2, borderColor: color('bg/surface'), alignItems: 'center', justifyContent: 'center' }}>
      <FlagPennant size={size - 8} weight="fill" color="#FFFFFF" />
    </View>
  );
}

function PaletteCell({ n, kind, current, onPress, label }: { n: number; kind: CellKind; current: boolean; onPress: () => void; label: string }) {
  const { color, type } = useTheme();
  const st = useCellStyle(kind);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={{ width: 44, height: 44, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: st.bg, borderWidth: current ? 3 : 1.5, borderColor: current ? color('text/primary') : st.border }}
    >
      <Text style={[type['type/body-m-medium'], { color: st.ink, fontWeight: '700' }]}>{n}</Text>
      {kind === 'answered_marked' ? <FlagBadge size={18} /> : null}
    </Pressable>
  );
}

function LegendSwatch({ label, kind }: { label: string; kind: CellKind }) {
  const { color, type } = useTheme();
  const st = useCellStyle(kind);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <View style={{ width: 20, height: 20, borderRadius: 5, backgroundColor: st.bg, borderWidth: 1.5, borderColor: st.border }}>
        {kind === 'answered_marked' ? <FlagBadge size={14} /> : null}
      </View>
      <Text style={[type['type/caption'], { color: color('text/secondary') }]}>{label}</Text>
    </View>
  );
}


const styles = StyleSheet.create({
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  tools: { flexDirection: 'row', alignItems: 'center' },
  bottomBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  legendRow: { flexDirection: 'row', alignItems: 'center' },
  paletteGrid: { flexDirection: 'row', flexWrap: 'wrap' },
});
