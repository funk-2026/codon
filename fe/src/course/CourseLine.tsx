import { Text, View } from 'react-native';
import { GraduationCap } from 'phosphor-react-native';
import { useAuth } from '@/src/auth/AuthContext';
import { useTheme } from '@/src/theme/ThemeProvider';
import { useWorkingCourse } from './useWorkingCourse';

/**
 * The course a page works in, shown read-only. Pages no longer pick a course: new content always goes to the global
 * working course (chosen once on admin Home or the teacher Content tab), and existing content keeps its own course.
 * Pass `name` to show a fixed course (an item being edited).
 */
export function CourseLine({ name }: { name?: string | null }) {
  const { color, type, space, radius } = useTheme();
  const auth = useAuth();
  const working = useWorkingCourse();
  const shown = name ?? working.course?.name ?? '…';
  const fixed = !!name;
  const where = auth.status === 'authenticated' && auth.user.role === 'admin' ? 'admin Home' : 'the Content tab';
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, backgroundColor: color('accent/tint'), borderRadius: radius.md, paddingHorizontal: space.sm, paddingVertical: space.xs + 2 }}>
      <GraduationCap size={20} color={color('accent/default')} weight="fill" />
      <View style={{ flex: 1 }}>
        <Text style={[type['type/body-m-medium'], { color: color('text/primary') }]}>{shown}</Text>
        <Text style={[type['type/caption'], { color: color('text/secondary') }]}>
          {fixed ? 'This item’s course' : working.locked ? 'Your course' : `Working course · change it on ${where}`}
        </Text>
      </View>
    </View>
  );
}
