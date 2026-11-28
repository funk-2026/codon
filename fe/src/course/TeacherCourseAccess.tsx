import { useState } from 'react';
import { Text, View } from 'react-native';
import { SelectField, useToast } from '@/src/components';
import { useTheme } from '@/src/theme/ThemeProvider';
import { useCourses } from '@/src/queries/curriculum';
import { setTeacherCourse } from '@/src/api/structure';

const ALL = '__all__';

/**
 * Admin: which course a teacher works in (CR-004 note). One course or All Courses; never several. A one-course teacher
 * sees only that course everywhere; an All Courses teacher picks the working course from a dropdown.
 */
export function TeacherCourseAccess({ userId, value, onChanged }: { userId: string; value: string | null; onChanged: () => void }) {
  const { color, type } = useTheme();
  const { show } = useToast();
  const courses = (useCourses().data ?? []).filter((c) => c.is_active);
  const [busy, setBusy] = useState(false);
  return (
    <View style={{ opacity: busy ? 0.6 : 1 }}>
      <SelectField
        label="Course access"
        value={value ?? ALL}
        options={[{ value: ALL, label: 'All Courses', hint: 'Picks the working course from a dropdown' }, ...courses.map((c) => ({ value: c.id, label: c.name, hint: `Sees only ${c.name}` }))]}
        disabled={busy}
        onChange={async (v) => {
          if (!v || v === (value ?? ALL)) return;
          setBusy(true);
          try {
            await setTeacherCourse(userId, v === ALL ? null : v);
            onChanged();
            show(v === ALL ? 'They can now work in all courses' : `They now work only in ${courses.find((c) => c.id === v)?.name}`, 'success');
          } catch {
            show('Couldn’t change their course access.', 'error');
          } finally {
            setBusy(false);
          }
        }}
      />
      <Text style={[type['type/caption'], { color: color('text/tertiary'), marginTop: 4 }]}>One course or All Courses. The change applies the next time their app refreshes.</Text>
    </View>
  );
}
