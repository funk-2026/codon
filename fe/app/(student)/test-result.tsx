import { useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import Svg, { Circle } from 'react-native-svg';
import { CaretLeft, CaretRight, Timer, WarningCircle } from 'phosphor-react-native';
import {
  BottomSheet, EmptyState, HeaderBand, PrimaryButton, SecondaryButton, SkeletonBlock, TextButton, useToast, Screen } from '@/src/components';
import { useTheme } from '@/src/theme/ThemeProvider';
import { useFlag } from '@/src/config/AppConfigContext';
import { getModule } from '@/src/modules/registry';
import { ApiError, newIdempotencyKey } from '@/src/api/client';
import { type AttemptBreakdown, type BreakdownRow, type ReviewScope, type StudentAttempt } from '@/src/api/attempts';
import { customFromAttempt } from '@/src/api/customTests';
import { ResultInsights } from '@/src/attempt/ResultInsights';
import { ShareResultSheet } from '@/src/attempt/ShareResultSheet';
import { useAuth } from '@/src/auth/AuthContext';
import { SubmitStarRating } from '@/src/social/RatingControl';
import { LeaderboardBlock } from '@/src/exam/LeaderboardBlock';
import { sortBreakdown } from '@/src/attempt/breakdown';
import { formatClock } from '@/src/attempt/logic';
import { track } from '@/src/analytics/track';
import { ROUTES } from '@/src/navigation/routes';
import { shadow } from '@/src/theme/elevation';
import { useAttemptResult } from '@/src/queries/attempts';
import { rankText } from '@/src/exam/logic';
import { QBankResult } from '@/src/qbank/QBankResult';
import { CustomResult } from '@/src/custom/CustomResult';
import { deleteCustomTest } from '@/src/api/customTests';
import { ConfirmDialog } from '@/src/components';
import { shortDate } from '@/src/qbank/logic';
import { formatDateTime } from '@/src/format/date';

function band(p: number): { color: 'semantic/success' | 'semantic/warning' | 'semantic/danger'; headline: string } {
  if (p >= 85) return { color: 'semantic/success', headline: 'Excellent work.' };
  if (p >= 60) return { color: 'semantic/success', headline: 'Solid attempt.' };
  if (p >= 35) return { color: 'semantic/warning', headline: 'Good effort — let’s review what to sharpen.' };
  return { color: 'semantic/danger', headline: 'This one’s a starting point, not a verdict.' };
}

const fmtScore = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0+$/, '').replace(/\.$/, ''));

export default function TestResultRoute() {
  const { color, type, space, radius } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { show } = useToast();
  const customEnabled = useFlag('custom_test.enabled');
  const { id, expired, fromHistory } = useLocalSearchParams<{ id: string; fromHistory?: string; expired?: string }>();

  const resultQuery = useAttemptResult(id, expired === '1');
  // Opened from a list: a plain back. Just finished: pop to the hub instead of pushing a copy of it.
  const leave = (tab: typeof ROUTES.student.tests | typeof ROUTES.student.practice) =>
    fromHistory === '1' && router.canGoBack() ? router.back() : router.dismissTo(tab);
  const loading = resultQuery.isPending;
  const loadError = resultQuery.isError;
  // Still retrying a not-yet-finalised result after a deadline.
  const notReady = resultQuery.isPending && resultQuery.failureCount > 0;
  const attempt: StudentAttempt | null = resultQuery.data?.attempt ?? null;
  const breakdown: AttemptBreakdown | null = resultQuery.data?.breakdown ?? null;
  const cohort = resultQuery.data?.cohort ?? null;
  const load = () => void resultQuery.refetch();
  const [mistakesOpen, setMistakesOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);
  const { user } = useAuth();
  const [include, setInclude] = useState<'wrong' | 'unattempted' | 'both'>('both');
  const [building, setBuilding] = useState(false);
  const idemKey = useRef(newIdempotencyKey());


  const hasMarks = attempt?.total_marks != null && attempt.total_marks > 0;
  const SCORE = attempt?.score ?? 0;
  const MAX = attempt?.total_marks ?? 0;
  const CORRECT = attempt?.correct_count ?? 0;
  const INCORRECT = attempt?.wrong_count ?? 0;
  const UNATTEMPTED = attempt?.unattempted_count ?? 0;
  // negative marking can push the score below zero — the ring never goes below empty
  const PERCENT = hasMarks ? Math.max(0, Math.min(100, Math.round((SCORE / MAX) * 100))) : 0;
  const b = band(hasMarks ? PERCENT : CORRECT + INCORRECT > 0 ? Math.round((CORRECT / (CORRECT + INCORRECT)) * 100) : 0);

  const module = getModule(attempt?.test?.module_type);
  const isCustom = attempt?.test?.module_type === 'custom';
  const canPractiseMistakes = customEnabled && INCORRECT + UNATTEMPTED > 0;

  const weakest = useMemo(() => {
    const rows = (breakdown?.subjects ?? []).filter((r) => r.attempted >= 3);
    if (rows.length < 2) return null;
    return [...rows].sort((x, y) => x.accuracy - y.accuracy)[0];
  }, [breakdown]);

  const practiseMistakes = async () => {
    if (!id) return;
    setBuilding(true);
    try {
      const res = await customFromAttempt(id, { include }, idemKey.current);
      track('custom.practise_mistakes', { include, count: res.test.total_questions });
      setMistakesOpen(false);
      idemKey.current = newIdempotencyKey();
      router.push({ pathname: ROUTES.student.testPreStart, params: { id: res.test.id } });
    } catch (e) {
      const msg =
        e instanceof ApiError && e.code === 'pool_too_small' ? 'Not enough questions left to build a test from these.'
        : e instanceof ApiError && e.code === 'quota_exceeded' ? 'You’ve reached today’s limit for custom tests.'
        : 'Couldn’t build your practice test. Try again.';
      show(msg, 'error');
    } finally {
      setBuilding(false);
    }
  };

  // Review Answers, optionally narrowed to one row of By subject / By chapter / By difficulty (CR additions G4).
  const openReview = (scope?: ReviewScope & { title?: string }) => {
    track('custom.review_opened', { custom: isCustom });
    router.push({ pathname: ROUTES.student.testReview, params: { id, ...(scope?.subject_id ? { subject_id: scope.subject_id } : {}), ...(scope?.chapter_id ? { chapter_id: scope.chapter_id } : {}), ...(scope?.difficulty ? { difficulty: scope.difficulty } : {}), ...(scope?.confidence?.length ? { confidence: scope.confidence.join(',') } : {}), ...(scope?.title ? { scope_title: scope.title } : {}) } });
  };

  const breadcrumb = attempt?.test?.subject?.name
    ? `${attempt.test.subject.name} › ${attempt.test.chapter?.name || 'General'}`
    : attempt?.test?.course?.name || module.label;

  if (loading || notReady) {
    return (
      <Screen>
        <View style={{ paddingHorizontal: space.md, marginTop: space['2xl'] }}>
          <View style={{ alignItems: 'center' }}>
            <SkeletonBlock width={120} height={120} radius={60} />
          </View>
          {notReady ? (
            <Text style={[type['type/body-m'], { color: color('text/secondary'), textAlign: 'center', marginTop: space.md }]}>Finalising your test…</Text>
          ) : null}
          <View style={[styles.row, { gap: space.xs, marginTop: space.xl }]}>
            {[0, 1, 2].map((i) => <SkeletonBlock key={i} height={72} radius={radius.md} style={{ flex: 1 }} />)}
          </View>
        </View>
      </Screen>
    );
  }

  if (resultQuery.data?.pending && attempt) {
    const at = resultQuery.data.results_at ? new Date(resultQuery.data.results_at) : null;
    return (
      <Screen>
        <EmptyState
          icon={<Timer size={36} color={color('accent/default')} />}
          title="Submitted. Results are not out yet"
          description={`${attempt.test?.title ?? 'Your test'} is a live event. Scores, ranks and answers open${at ? ` on ${formatDateTime(at)}` : ' later'}. We will notify you.`}
          action={<PrimaryButton label="Back to Tests" onPress={() => leave(ROUTES.student.tests)} />}
          style={{ flex: 1, justifyContent: 'center' }}
        />
      </Screen>
    );
  }

  if (loadError || !attempt) {
    return (
      <Screen>
        <EmptyState
          icon={<WarningCircle size={32} color={color('semantic/danger')} weight="fill" />}
          title="Couldn’t load your result"
          description="Couldn’t load this test result. Check your connection and try again."
          action={<TextButton label="Retry" onPress={load} />}
          style={{ flex: 1, justifyContent: 'center' }}
        />
      </Screen>
    );
  }

  // A custom module's result is the percentage only: no rank, percentile or leaderboard (those live in Challenges).
  const moduleCode = (attempt.test as { share_code?: string } | undefined)?.share_code;
  if (isCustom && moduleCode) {
    const total = CORRECT + INCORRECT + UNATTEMPTED;
    return (
      <Screen>
        <CustomResult
          title={attempt.test?.title ?? 'Custom module'}
          correct={CORRECT}
          total={total}
          percent={total > 0 ? Math.round((CORRECT * 100) / total) : 0}
          code={moduleCode}
          onReview={() => router.push({ pathname: ROUTES.student.testReview, params: { id } })}
          onDiscard={() => setDiscardOpen(true)}
          onBack={() => router.dismissTo({ pathname: ROUTES.student.customStart, params: { id: attempt.test_id } })}
        />
        <ConfirmDialog visible={discardOpen} title="Discard this module?" message="If you discard this custom module, you will not be able to attempt it again in the future." confirmLabel="Discard" cancelLabel="Keep it" tone="danger" onConfirm={() => void deleteCustomTest(attempt.test_id).then(() => router.dismissTo({ pathname: ROUTES.student.practice, params: { kind: 'custom' } })).catch(() => show('Couldn’t discard it. Try again.', 'error'))} onCancel={() => setDiscardOpen(false)} />
      </Screen>
    );
  }

  // A solved QBank module gets its own result: modules solved, peer comparison, the bar, REVIEW and the bookmarks count.
  const qb = resultQuery.data?.qbank;
  if (module.key === 'qbank' && attempt.test?.origin === 'authored' && qb) {
    return (
      <Screen>
        <QBankResult
          title={attempt.test?.chapter?.name ?? attempt.test?.title ?? 'QBank'}
          subject={attempt.test?.subject?.name}
          completedOn={attempt.submitted_at ? shortDate(attempt.submitted_at) : undefined}
          mcqs={CORRECT + INCORRECT + UNATTEMPTED}
          correct={CORRECT}
          wrong={INCORRECT}
          skipped={UNATTEMPTED}
          percent={PERCENT}
          betterThan={qb.better_than_pct}
          solved={qb.solved}
          total={qb.total}
          bookmarks={qb.bookmarks}
          onReview={() => router.push({ pathname: ROUTES.student.testReview, params: { id } })}
          onBack={() => leave(ROUTES.student.practice)}
          onBookmarks={() => router.push(ROUTES.student.bookmarks)}
        />
      </Screen>
    );
  }

  const R = 54;
  const CIRC = 2 * Math.PI * R;

  return (
    <View style={[styles.container, { backgroundColor: color('bg/canvas') }]}>
      <ScrollView contentContainerStyle={{ paddingBottom: space['3xl'] + insets.bottom }} showsVerticalScrollIndicator={false}>
        <HeaderBand>
          <Pressable
            onPress={() => leave(module.key === 'test_series' ? ROUTES.student.tests : ROUTES.student.practice)}
            hitSlop={space.xs}
            accessibilityRole="button"
            accessibilityLabel="Back"
            style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1, minWidth: 44, minHeight: 44, justifyContent: 'center' })}
          >
            <CaretLeft size={24} color={color('header/text')} />
          </Pressable>

          {/* Score hero */}
          <View style={{ alignItems: 'center', marginTop: space.xs }} accessible accessibilityLabel={`Score ${fmtScore(SCORE)}${hasMarks ? ` out of ${fmtScore(MAX)}, ${PERCENT} percent` : ''}`}>
            <View style={{ width: 120, height: 120, alignItems: 'center', justifyContent: 'center' }}>
              <Svg width={120} height={120} style={{ position: 'absolute' }}>
                <Circle cx={60} cy={60} r={R} stroke={color('bg/surface')} strokeWidth={8} fill="none" />
                {hasMarks ? (
                  <Circle
                    cx={60} cy={60} r={R} stroke={color(b.color)} strokeWidth={8} fill="none"
                    strokeDasharray={CIRC} strokeDashoffset={CIRC * (1 - PERCENT / 100)} strokeLinecap="round" rotation={-90} origin="60,60"
                  />
                ) : null}
              </Svg>
              <Text style={[type['type/numeral-display'], { color: color('header/text'), fontSize: hasMarks ? 30 : 36 }]}>
                {hasMarks ? `${fmtScore(SCORE)}/${fmtScore(MAX)}` : fmtScore(SCORE)}
              </Text>
              {hasMarks ? <Text style={[type['type/body-m'], { color: color('header/text-secondary') }]}>{PERCENT}%</Text> : null}
            </View>
            <Text style={[type['type/h3'], { color: color('header/text'), textAlign: 'center', marginTop: space.sm }]}>{b.headline}</Text>
            {/* The test name lives in the score block only (CR additions G4). */}
            <Text style={[type['type/body-m-medium'], { color: color('header/text'), textAlign: 'center', marginTop: space.xs }]} numberOfLines={2}>{attempt.test?.title || 'Test'}</Text>
            <Text style={[type['type/caption'], { color: color('header/text-secondary'), textAlign: 'center', marginTop: 2 }]}>
              {breadcrumb}
              {attempt.time_taken_seconds != null ? ` · ${formatClock(attempt.time_taken_seconds)} taken` : ''}
              {attempt.attempt_no && attempt.attempt_no > 1 ? ` · Attempt ${attempt.attempt_no}` : ''}
            </Text>
          </View>
        </HeaderBand>

        <View style={{ paddingHorizontal: space.md, marginTop: space.md }}>
        {expired === '1' || attempt.auto_submitted ? (
          <View style={{ backgroundColor: color('semantic/warning-tint'), borderRadius: radius.md, padding: space.md, flexDirection: 'row', gap: space.sm, alignItems: 'center' }}>
            <Timer size={20} weight="fill" color={color('semantic/warning')} />
            <Text style={[type['type/body-m'], { color: color('text/primary'), flex: 1 }]}>Time’s up — your answers so far were submitted automatically.</Text>
          </View>
        ) : null}

        {/* Counts */}
        <View style={[styles.row, { gap: space.xs, marginTop: space.md }]}>
          <BreakTile label="Correct" value={CORRECT} ink={color('semantic/success')} />
          <BreakTile label="Incorrect" value={INCORRECT} ink={color('semantic/danger')} />
          <BreakTile label="Unattempted" value={UNATTEMPTED} ink={color('text/secondary')} />
        </View>

        {/* 2. Leaderboard: your rank, then the top five, Expand more for the full list (CR additions G8) */}
        {module.key === 'test_series' && attempt.test_id ? (
          <LeaderboardBlock testId={attempt.test_id} cohort={cohort} />
        ) : cohort && !cohort.locked && cohort.rank != null ? (
          <View style={[{ backgroundColor: color('bg/surface'), borderRadius: radius.md, padding: space.md, marginTop: space.lg }, shadow()]} accessible>
            <Text style={[type['type/overline'], { color: color('text/tertiary') }]}>HOW YOU DID AMONG STUDENTS</Text>
            <Text style={[type['type/h2'], { color: color('text/primary'), marginTop: 2 }]}>{rankText({ rank: cohort.rank, total: cohort.total, estimated: cohort.estimated, top_percent: cohort.top_percent }).line}</Text>
          </View>
        ) : null}

        {/* 3. Focus area */}
        {weakest ? (
          <View style={{ backgroundColor: color('accent/tint'), borderRadius: radius.md, padding: space.md, marginTop: space.lg }}>
            <Text style={[type['type/body-m'], { color: color('text/primary') }]}>
              Focus area: <Text style={type['type/body-m-medium']}>{weakest.name}</Text> — {Math.round(weakest.accuracy * 100)}% accuracy ({weakest.correct}/{weakest.attempted}).
            </Text>
          </View>
        ) : null}

        {/* 4. The one Review Answers button */}
        <PrimaryButton label="Review Answers" onPress={() => openReview()} style={{ marginTop: space.lg }} />

        {/* 5–7. Highest first; tap a row to review just those questions */}
        <BreakdownSection title="By subject" rows={breakdown?.subjects} onOpen={(r) => openReview({ subject_id: r.id, title: r.name })} />
        <BreakdownSection title="By chapter" rows={breakdown?.chapters} limit={6} onOpen={(r) => openReview({ chapter_id: r.id, title: r.name })} />
        <BreakdownSection title="By difficulty" rows={breakdown?.difficulty} onOpen={(r) => openReview(r.name === 'unspecified' ? undefined : { difficulty: r.name, title: r.name })} />

        {/* 8. The rest: time analysis and Sure / Unsure / Guess (CR additions G3) */}
        {attempt.id ? (
          <ResultInsights
            attemptId={attempt.id}
            onOpenQuestion={(position) => router.push({ pathname: ROUTES.student.testReview, params: { id, position: String(position) } })}
            onOpenConfidence={(c, label) => openReview({ confidence: [c], title: label })}
          />
        ) : null}

        {/* 9–10. Stars, then Submit Review (authored tests only) */}
        {!isCustom && attempt.test_id ? (
          <View style={{ marginTop: space.xl }}>
            <SubmitStarRating itemType="test" itemId={attempt.test_id} value={(attempt.test as { my_rating?: number | null } | undefined)?.my_rating ?? null} label="How was this test?" />
          </View>
        ) : null}

        {/* 11–12. Detailed analysis, then Share result | Back to Tests */}
        <View style={{ marginTop: space.xl, gap: space.sm }}>
          {module.key === 'test_series' ? (
            <SecondaryButton label="Detailed analysis" onPress={() => router.push({ pathname: ROUTES.student.testAnalysis, params: { id } })} />
          ) : null}
          {canPractiseMistakes ? (
            <SecondaryButton label="Practice my mistakes" onPress={() => setMistakesOpen(true)} />
          ) : null}
          {module.canRetake && module.key !== 'test_series' ? (
            <SecondaryButton
              label={isCustom ? 'Retake these questions' : 'Retake test'}
              onPress={() => router.push({ pathname: ROUTES.student.testPreStart, params: { id: attempt.test_id } })}
            />
          ) : null}
          <View style={{ flexDirection: 'row', justifyContent: 'center', gap: space.lg }}>
            <TextButton label="Share result" onPress={() => setShareOpen(true)} />
            <TextButton label={module.key === 'test_series' ? 'Back to Tests' : 'Back to Practice'} onPress={() => leave(module.key === 'test_series' ? ROUTES.student.tests : ROUTES.student.practice)} />
          </View>
        </View>
        </View>
      </ScrollView>

      <ShareResultSheet
        visible={shareOpen}
        onClose={() => setShareOpen(false)}
        data={{
          firstName: user?.name?.split(' ')[0] || 'I',
          testTitle: attempt.test?.title ?? module.label,
          percent: hasMarks ? PERCENT : null,
          score: hasMarks ? `${SCORE}/${MAX}` : `${CORRECT}/${CORRECT + INCORRECT + UNATTEMPTED}`,
          correct: CORRECT,
          attempted: CORRECT + INCORRECT,
          rank: cohort && !cohort.locked && cohort.rank != null && !cohort.estimated ? `Rank ${cohort.rank} of ${cohort.total}` : undefined,
        }}
      />
      <BottomSheet visible={mistakesOpen} onClose={() => setMistakesOpen(false)} title="Practice my mistakes" dismissable={!building}>
        <Text style={[type['type/body-m'], { color: color('text/secondary') }]}>
          We’ll build a new private test from the questions you got wrong or skipped.
        </Text>
        <View style={{ gap: space.sm, marginTop: space.md }}>
          {([
            ['both', `Wrong + unattempted (${INCORRECT + UNATTEMPTED})`],
            ['wrong', `Only wrong (${INCORRECT})`],
            ['unattempted', `Only unattempted (${UNATTEMPTED})`],
          ] as const).map(([k, label]) => {
            const disabled = (k === 'wrong' && INCORRECT === 0) || (k === 'unattempted' && UNATTEMPTED === 0);
            const on = include === k;
            return (
              <Pressable
                key={k}
                disabled={disabled}
                onPress={() => setInclude(k)}
                accessibilityRole="radio"
                accessibilityState={{ selected: on, disabled }}
                style={{
                  padding: space.md, minHeight: 48, borderRadius: radius.md, borderWidth: on ? 2 : 1.5, opacity: disabled ? 0.4 : 1,
                  borderColor: on ? color('accent/default') : color('border/subtle'), backgroundColor: on ? color('accent/tint') : color('bg/surface'),
                }}
              >
                <Text style={[type['type/body-m'], { color: color('text/primary') }]}>{label}</Text>
              </Pressable>
            );
          })}
        </View>
        <PrimaryButton label="Build test" onPress={practiseMistakes} loading={building} style={{ marginTop: space.lg }} />
      </BottomSheet>
    </View>
  );
}

function BreakdownSection({ title, rows, limit, onOpen }: { title: string; rows?: BreakdownRow[]; limit?: number; onOpen: (r: BreakdownRow) => void }) {
  const { color, type, space, radius } = useTheme();
  const [all, setAll] = useState(false);
  if (!rows || rows.length === 0) return null;
  // Highest percentage first, lowest last; rows with nothing attempted go to the end (CR additions G4).
  const sorted = sortBreakdown(rows);
  const shown = limit && !all ? sorted.slice(0, limit) : sorted;
  return (
    <View style={{ marginTop: space.lg }}>
      <Text style={[type['type/overline'], { color: color('text/tertiary'), marginBottom: space.sm }]}>{title.toUpperCase()}</Text>
      <View style={{ backgroundColor: color('bg/surface'), borderRadius: radius.md, overflow: 'hidden' }}>
        {shown.map((r, i) => {
          const pct = Math.round(r.accuracy * 100);
          const ink = r.attempted === 0 ? color('text/tertiary') : pct >= 70 ? color('semantic/success') : pct >= 40 ? color('semantic/warning') : color('semantic/danger');
          return (
            <Pressable
              key={`${r.id ?? r.name}`}
              onPress={() => onOpen(r)}
              accessibilityRole="button"
              accessibilityLabel={`${r.name}: ${r.correct} of ${r.attempted} attempted correct, ${r.total} questions. Review these questions`}
              style={({ pressed }) => ({ padding: space.md, borderTopWidth: i === 0 ? 0 : 1, borderTopColor: color('border/subtle'), backgroundColor: pressed ? color('bg/sunken') : 'transparent' })}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
                <Text style={[type['type/body-m'], { color: color('text/primary'), flex: 1 }]} numberOfLines={1}>{r.name}</Text>
                <Text style={[type['type/body-m-medium'], { color: ink }]}>{r.attempted === 0 ? '—' : `${pct}%`}</Text>
                <CaretRight size={14} color={color('text/tertiary')} weight="bold" />
              </View>
              <View style={{ height: 6, borderRadius: 3, backgroundColor: color('bg/sunken'), marginTop: 6 }}>
                <View style={{ width: `${r.attempted === 0 ? 0 : pct}%`, height: 6, borderRadius: 3, backgroundColor: ink }} />
              </View>
              <Text style={[type['type/caption'], { color: color('text/tertiary'), marginTop: 4 }]}>
                {r.correct} correct · {r.wrong} wrong · {r.total - r.attempted} skipped
              </Text>
            </Pressable>
          );
        })}
        {limit && sorted.length > limit ? (
          <Pressable onPress={() => setAll((v) => !v)} accessibilityRole="button" style={{ minHeight: 44, alignItems: 'center', justifyContent: 'center', borderTopWidth: 1, borderTopColor: color('border/subtle') }}>
            <Text style={[type['type/body-m-medium'], { color: color('accent/default') }]}>{all ? 'Show less' : `Show all ${sorted.length}`}</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

function BreakTile({ label, value, ink }: { label: string; value: number | string; ink: string }) {
  const { color, type, radius } = useTheme();
  return (
    <View accessible accessibilityLabel={`${label}: ${value}`} style={{ flex: 1, backgroundColor: color('bg/surface'), borderRadius: radius.md, padding: 12, alignItems: 'center' }}>
      <Text style={[type['type/h2'], { color: ink }]}>{value}</Text>
      <Text style={[type['type/caption'], { color: color('text/secondary'), marginTop: 2 }]}>{label}</Text>
    </View>
  );
}


const styles = StyleSheet.create({
  container: { flex: 1 },
  row: { flexDirection: 'row' },
});
