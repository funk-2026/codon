import { Text } from 'react-native';
import { useTheme } from '@/src/theme/ThemeProvider';

/** The PM's number in brackets beside a Schema subject, chapter or topic: questions expected in the exam. Hidden when not set. */
export function Expected({ value, size = 'body' }: { value?: number | null; size?: 'body' | 'title' }) {
  const { color, type } = useTheme();
  if (value === null || value === undefined) return null;
  return (
    <Text accessibilityLabel={`${value} questions expected`} style={[type[size === 'title' ? 'type/h3' : 'type/body-m-medium'], { color: color('accent/default') }]}>
      {` (${value})`}
    </Text>
  );
}

/** "Anatomy (12)" for screen readers and plain labels. */
export const withExpected = (name: string, value?: number | null) => (value === null || value === undefined ? name : `${name} (${value})`);
