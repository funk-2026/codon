import { Pressable, Text, TextInput, View } from 'react-native';
import { Trash } from 'phosphor-react-native';
import { SecondaryButton, TextButton, useToast } from '@/src/components';
import { useTheme } from '@/src/theme/ThemeProvider';
import { pickCsvText } from '@/src/csv/pickCsv';
import { CLOCK_RE, parseTimestampFile, type TimestampRow } from '@/src/csv/parse';

export const validTimestamps = (rows: TimestampRow[]) => rows.every((r) => CLOCK_RE.test(r.time.trim()) && r.label.trim().length > 0);

/**
 * Timestamps of one lecture (CR-004 section 22): typed row by row (time and label), or read from one CSV for this video
 * (Subject, Chapter, Topic, Timestamp; the Topic becomes the label). Uploading a CSV replaces the rows shown.
 */
export function TimestampsEditor({ rows, onChange }: { rows: TimestampRow[]; onChange: (rows: TimestampRow[]) => void }) {
  const { color, type, space, radius } = useTheme();
  const { show } = useToast();
  const set = (i: number, patch: Partial<TimestampRow>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const fromCsv = async () => {
    try {
      const f = await pickCsvText();
      if (!f) return;
      const r = parseTimestampFile(f.text);
      if (r.errors.length) {
        show(r.errors.slice(0, 3).join('\n'), 'error');
        return;
      }
      onChange(r.rows);
      show(`${r.rows.length} timestamps read. Save to keep them.`, 'success');
    } catch (e) {
      show(e instanceof Error ? e.message : 'Couldn’t read that file.', 'error');
    }
  };
  const input = { minHeight: 44, borderWidth: 1, borderColor: color('border/subtle'), borderRadius: radius.sm, paddingHorizontal: 8, color: color('text/primary') } as const;
  return (
    <View style={{ gap: space.xs }}>
      {rows.map((r, i) => {
        const bad = r.time.trim() !== '' && !CLOCK_RE.test(r.time.trim());
        return (
          <View key={i} style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
            <TextInput value={r.time} onChangeText={(v) => set(i, { time: v.replace(/[^0-9:]/g, '') })} placeholder="mm:ss" placeholderTextColor={color('text/tertiary')} keyboardType="numbers-and-punctuation"
              style={[type['type/body-m'], input, { width: 84, borderColor: bad ? color('semantic/danger') : color('border/subtle') }]} accessibilityLabel={`Time ${i + 1}`} />
            <TextInput value={r.label} onChangeText={(v) => set(i, { label: v })} placeholder="Label, e.g. Chambers of the heart" placeholderTextColor={color('text/tertiary')} maxLength={160}
              style={[type['type/body-m'], input, { flex: 1 }]} accessibilityLabel={`Label ${i + 1}`} />
            <Pressable onPress={() => onChange(rows.filter((_, j) => j !== i))} accessibilityRole="button" accessibilityLabel="Remove timestamp" style={{ width: 36, height: 44, alignItems: 'center', justifyContent: 'center' }}>
              <Trash size={18} color={color('semantic/danger')} />
            </Pressable>
          </View>
        );
      })}
      <TextButton label="+ Add timestamp" onPress={() => onChange([...rows, { time: '', label: '' }])} />
      <SecondaryButton label="Or upload a CSV for this video" onPress={fromCsv} />
      <Text style={[type['type/caption'], { color: color('text/tertiary') }]}>CSV headings: Subject, Chapter, Topic, Timestamp (mm:ss or hh:mm:ss). One file per video.</Text>
    </View>
  );
}
