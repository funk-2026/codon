import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { CheckCircle, WarningCircle, X } from 'phosphor-react-native';
import { EmptyState, InputField, PrimaryButton, SkeletonBlock, TextButton, useToast, ScreenHeader, Screen } from '@/src/components';
import { useTheme } from '@/src/theme/ThemeProvider';
import { adminListSubscriptionPlans, createSubscriptionPlan, updateSubscriptionPlan } from '@/src/api/admin';
import type { SubscriptionPlan } from '@/src/api/profile';
import { listCourses } from '@/src/api/courses';
import type { Course } from '@/src/api/courses';
import { ROUTES } from '@/src/navigation/routes';
import { shadow } from '@/src/theme/elevation';
import { useQuery, useQueryClient } from '@tanstack/react-query';

export default function SubscriptionPlanEditRoute() {
  const { color, type, space, radius } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { show } = useToast();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const isEditing = !!id;


  const [name, setName] = useState('');
  const [days, setDays] = useState('');
  const [price, setPrice] = useState('');
  const [benefits, setBenefits] = useState<string[]>(['']);
  const [active, setActive] = useState(true);
  const [saving, setSaving] = useState(false);

  const queryClient = useQueryClient();
  const loadQuery = useQuery({
    queryKey: ['app-admin-subscription-plan-edit-tsx', id, isEditing],
    queryFn: async () => {
      const res = await listCourses();
      const courses = res.courses || [];
      if (!isEditing) return { courses, courseId: courses[0]?.id ?? '', plan: null as SubscriptionPlan | null };
      // Editing: start from the saved plan (it used to open blank).
      const plan = (await adminListSubscriptionPlans()).plans.find((p) => p.id === id) ?? null;
      return { courses, courseId: plan?.course_id ?? '', plan };
    },
  });
  const plan = loadQuery.data?.plan ?? null;
  const isTrial = !!plan?.is_trial;
  const [order, setOrder] = useState('');
  useEffect(() => {
    if (!plan) return;
    setName(plan.name);
    setDays(String(plan.duration_days));
    setPrice(String(plan.price_paise / 100));
    setBenefits(plan.benefits?.length ? plan.benefits : ['']);
    setActive(plan.is_active);
    setOrder(plan.order_index ? String(plan.order_index) : '');
  }, [plan]);
  const courses = loadQuery.data?.courses ?? [];
  const courseId = loadQuery.data?.courseId ?? '';
  const loading = loadQuery.isPending;
  const loadError = loadQuery.isError;
  const loadData = () => void loadQuery.refetch();
  const setCourseId = (u: typeof courseId | ((p: typeof courseId) => typeof courseId)) =>
    queryClient.setQueryData(['app-admin-subscription-plan-edit-tsx', id, isEditing], (old: any) => ({ ...(old ?? {}), courseId: typeof u === 'function' ? u(old?.courseId ?? '') : u }));



  const valid = name.trim().length > 0 && days.trim().length > 0 && (isTrial || price.trim().length > 0) && !!courseId && !loading
    && (!isTrial || (Number(days) >= 1 && Number(days) <= 60));

  const handleSave = () => {
    if (!valid || saving) return;
    setSaving(true);
    
    const payload = {
      name,
      course_id: courseId,
      duration_days: parseInt(days, 10),
      ...(isTrial ? {} : { price_paise: Math.round(parseFloat(price) * 100) }), // a float like 499.99 * 100 is 49998.99999, which must not reach the server
      currency: 'INR',
      benefits: benefits.filter((b) => b.trim().length > 0),
      is_active: active,
      ...(order.trim() ? { order_index: parseInt(order, 10) } : {}),
    };

    const req = isEditing ? updateSubscriptionPlan(id!, payload) : createSubscriptionPlan(payload);

    req
      .then(() => {
        show('Plan saved', 'success');
        router.replace({ pathname: ROUTES.admin.payments, params: { segment: 'plans' } });
      })
      .catch((e) => {
        show(e.message || 'Couldn’t save. Try again.', 'error');
      })
      .finally(() => setSaving(false));
  };

  const updateBenefit = (i: number, value: string) => {
    setBenefits((prev) => prev.map((b, bi) => (bi === i ? value : b)));
  };
  const removeBenefit = (i: number) => {
    setBenefits((prev) => prev.filter((_, bi) => bi !== i));
  };
  const addBenefit = () => setBenefits((prev) => [...prev, '']);

  const durationLabel = days.trim() ? `${days} days` : '— days';
  const priceLabel = price.trim() ? `₹${Number(price).toLocaleString('en-IN')}` : '₹—';
  const cleanBenefits = benefits.filter((b) => b.trim().length > 0);

  return (
    <Screen>
      <ScreenHeader title={isEditing ? 'Edit Plan' : 'New Plan'} />

      {loading ? (
        <View style={{ paddingHorizontal: space.md, marginTop: space.xl, gap: space.lg }}>
          <SkeletonBlock height={56} radius={radius.md} />
          <SkeletonBlock height={56} radius={radius.md} />
          <SkeletonBlock height={56} radius={radius.md} />
          <SkeletonBlock height={56} radius={radius.md} />
        </View>
      ) : loadError ? (
        <EmptyState
          icon={<WarningCircle size={32} color={color('semantic/danger')} weight="fill" />}
          title="Couldn't load plan data"
          description="Couldn’t load courses and plan details. Check your connection and try again."
          action={<TextButton label="Retry" onPress={loadData} />}
          style={{ flex: 1 }}
        />
      ) : (
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: space.md, paddingBottom: space['3xl'] + insets.bottom }}
        showsVerticalScrollIndicator={false}
      >
        <View style={{ marginTop: space.xl, gap: space.lg }}>
          <InputField
            label="Plan Name"
            value={name}
            onChangeText={setName}
            helperText="Shown to students, e.g. '3 Months' or 'NEET UG Pro — Annual.'"
          />

          <View>
            <Text style={[type['type/caption'], { color: color('text/secondary'), marginBottom: space.xs }]}>
              Course
            </Text>
            <View style={[styles.chipRow, { gap: space.xs }]}>
              {courses.map((c) => {
                const activeChip = courseId === c.id;
                return (
                  <Pressable
                    key={c.id}
                    onPress={() => setCourseId(c.id)}
                    style={[
                      styles.chip,
                      {
                        borderRadius: radius.pill,
                        paddingHorizontal: space.md,
                        backgroundColor: activeChip ? color('accent/tint') : color('bg/surface'),
                        borderWidth: 1,
                        borderColor: activeChip ? color('accent/default') : color('border/subtle'),
                      },
                    ]}
                  >
                    <Text
                      style={[type['type/body-m-medium'], { color: activeChip ? color('accent/default') : color('text/primary') }]}
                    >
                      {c.name}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={{ flexDirection: 'row', gap: space.md }}>
            <InputField
              label="Duration (days)"
              value={days}
              onChangeText={setDays}
              keyboardType="number-pad"
              containerStyle={{ flex: 1 }}
            />
            {isTrial ? null : (
              <InputField
                label="Price (₹)"
                value={price}
                onChangeText={setPrice}
                keyboardType="number-pad"
                containerStyle={{ flex: 1 }}
              />
            )}
          </View>
          {isTrial ? (
            <Text style={[type['type/caption'], { color: color('text/secondary') }]}>
              The free plan: every student of this course starts on it once, automatically, for this many days (1 to 60). Switch it off below to stop new free trials.
            </Text>
          ) : (
            <InputField label="Order on the payment page (1 = Plan A, 2 = Plan B…)" value={order} onChangeText={(v) => setOrder(v.replace(/[^0-9]/g, ''))} keyboardType="number-pad" />
          )}

          <View>
            <Text style={[type['type/caption'], { color: color('text/secondary') }]}>Benefits</Text>
            <Text style={[type['type/caption'], { color: color('text/tertiary'), marginTop: 2, marginBottom: space.sm }]}>
              One per line — shown as a checklist to students.
            </Text>
            <View style={{ gap: space.sm }}>
              {benefits.map((b, i) => (
                <View key={i} style={styles.benefitRow}>
                  <InputField
                    value={b}
                    onChangeText={(v) => updateBenefit(i, v)}
                    containerStyle={{ flex: 1 }}
                  />
                  <Pressable
                    onPress={() => removeBenefit(i)}
                    hitSlop={space.xs}
                    style={{ marginLeft: space.xs, padding: space['2xs'] }}
                  >
                    <X size={18} color={color('text/tertiary')} />
                  </Pressable>
                </View>
              ))}
            </View>
            <TextButton label="Add benefit" onPress={addBenefit} style={{ alignSelf: 'flex-start', marginTop: space.sm }} />
          </View>

          {isEditing ? (
            <Text style={[type['type/caption'], { color: color('text/tertiary') }]}>
              Changes to the price or length apply to new purchases. People already subscribed keep the dates they have.
            </Text>
          ) : null}

          <View style={styles.row}>
            <Text style={[type['type/body-l'], { color: color('text/primary'), flex: 1 }]}>Active</Text>
            <Switch
              value={active}
              onValueChange={setActive}
              trackColor={{ false: color('border/strong'), true: color('accent/default') }}
              thumbColor={color('bg/surface')}
            />
          </View>
        </View>

        <View style={{ marginTop: space.xl }}>
          <Text style={[type['type/overline'], { color: color('text/tertiary'), marginBottom: space.sm }]}>
            PREVIEW
          </Text>
          <View
            style={[
              { backgroundColor: color('bg/surface'), borderRadius: radius.lg, padding: space.lg },
              shadow(),
            ]}
          >
            <View style={styles.previewPriceRow}>
              <Text style={[type['type/h2'], { color: color('text/primary') }]}>{name || 'Plan Name'}</Text>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={[type['type/numeral-display'], { color: color('text/primary'), fontSize: 24 }]}>
                  {priceLabel}
                </Text>
                <Text style={[type['type/caption'], { color: color('text/tertiary') }]}>/ {durationLabel}</Text>
              </View>
            </View>
            <View style={{ marginTop: space.md, gap: space.xs }}>
              {(cleanBenefits.length > 0 ? cleanBenefits : ['Benefits will appear here']).map((b, i) => (
                <View key={i} style={styles.benefitPreviewRow}>
                  <CheckCircle size={16} color={color('semantic/success')} weight="fill" />
                  <Text style={[type['type/body-m'], { color: color('text/primary'), marginLeft: space.xs }]}>{b}</Text>
                </View>
              ))}
            </View>
          </View>
        </View>
      </ScrollView>
      )}

      {!loadError ? (
        <View style={{ paddingHorizontal: space.md, marginBottom: space.lg }}>
          <PrimaryButton label="Save plan" onPress={handleSave} disabled={!valid} loading={saving} />
        </View>
      ) : null}
    </Screen>
  );
}


const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap' },
  chip: { minHeight: 36, alignItems: 'center', justifyContent: 'center' },
  benefitRow: { flexDirection: 'row', alignItems: 'center' },
  row: { flexDirection: 'row', alignItems: 'center' },
  previewPriceRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' },
  benefitPreviewRow: { flexDirection: 'row', alignItems: 'center' },
});
