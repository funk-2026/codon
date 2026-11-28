import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { CaretDown, Check } from 'phosphor-react-native';
import { BottomSheet, useToast } from '@/src/components';
import { useTheme } from '@/src/theme/ThemeProvider';
import { useAuth } from '@/src/auth/AuthContext';
import { useCourses } from '@/src/queries/curriculum';
import { useMe } from '@/src/queries/profile';
import { updateMe } from '@/src/api/profile';
import { courseAccess, type CourseAccess } from './access';

export function AccessTag({ a }: { a: CourseAccess }) {
  const { color, type, radius } = useTheme();
  const tone = a.kind === 'paid' ? 'semantic/success' : a.kind === 'trial' ? 'accent/default' : 'text/tertiary';
  return (
    <View style={{ paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.pill, borderWidth: 1, borderColor: color(tone) }}>
      <Text style={[type['type/caption'], { color: color(tone), fontWeight: '600' }]}>{a.label}</Text>
    </View>
  );
}

/**
 * The student's course with its state as text (CR-004 section 1): Paid, Free trial or Free. No lock icon. Choosing
 * another course changes it everywhere at once (it is the same setting as Settings → Change course).
 */
export function StudentCoursePicker() {
  const { color, type, space, radius } = useTheme();
  const { show } = useToast();
  const qc = useQueryClient();
  const auth = useAuth();
  const me = useMe();
  const courses = (useCourses().data ?? []).filter((c) => c.is_active);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const subs = me.data?.active_subscriptions;
  const currentId = me.data?.user?.selected_course_id ?? auth.user?.selected_course_id ?? null;
  const current = courses.find((c) => c.id === currentId) ?? me.data?.user?.selected_course;

  const choose = async (id: string) => {
    setOpen(false);
    if (id === currentId) return;
    setBusy(true);
    try {
      await updateMe({ selected_course_id: id });
      await auth.refreshUser();
      await qc.invalidateQueries();
      show(`Your course is now ${courses.find((c) => c.id === id)?.name ?? 'changed'}`, 'success');
    } catch {
      show('Couldn’t change your course. Try again.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const access = current ? courseAccess(current.id, subs) : null;
  return (
    <View>
      <Text style={[type['type/caption'], { color: color('text/secondary'), marginBottom: space['2xs'] }]}>Current course</Text>
      <Pressable
        onPress={() => setOpen(true)}
        disabled={busy}
        accessibilityRole="button"
        accessibilityLabel={`Current course ${current?.name ?? 'not chosen'}${access ? `, ${access.label}` : ''}. Change course`}
        style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 48, backgroundColor: color('bg/sunken'), borderRadius: radius.sm, paddingHorizontal: space.sm, opacity: busy ? 0.6 : 1 }}
      >
        <Text style={[type['type/body-l'], { color: color('text/primary'), flex: 1 }]}>{current?.name ?? 'Choose your course'}</Text>
        {access ? <AccessTag a={access} /> : null}
        <CaretDown size={16} color={color('text/tertiary')} />
      </Pressable>
      {access?.kind === 'trial' && access.endsOn ? (
        <Text style={[type['type/caption'], { color: color('text/tertiary'), marginTop: space['2xs'] }]}>Free trial ends on {access.endsOn}.</Text>
      ) : access?.kind === 'free' ? (
        <Text style={[type['type/caption'], { color: color('text/tertiary'), marginTop: space['2xs'] }]}>Free: you can view this course; paid content needs a plan.</Text>
      ) : null}
      <BottomSheet visible={open} onClose={() => setOpen(false)} title="Choose your course">
        <View style={{ gap: space.xs, paddingBottom: space.lg }}>
          {courses.map((c) => {
            const a = courseAccess(c.id, subs);
            const on = c.id === currentId;
            return (
              <Pressable key={c.id} onPress={() => void choose(c.id)} accessibilityRole="radio" accessibilityState={{ selected: on }}
                style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 52, paddingHorizontal: space.sm, borderRadius: radius.md, backgroundColor: on ? color('accent/tint') : color('bg/surface') }}>
                <Text style={[type['type/body-l'], { color: color('text/primary'), flex: 1 }]}>{c.name}</Text>
                <AccessTag a={a} />
                {on ? <Check size={18} color={color('accent/default')} /> : <View style={{ width: 18 }} />}
              </Pressable>
            );
          })}
        </View>
      </BottomSheet>
    </View>
  );
}
