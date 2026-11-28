import { useEffect, useState } from 'react';
import { useAuth } from '@/src/auth/AuthContext';
import { useCourses } from '@/src/queries/curriculum';
import { formatDate } from '@/src/format/date';
import { track } from '@/src/analytics/track';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { CheckCircle, Shield, WarningCircle } from 'phosphor-react-native';
import { EmptyState, PrimaryButton, SelectField, SkeletonBlock, TextButton, ScreenHeader, Screen } from '@/src/components';
import { useTheme } from '@/src/theme/ThemeProvider';
import { usePlans, type Plan } from '@/src/queries/subscriptions';
import { ROUTES } from '@/src/navigation/routes';
import { shadow } from '@/src/theme/elevation';

function Stagger({ delayMs, children }: { delayMs: number; children: React.ReactNode }) {
  const shown = useSharedValue(0);
  useEffect(() => {
    const t = setTimeout(() => {
      shown.value = withTiming(1, { duration: 300 });
    }, delayMs);
    return () => clearTimeout(t);
  }, [delayMs, shown]);
  const style = useAnimatedStyle(() => ({
    opacity: shown.value,
    transform: [{ translateY: (1 - shown.value) * 10 }],
  }));
  return <Animated.View style={style}>{children}</Animated.View>;
}


export default function SubscriptionPlansRoute() {
  const { color, type, space, radius } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const auth = useAuth();
  const courses = (useCourses().data ?? []).filter((c) => c.is_active);
  // The dropdown starts on the student's own course (CR-004 section 27); switching it changes the list at once.
  const [picked, setPicked] = useState<string | undefined>();
  const courseId = picked ?? auth.user?.selected_course_id ?? courses[0]?.id;
  const courseName = courses.find((c) => c.id === courseId)?.name ?? 'your course';
  const planQuery = usePlans(courseId);
  useEffect(() => {
    track('subscription.plans_viewed');
  }, []);
  const plans = planQuery.plans ?? [];
  const loading = planQuery.isPending;
  const loadError = planQuery.isError;
  const kycRequired = planQuery.kycRequired;
  const load = planQuery.refetch;

  const paid = plans.filter((p) => !p.isTrial);
  const bestValueId = paid.length > 1 ? paid.reduce((best, p) => {
    const costPerDay = p.price / (p.durationMonths * 30);
    const bestCostPerDay = best.price / (best.durationMonths * 30);
    return costPerDay < bestCostPerDay ? p : best;
  }, paid[0]).id : null;
  const isOwnCourse = courseId === auth.user?.selected_course_id;

  return (
    <Screen>
      <ScreenHeader title="Choose your plan" />
      <Text
        style={[
          type['type/body-m'],
          { color: color('text/secondary'), paddingHorizontal: space.md, marginTop: space['2xs'] },
        ]}
      >
        Full access to {courseName} Test Series, QBank and Video Classes.
      </Text>
      <View style={{ paddingHorizontal: space.md, marginTop: space.sm }}>
        <SelectField label="Course" value={courseId} options={courses.map((c) => ({ value: c.id, label: c.name }))} onChange={(v) => v && setPicked(v)} />
      </View>

      <ScrollView
        contentContainerStyle={{ paddingHorizontal: space.md, paddingTop: space.xl, paddingBottom: space['3xl'] + insets.bottom }}
        showsVerticalScrollIndicator={false}
      >
        {loading ? (
          <View style={{ gap: space.md }}>
            <SkeletonBlock height={220} radius={radius.lg} />
            <SkeletonBlock height={220} radius={radius.lg} />
          </View>
        ) : loadError ? (
          <EmptyState
            icon={<WarningCircle size={32} color={color('semantic/danger')} weight="fill" />}
            title="Couldn't load plans"
            description="Couldn’t load subscription plans. Check your connection and try again."
            action={<TextButton label="Retry" onPress={load} />}
          />
        ) : plans.length === 0 ? (
          <EmptyState icon={<WarningCircle size={32} color={color('text/tertiary')} />} title="No plans yet" description={`Plans for ${courseName} will appear here.`} />
        ) : (
          <View style={{ gap: space.md }}>
            {plans.map((p, i) => {
              if (p.isTrial) {
                const state = p.current ? 'active' : isOwnCourse ? 'ended' : 'later';
                return (
                  <Stagger key={p.id} delayMs={i * 80}>
                    <View style={[{ backgroundColor: color('bg/surface'), borderRadius: radius.lg, padding: space.lg, borderWidth: 2, borderColor: state === 'active' ? color('semantic/success') : color('border/subtle'), gap: space.xs }, shadow()]}>
                      <View style={styles.priceRow}>
                        <Text style={[type['type/h2'], { color: color('text/primary'), flex: 1 }]}>{p.name}</Text>
                        <View style={{ backgroundColor: state === 'active' ? color('semantic/success') : color('bg/sunken'), borderRadius: radius.pill, paddingHorizontal: space.sm, paddingVertical: 3 }}>
                          <Text style={[type['type/overline'], { color: state === 'active' ? color('text/inverse') : color('text/secondary') }]}>{state === 'active' ? 'ACTIVE' : state === 'ended' ? 'ENDED' : 'FREE'}</Text>
                        </View>
                      </View>
                      <Text style={[type['type/body-m'], { color: color('text/secondary') }]}>
                        {state === 'active' && p.endsOn ? `Ends on ${formatDate(p.endsOn)}` : state === 'ended' ? 'Your free days for this course are over. Choose a plan below to continue.' : `Starts by itself when you switch to ${courseName}.`}
                      </Text>
                      {state === 'active' ? (
                        <View style={[styles.currentTag, { borderRadius: radius.pill, borderColor: color('border/strong'), marginTop: space.sm, paddingVertical: space.sm }]}>
                          <Text style={[type['type/body-m-medium'], { color: color('text/secondary') }]}>Current Plan</Text>
                        </View>
                      ) : null}
                    </View>
                  </Stagger>
                );
              }
              const bestValue = p.id === bestValueId;
              return (
                <Stagger key={p.id} delayMs={i * 80}>
                  <View
                    style={[
                      { backgroundColor: color('bg/surface'), borderRadius: radius.lg, padding: space.lg },
                      shadow(),
                    ]}
                  >
                    {bestValue ? (
                      <View
                        style={[
                          styles.badge,
                          { backgroundColor: color('accent/default'), borderRadius: radius.pill, paddingHorizontal: space.sm, marginBottom: space.xs },
                        ]}
                      >
                        <Text style={[type['type/overline'], { color: color('accent/on-accent') }]}>
                          BEST VALUE
                        </Text>
                      </View>
                    ) : null}
                    <View style={styles.priceRow}>
                      <Text style={[type['type/h2'], { color: color('text/primary') }]}>{p.name}</Text>
                      <View style={{ alignItems: 'flex-end' }}>
                        <Text style={[type['type/numeral-display'], { color: color('text/primary'), fontSize: 28 }]}>
                          ₹{p.price.toLocaleString('en-IN')}
                        </Text>
                        <Text style={[type['type/caption'], { color: color('text/tertiary') }]}>
                          / {p.durationLabel}
                        </Text>
                      </View>
                    </View>

                    <View style={{ marginTop: space.md, gap: space.xs }}>
                      {p.benefits.map((b) => (
                        <View key={b} style={styles.benefitRow}>
                          <CheckCircle size={16} color={color('semantic/success')} weight="fill" />
                          <Text style={[type['type/body-m'], { color: color('text/primary'), marginLeft: space.xs }]}>
                            {b}
                          </Text>
                        </View>
                      ))}
                    </View>

                    {p.current ? (
                      <View
                        style={[
                          styles.currentTag,
                          { borderRadius: radius.pill, borderColor: color('border/strong'), marginTop: space.md, paddingVertical: space.sm },
                        ]}
                      >
                        <Text style={[type['type/body-m-medium'], { color: color('text/secondary') }]}>
                          Current Plan
                        </Text>
                      </View>
                    ) : (
                      <PrimaryButton
                        label="Choose plan"
                        onPress={() =>
                          router.push({ pathname: ROUTES.student.checkout, params: { planId: p.id } })
                        }
                        style={{ marginTop: space.md }}
                      />
                    )}
                  </View>
                </Stagger>
              );
            })}
          </View>
        )}

        {kycRequired ? (
          <View
            style={[
              styles.kycNote,
              { backgroundColor: color('accent/tint'), borderRadius: radius.md, padding: space.md, marginTop: space.lg },
            ]}
          >
            <Shield size={20} color={color('accent/default')} />
            <Text style={[type['type/body-m'], { color: color('text/primary'), flex: 1, marginLeft: space.sm }]}>
              Identity verification is required for paid access. You can complete this after checkout.
            </Text>
          </View>
        ) : null}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center' },
  badge: { alignSelf: 'flex-start', paddingVertical: 3 },
  priceRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' },
  benefitRow: { flexDirection: 'row', alignItems: 'center' },
  currentTag: { borderWidth: 1.5, alignItems: 'center' },
  kycNote: { flexDirection: 'row', alignItems: 'center' },
});
