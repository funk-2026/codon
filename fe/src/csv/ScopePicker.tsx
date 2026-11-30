import { Pressable, Text, View } from 'react-native';
import { Check } from 'phosphor-react-native';
import { SegmentedControl, SelectField } from '@/src/components';
import { useTheme } from '@/src/theme/ThemeProvider';
import { useCurriculum } from '@/src/queries/curriculum';
import type { ImportScope } from '@/src/api/teacher';

export type ScopeMode = 'all' | 'subjects' | 'chapters';
export type ScopeState = { mode: ScopeMode; subjectIds: string[]; subjectId?: string; chapterIds: string[] };
export const EMPTY_SCOPE: ScopeState = { mode: 'all', subjectIds: [], chapterIds: [] };

/** The scope the server expects, or null while the choice is incomplete. */
export function toImportScope(s: ScopeState): ImportScope | null {
  if (s.mode === 'all') return { all: true };
  if (s.mode === 'subjects') return s.subjectIds.length ? { subject_ids: s.subjectIds } : null;
  return s.chapterIds.length ? { chapter_ids: s.chapterIds } : null;
}

/** "All subjects", "3 subjects", "2 chapters of Biology". */
export function scopeLabel(s: ScopeState, names: { subjects: Record<string, string> }): string {
  if (s.mode === 'all') return 'All subjects';
  if (s.mode === 'subjects') return `${s.subjectIds.length} subject${s.subjectIds.length === 1 ? '' : 's'}`;
  return `${s.chapterIds.length} chapter${s.chapterIds.length === 1 ? '' : 's'}${s.subjectId ? ` of ${names.subjects[s.subjectId] ?? 'a subject'}` : ''}`;
}

/**
 * What one upload covers (CR6): every subject, several subjects, or one or more chapters of one subject, all in the
 * working course. One CSV then fills the whole scope; rows outside it are skipped and listed.
 */
export function ScopePicker({ value, onChange }: { value: ScopeState; onChange: (s: ScopeState) => void }) {
  const { color, type, space, radius } = useTheme();
  const cur = useCurriculum();
  const subjects = cur.data?.course.subjects ?? [];
  const chapters = subjects.find((s) => s.id === value.subjectId)?.chapters ?? [];
  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const box = (on: boolean, label: string, onPress: () => void, key: string) => (
    <Pressable key={key} onPress={onPress} accessibilityRole="checkbox" accessibilityState={{ checked: on }} style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
      <View style={{ width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: on ? color('accent/default') : color('border/strong'), backgroundColor: on ? color('accent/default') : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
        {on ? <Check size={14} color={color('accent/on-accent')} weight="bold" /> : null}
      </View>
      <Text style={[type['type/body-m'], { color: color('text/primary'), flex: 1 }]}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={{ backgroundColor: color('bg/surface'), borderRadius: radius.lg, padding: space.md, gap: space.sm }}>
      <Text style={[type['type/h3'], { color: color('text/primary') }]}>What this file covers</Text>
      <SegmentedControl
        options={[{ key: 'all' as const, label: 'All subjects' }, { key: 'subjects' as const, label: 'Subjects' }, { key: 'chapters' as const, label: 'Chapters' }]}
        value={value.mode}
        onChange={(mode) => onChange({ ...value, mode })}
      />
      {value.mode === 'all' ? (
        <Text style={[type['type/caption'], { color: color('text/secondary') }]}>Every row is filed by its Subject, Chapter and Topic.</Text>
      ) : value.mode === 'subjects' ? (
        <View>
          {box(subjects.length > 0 && value.subjectIds.length === subjects.length, 'Select all', () => onChange({ ...value, subjectIds: value.subjectIds.length === subjects.length ? [] : subjects.map((s) => s.id) }), 'all')}
          {subjects.map((s) => box(value.subjectIds.includes(s.id), s.name, () => onChange({ ...value, subjectIds: toggle(value.subjectIds, s.id) }), s.id))}
        </View>
      ) : (
        <View style={{ gap: space.xs }}>
          <SelectField label="Subject" value={value.subjectId} options={subjects.map((s) => ({ value: s.id, label: s.name }))} onChange={(v) => onChange({ ...value, subjectId: v, chapterIds: [] })} />
          {value.subjectId ? (
            <View>
              {box(chapters.length > 0 && value.chapterIds.length === chapters.length, 'All chapters of this subject', () => onChange({ ...value, chapterIds: value.chapterIds.length === chapters.length ? [] : chapters.map((c) => c.id) }), 'all')}
              {chapters.map((c) => box(value.chapterIds.includes(c.id), c.name, () => onChange({ ...value, chapterIds: toggle(value.chapterIds, c.id) }), c.id))}
            </View>
          ) : null}
        </View>
      )}
      <Text style={[type['type/caption'], { color: color('text/tertiary') }]}>Rows outside this choice, or not found in the course, are skipped and listed after the upload.</Text>
    </View>
  );
}
