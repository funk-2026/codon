import { useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, ArrowsDownUp, CaretDown, CaretRight, Eye, Image as ImageIcon, PencilSimple, Plus, Trash, WarningCircle } from 'phosphor-react-native';
import { IconSheet, type IconTarget } from '@/src/structure/IconSheet';
import { RoundIcon } from '@/src/structure/RoundIcon';
import { BottomSheet, EmptyState, InputField, PrimaryButton, Screen, ScreenHeader, SecondaryButton, SkeletonBlock, TextButton, useToast } from '@/src/components';
import { useTheme } from '@/src/theme/ThemeProvider';
import { shadow } from '@/src/theme/elevation';
import { listCourses, getCurriculum } from '@/src/api/courses';
import { createChapter, createSubject, updateChapter, updateSubject } from '@/src/api/admin';
import { createCourse } from '@/src/api/adminOps';
import { moveNode, renameTopic, type NodeKind } from '@/src/api/structure';
import { useWorkingCourse } from '@/src/course/useWorkingCourse';
import { CourseLine } from '@/src/course/CourseLine';
import { ROUTES } from '@/src/navigation/routes';
import { ActionsSheet, ContentSwitchesSheet, DeleteNodeDialog, EditNodeSheet, MoreButton, ReorderButtons, swapped, type EditTarget } from '@/src/structure/NodeSheets';
import { SWITCH_LABEL } from '@/src/api/structure';
import type { ContentSwitch } from '@/src/api/courses';

/**
 * Course Structure (CR-004 sections 14, 15, 20, 21): every course's subjects and chapters, each with Edit (name and
 * the number in brackets) and Delete behind its ⋯ menu, and a Reorder mode with big arrows. The order set here is the
 * order on every student screen. Delete always needs the name typed. Opening a chapter shows everything under it.
 */
export default function CourseStructureRoute() {
  const { color, type, space, radius } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { show } = useToast();
  const qc = useQueryClient();
  const working = useWorkingCourse();
  const courses = useQuery({ queryKey: ['courses'], queryFn: listCourses, select: (r) => r.courses, staleTime: 10 * 60_000 });
  // The global working course (chosen on admin Home); this page doesn't pick its own.
  const courseId = working.courseId;
  const key = ['admin', 'curriculum', courseId];
  const curriculum = useQuery({ queryKey: key, queryFn: () => getCurriculum(courseId as string), enabled: !!courseId });
  const subjects = curriculum.data?.course.subjects ?? [];
  const [openSubject, setOpenSubject] = useState<string | null>(null);
  const [adding, setAdding] = useState<{ kind: 'course' | 'subject' | 'chapter'; parent?: string; parentName?: string } | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState<EditTarget | null>(null);
  const [removing, setRemoving] = useState<EditTarget | null>(null);
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['admin', 'curriculum'] }); void qc.invalidateQueries({ queryKey: ['curriculum'] }); void qc.invalidateQueries({ queryKey: ['schema'] }); };

  const add = async () => {
    if (!adding || !name.trim()) return;
    setBusy(true);
    try {
      if (adding.kind === 'course') {
        const c = await createCourse(name.trim());
        await qc.invalidateQueries({ queryKey: ['courses'] });
        await working.setCourse(c.id); // a new course becomes the working course
      } else if (adding.kind === 'subject') await createSubject(courseId as string, name.trim(), '');
      else await createChapter(adding.parent as string, name.trim(), '');
      refresh();
      show(`${adding.kind[0].toUpperCase()}${adding.kind.slice(1)} added`, 'success');
      setAdding(null);
      setName('');
    } catch (e) {
      show(e instanceof Error && e.message ? e.message : 'Couldn’t add it. Try again.', 'error');
    } finally {
      setBusy(false);
    }
  };
  // Reorder: swap on screen at once, send the moves one after another, reload once they are all done.
  const queue = useRef(Promise.resolve());
  const pending = useRef(0);
  const move = (kind: NodeKind, id: string, dir: 'up' | 'down', subjectId?: string) => {
    qc.setQueryData(key, (old: typeof curriculum.data) => {
      if (!old) return old;
      const subs = old.course.subjects ?? [];
      const next = kind === 'subject' ? swapped(subs, id, dir) : subs.map((x) => (x.id === subjectId ? { ...x, chapters: swapped(x.chapters ?? [], id, dir) } : x));
      return { ...old, course: { ...old.course, subjects: next } };
    });
    pending.current += 1;
    queue.current = queue.current
      .then(() => moveNode(kind, id, dir).then(() => undefined))
      .catch(() => show('Couldn’t move it. The list was reloaded.', 'error'))
      .finally(() => { pending.current -= 1; if (pending.current === 0) refresh(); });
  };
  const renameNode = (t: EditTarget, n: string) =>
    t.kind === 'subject' ? updateSubject(t.id, { name: n }) : t.kind === 'chapter' ? updateChapter(t.id, { name: n }) : renameTopic(t.id, n);
  const [reorder, setReorder] = useState(false);
  type MenuNode = { id: string; name: string; expected?: number | null; hidden_types?: ContentSwitch[]; icon_media_id?: string | null };
  const [iconFor, setIconFor] = useState<IconTarget | null>(null);
  const iconOf = (id?: string | null) => (id ? curriculum.data?.media?.[id] ?? null : null);
  const [menu, setMenu] = useState<{ kind: NodeKind; node: MenuNode; first: boolean; last: boolean; subjectId?: string } | null>(null);
  const [switching, setSwitching] = useState<{ kind: 'subject' | 'chapter'; id: string; name: string; hidden: ContentSwitch[]; subjectHidden?: ContentSwitch[]; subjectName?: string } | null>(null);
  const hiddenLine = (h?: ContentSwitch[]) => (h && h.length ? `Hidden from students: ${h.map((t) => SWITCH_LABEL[t]).join(', ')}` : '');

  const controls = (kind: NodeKind, node: MenuNode, first: boolean, last: boolean, subjectId?: string) =>
    reorder
      ? <ReorderButtons name={node.name} first={first} last={last} onMove={(dir) => move(kind, node.id, dir, subjectId)} />
      : <MoreButton label={`More for ${node.name}`} onPress={() => setMenu({ kind, node, first, last, subjectId })} />;
  const bracket = (n?: number | null) => (n == null ? '' : ` (${n})`);

  return (
    <Screen>
      <ScreenHeader
        title="Course Structure"
        right={
          <Pressable onPress={() => { setName(''); setAdding({ kind: 'subject' }); }} disabled={!courseId || reorder} accessibilityRole="button" accessibilityLabel="Add a subject" style={{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
            <Plus size={26} weight="bold" color={color('accent/default')} />
          </Pressable>
        }
      />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.md, paddingTop: space.sm, paddingBottom: space['3xl'] + insets.bottom, gap: space.xs }} showsVerticalScrollIndicator={false}>
        {!reorder ? (
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <View style={{ flex: 1 }}><SecondaryButton label="Import CSV" onPress={() => router.push(ROUTES.admin.structureImport)} /></View>
            <View style={{ flex: 1 }}><SecondaryButton label="New course" onPress={() => { setName(''); setAdding({ kind: 'course' }); }} /></View>
          </View>
        ) : null}
        <CourseLine />
        <Pressable
          onPress={() => setReorder((r) => !r)}
          disabled={subjects.length === 0}
          accessibilityRole="switch"
          accessibilityState={{ checked: reorder }}
          style={({ pressed }) => ({ minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.md, borderRadius: radius.md,
            backgroundColor: reorder ? color('accent/default') : color('accent/tint'), opacity: pressed ? 0.9 : 1 })}
        >
          <ArrowsDownUp size={22} color={reorder ? color('accent/on-accent') : color('accent/default')} weight="bold" />
          <View style={{ flex: 1 }}>
            <Text style={[type['type/body-m-medium'], { color: reorder ? color('accent/on-accent') : color('accent/default') }]}>{reorder ? 'Done reordering' : 'Reorder'}</Text>
            <Text style={[type['type/caption'], { color: reorder ? color('accent/on-accent') : color('text/secondary') }]}>
              {reorder ? 'Tap the arrows. Open a subject to reorder its chapters.' : 'Set the order students see on every screen'}
            </Text>
          </View>
        </Pressable>
        {!reorder ? <Text style={[type['type/caption'], { color: color('text/tertiary') }]}>Tap ⋯ to edit or delete. A number in brackets is the questions expected in the exam (Schema).</Text> : null}

        {courses.isPending || curriculum.isPending ? (
          [0, 1, 2].map((i) => <SkeletonBlock key={i} height={64} radius={radius.md} />)
        ) : courses.isError || curriculum.isError ? (
          <EmptyState icon={<WarningCircle size={32} color={color('semantic/danger')} weight="fill" />} title="Couldn’t load the course" description="Check your connection and try again."
            action={<TextButton label="Retry" onPress={() => { void courses.refetch(); void curriculum.refetch(); }} />} />
        ) : subjects.length === 0 ? (
          <EmptyState title="No subjects yet" description="Add the first subject with the + button, or import a CSV." />
        ) : (
          subjects.map((s, si) => {
            const expanded = openSubject === s.id;
            const chapters = s.chapters ?? [];
            return (
              <View key={s.id} style={[{ backgroundColor: color('bg/surface'), borderRadius: radius.md, overflow: 'hidden' }, shadow()]}>
                <View style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: space.sm }}>
                  <Pressable onPress={() => setOpenSubject(expanded ? null : s.id)} accessibilityRole="button" accessibilityState={{ expanded }} style={{ flex: 1, minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
                    {expanded ? <CaretDown size={16} color={color('text/tertiary')} /> : <CaretRight size={16} color={color('text/tertiary')} />}
                    <RoundIcon media={iconOf(s.icon_media_id)} name={s.name} size={36} />
                    <View style={{ flex: 1 }}>
                      <Text style={[type['type/h3'], { color: color('text/primary') }]} numberOfLines={2}>{s.name}{bracket(s.expected)}</Text>
                      <Text style={[type['type/caption'], { color: color('text/tertiary') }]}>{chapters.length} chapter{chapters.length === 1 ? '' : 's'}</Text>
                      {hiddenLine(s.hidden_types) ? <Text style={[type['type/caption'], { color: color('semantic/warning') }]}>{hiddenLine(s.hidden_types)}</Text> : null}
                    </View>
                  </Pressable>
                  {controls('subject', s, si === 0, si === subjects.length - 1)}
                </View>
                {expanded ? (
                  <View style={{ borderTopWidth: 1, borderTopColor: color('border/subtle') }}>
                    {chapters.map((c, ci) => (
                      <View key={c.id} style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: space.lg, borderBottomWidth: 1, borderBottomColor: color('border/subtle') }}>
                        <Pressable
                          disabled={reorder}
                          onPress={() => router.push({ pathname: ROUTES.admin.chapterStructure, params: { id: c.id, path: `${curriculum.data?.course.name ?? ''} › ${s.name} › ${c.name}` } })}
                          accessibilityRole="button"
                          accessibilityLabel={`Open ${c.name}`}
                          style={{ flex: 1, minHeight: 52, justifyContent: 'center' }}
                        >
                          <Text style={[type['type/body-m-medium'], { color: color('text/primary') }]} numberOfLines={2}>{c.name}{bracket(c.expected)}</Text>
                          <Text style={[type['type/caption'], { color: color('text/tertiary') }]}>
                            {(c.topics ?? []).length} topics · {c.content_count ?? 0} videos · {c.test_count ?? 0} tests
                          </Text>
                          {hiddenLine(c.hidden_types) ? <Text style={[type['type/caption'], { color: color('semantic/warning') }]}>{hiddenLine(c.hidden_types)}</Text> : null}
                        </Pressable>
                        {controls('chapter', c, ci === 0, ci === chapters.length - 1, s.id)}
                      </View>
                    ))}
                    {!reorder ? (
                      <Pressable onPress={() => { setName(''); setAdding({ kind: 'chapter', parent: s.id, parentName: s.name }); }} accessibilityRole="button" style={{ padding: space.sm, minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
                        <Plus size={18} color={color('accent/default')} weight="bold" />
                        <Text style={[type['type/body-m-medium'], { color: color('accent/default') }]}>Add a chapter</Text>
                      </Pressable>
                    ) : null}
                  </View>
                ) : null}
              </View>
            );
          })
        )}
      </ScrollView>

      <BottomSheet visible={!!adding} onClose={() => setAdding(null)} title={adding?.kind === 'course' ? 'New course' : adding?.kind === 'subject' ? 'Add a subject' : `Add a chapter to ${adding?.parentName ?? ''}`} dismissable={!busy}>
        <View style={{ gap: space.md, paddingHorizontal: space.lg, paddingTop: space.sm, paddingBottom: space.lg }}>
          <InputField label="Name" value={name} onChangeText={setName} maxLength={120} />
          <PrimaryButton label="Add" onPress={add} loading={busy} disabled={!name.trim()} />
        </View>
      </BottomSheet>
      <ActionsSheet
        title={menu ? `${menu.kind[0].toUpperCase()}${menu.kind.slice(1)}: ${menu.node.name}` : null}
        onClose={() => setMenu(null)}
        actions={menu ? [
          { key: 'edit', label: 'Edit name and number', icon: PencilSimple, onPress: () => setEdit({ kind: menu.kind, id: menu.node.id, name: menu.node.name, expected: menu.node.expected }) },
          ...(menu.kind !== 'topic' ? [{ key: 'icon', label: 'Upload icon…', icon: ImageIcon, onPress: () => setIconFor({ kind: menu.kind as 'subject' | 'chapter', id: menu.node.id, name: menu.node.name, icon: iconOf(menu.node.icon_media_id) }) }] : []),
          ...(menu.kind !== 'topic' ? [{ key: 'show', label: 'Show to students…', icon: Eye, onPress: () => {
            const sub = menu.kind === 'chapter' ? subjects.find((x) => x.id === menu.subjectId) : undefined;
            setSwitching({ kind: menu.kind as 'subject' | 'chapter', id: menu.node.id, name: menu.node.name, hidden: menu.node.hidden_types ?? [], subjectHidden: sub?.hidden_types, subjectName: sub?.name });
          } }] : []),
          { key: 'up', label: 'Move up', icon: ArrowUp, disabled: menu.first, onPress: () => move(menu.kind, menu.node.id, 'up', menu.subjectId) },
          { key: 'down', label: 'Move down', icon: ArrowDown, disabled: menu.last, onPress: () => move(menu.kind, menu.node.id, 'down', menu.subjectId) },
          { key: 'delete', label: `Delete ${menu.kind}…`, icon: Trash, danger: true, onPress: () => setRemoving({ kind: menu.kind, id: menu.node.id, name: menu.node.name }) },
        ] : []}
      />
      <IconSheet target={iconFor} onClose={() => setIconFor(null)} />
      <ContentSwitchesSheet target={switching} onClose={() => setSwitching(null)} onChanged={refresh} />
      <EditNodeSheet target={edit} onClose={() => setEdit(null)} onSaved={refresh} rename={renameNode} />
      <DeleteNodeDialog target={removing} onClose={() => setRemoving(null)} onDeleted={refresh} />
    </Screen>
  );
}
