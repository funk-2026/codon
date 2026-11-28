import { useEffect, useState } from 'react';
import { useAuth } from '@/src/auth/AuthContext';
import { Text, View } from 'react-native';
import { SelectField, useToast } from '@/src/components';
import { useTheme } from '@/src/theme/ThemeProvider';
import { useWorkingCourse } from './useWorkingCourse';

/**
 * "Working course" for admins and teachers (CR-004 note). One choice, never several: a teacher given one course sees
 * it fixed; admins and All Courses teachers pick from a dropdown and every list and upload follows.
 */
export function WorkingCourseBar({ hint }: { hint?: string }) {
  const { color, type, space, radius } = useTheme();
  const { show } = useToast();
  const { courseId, course, courses, locked, setCourse } = useWorkingCourse();
  const [busy, setBusy] = useState(false);
  // Pick up a course-access change the admin made since the app opened.
  const { refreshUser } = useAuth();
  useEffect(() => {
    void refreshUser();
    // once per mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (locked) {
    return (
      <View style={{ backgroundColor: color('accent/tint'), borderRadius: radius.md, padding: space.sm }}>
        <Text style={[type['type/caption'], { color: color('text/secondary') }]}>Your course</Text>
        <Text style={[type['type/body-m-medium'], { color: color('text/primary') }]}>{course?.name ?? '…'}</Text>
      </View>
    );
  }
  return (
    <View style={{ opacity: busy ? 0.6 : 1 }}>
      <SelectField
        label="Working course"
        value={courseId ?? undefined}
        options={courses.map((c) => ({ value: c.id, label: c.name }))}
        disabled={busy}
        onChange={async (v) => {
          if (!v || v === courseId) return;
          setBusy(true);
          try {
            await setCourse(v);
            show(`Working in ${courses.find((c) => c.id === v)?.name ?? 'that course'}`, 'success');
          } catch {
            show('Couldn’t change the course. Try again.', 'error');
          } finally {
            setBusy(false);
          }
        }}
      />
      {hint ? <Text style={[type['type/caption'], { color: color('text/tertiary'), marginTop: space['2xs'] }]}>{hint}</Text> : null}
    </View>
  );
}
