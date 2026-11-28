import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { ArrowDown, ArrowUp, DotsThreeVertical, Warning, type Icon } from 'phosphor-react-native';
import { BottomSheet, InputField, PrimaryButton, SkeletonBlock, useToast } from '@/src/components';
import { useTheme } from '@/src/theme/ThemeProvider';
import { ApiError } from '@/src/api/client';
import { deleteNode, getUsage, setContentSwitch, setExpected, SWITCH_LABEL, SWITCH_ORDER, usageText, usageTotal, type NodeKind, type Usage } from '@/src/api/structure';
import type { ContentSwitch } from '@/src/api/courses';
import { AppSwitch } from '@/src/settings/SettingsList';

export type EditTarget = { kind: NodeKind; id: string; name: string; expected?: number | null };

/** Rename a subject, chapter or topic and set its number in brackets (Schema, CR-004 section 20). */
export function EditNodeSheet({ target, onClose, onSaved, rename }: {
  target: EditTarget | null; onClose: () => void; onSaved: () => void; rename: (t: EditTarget, name: string) => Promise<unknown>;
}) {
  const { space, color, type } = useTheme();
  const { show } = useToast();
  const [name, setName] = useState('');
  const [num, setNum] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setName(target?.name ?? '');
    setNum(target?.expected == null ? '' : String(target.expected));
  }, [target]);
  const numOk = num === '' || /^\d{1,2}$/.test(num);
  const save = async () => {
    if (!target || !name.trim() || !numOk) return;
    setBusy(true);
    try {
      if (name.trim() !== target.name) await rename(target, name.trim());
      const next = num === '' ? null : Number(num);
      if (next !== (target.expected ?? null)) await setExpected(target.kind, target.id, next);
      onSaved();
      onClose();
      show('Saved', 'success');
    } catch (e) {
      show(e instanceof ApiError ? e.message : 'Couldn’t save. Try again.', 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <BottomSheet visible={!!target} onClose={onClose} title={`Edit ${target?.kind ?? ''}`} dismissable={!busy}>
      <View style={{ gap: space.md, paddingHorizontal: space.lg, paddingTop: space.sm, paddingBottom: space.lg }}>
        <InputField label="Name" value={name} onChangeText={setName} maxLength={120} />
        <InputField
          label="Number in brackets (Schema)"
          value={num}
          onChangeText={(v) => setNum(v.replace(/[^0-9]/g, '').slice(0, 2))}
          keyboardType="number-pad"
          placeholder="Empty: no number"
          helperText={numOk ? 'Questions expected in the exam: one or two digits. Students see it as Name (12).' : 'One or two digits only.'}
        />
        {num !== '' ? <Text style={[type['type/caption'], { color: color('text/secondary') }]}>Shows as: {name.trim() || 'Name'} ({num})</Text> : null}
        <PrimaryButton label="Save" onPress={save} loading={busy} disabled={!name.trim() || !numOk} />
      </View>
    </BottomSheet>
  );
}

/** A filled red button for the last step of a delete. */
function DangerButton({ label, onPress, disabled, loading }: { label: string; onPress: () => void; disabled?: boolean; loading?: boolean }) {
  const { color, type, radius } = useTheme();
  const off = disabled || loading;
  return (
    <Pressable
      onPress={onPress}
      disabled={off}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!off, busy: !!loading }}
      style={({ pressed }) => ({ minHeight: 52, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: off ? color('bg/sunken') : color('semantic/danger'), opacity: pressed ? 0.85 : 1 })}
    >
      {loading ? <ActivityIndicator color="#FFFFFF" /> : <Text style={[type['type/body-m-medium'], { color: off ? color('text/tertiary') : '#FFFFFF' }]}>{label}</Text>}
    </Pressable>
  );
}

/**
 * The one delete confirmation for things that cannot be brought back: a red warning, what goes with it, and the
 * confirm word typed exactly before the red button wakes up.
 */
export function DangerConfirmSheet({ visible, title, lines, confirmWord, confirmLabel, busy, onConfirm, onClose, loadingBody }: {
  visible: boolean; title: string; lines: string[]; confirmWord: string; confirmLabel: string; busy?: boolean;
  onConfirm: () => void; onClose: () => void; loadingBody?: boolean;
}) {
  return (
    <BottomSheet visible={visible} onClose={onClose} title={title} dismissable={!busy}>
      {/* Keyed so the typed text starts empty every time the sheet opens. */}
      <ConfirmBody key={visible ? `open:${confirmWord}` : 'closed'} lines={lines} confirmWord={confirmWord} confirmLabel={confirmLabel} busy={busy} onConfirm={onConfirm} onClose={onClose} loadingBody={loadingBody} />
    </BottomSheet>
  );
}

function ConfirmBody({ lines, confirmWord, confirmLabel, busy, onConfirm, onClose, loadingBody }: {
  lines: string[]; confirmWord: string; confirmLabel: string; busy?: boolean; onConfirm: () => void; onClose: () => void; loadingBody?: boolean;
}) {
  const { space, color, type, radius } = useTheme();
  const [typed, setTyped] = useState('');
  const match = typed.trim().toLowerCase() === confirmWord.trim().toLowerCase();
  return (
    <View style={{ gap: space.md, paddingHorizontal: space.lg, paddingTop: space.sm, paddingBottom: space.lg }}>
      {loadingBody ? <SkeletonBlock height={72} radius={8} /> : (
        <View style={{ flexDirection: 'row', gap: space.sm, backgroundColor: color('semantic/danger-tint'), borderRadius: radius.md, padding: space.md }}>
          <Warning size={22} color={color('semantic/danger')} weight="fill" />
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={[type['type/body-m-medium'], { color: color('semantic/danger') }]}>This can’t be undone.</Text>
            {lines.map((l) => <Text key={l} style={[type['type/body-m'], { color: color('text/primary') }]}>{l}</Text>)}
          </View>
        </View>
      )}
      <InputField label={`Type “${confirmWord}” to confirm`} value={typed} onChangeText={setTyped} autoCapitalize="none" autoCorrect={false} placeholder={confirmWord} />
      <DangerButton label={confirmLabel} onPress={onConfirm} loading={busy} disabled={!match || loadingBody} />
      <Pressable onPress={onClose} disabled={busy} accessibilityRole="button" style={{ minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={[type['type/body-m-medium'], { color: color('text/secondary') }]}>Cancel</Text>
      </Pressable>
    </View>
  );
}

/**
 * Delete a subject, chapter or topic (CR-004 section 14). Always typed confirmation: the name, exactly. Shows what goes
 * with it; tests students already attempted are archived, not lost.
 */
export function DeleteNodeDialog({ target, onClose, onDeleted }: { target: EditTarget | null; onClose: () => void; onDeleted: () => void }) {
  const { show } = useToast();
  const [busy, setBusy] = useState(false);
  // Always fresh: what is under the node right now decides the warning.
  const uq = useQuery({ queryKey: ['structure-usage', target?.kind, target?.id], queryFn: () => getUsage(target!.kind, target!.id), enabled: !!target, staleTime: 0, gcTime: 0, retry: 1 });
  const usage: Usage | null = uq.data ?? null;
  const failed = uq.isError;
  const heavy = !!usage && usageTotal(usage) > 0;
  const run = async () => {
    if (!target || !usage) return;
    setBusy(true);
    try {
      await deleteNode(target.kind, target.id, heavy);
      show(`${target.name} deleted`, 'success');
      onDeleted();
      onClose();
    } catch (e) {
      show(e instanceof ApiError ? e.message : 'Couldn’t delete. Try again.', 'error');
    } finally {
      setBusy(false);
    }
  };
  const lines = failed
    ? ['Couldn’t check what is under it. Close and try again.']
    : !usage ? [] : heavy
      ? [
          `It also deletes ${usageText(usage)} under it.`,
          ...(usage.attempted_tests > 0 ? [`${usage.attempted_tests} attempted test${usage.attempted_tests === 1 ? ' is' : 's are'} archived instead, so students keep their scores.`] : []),
        ]
      : ['It is empty, so nothing else is removed.'];
  return (
    <DangerConfirmSheet
      visible={!!target}
      title={`Delete ${target?.kind ?? ''} “${target?.name ?? ''}”?`}
      lines={lines}
      confirmWord={target?.name ?? ''}
      confirmLabel={heavy ? 'Delete it and everything under it' : `Delete ${target?.kind ?? ''}`}
      busy={busy}
      loadingBody={!usage && !failed}
      onConfirm={() => void run()}
      onClose={onClose}
    />
  );
}

export type NodeAction = { key: string; label: string; icon: Icon; onPress: () => void; danger?: boolean; disabled?: boolean };

/** The ⋯ menu for a row: everyday actions first, Delete last and set apart in red. */
export function ActionsSheet({ title, actions, onClose }: { title: string | null; actions: NodeAction[]; onClose: () => void }) {
  const { space, color, type, radius } = useTheme();
  const safe = actions.filter((a) => !a.danger);
  const danger = actions.filter((a) => a.danger);
  const row = (a: NodeAction) => (
    <Pressable
      key={a.key}
      onPress={() => { onClose(); setTimeout(a.onPress, 250); }}
      disabled={a.disabled}
      accessibilityRole="button"
      style={({ pressed }) => ({ minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.md, borderRadius: radius.md, backgroundColor: pressed ? color('bg/sunken') : 'transparent', opacity: a.disabled ? 0.35 : 1 })}
    >
      <a.icon size={22} color={a.danger ? color('semantic/danger') : color('text/primary')} />
      <Text style={[type['type/body-l'], { color: a.danger ? color('semantic/danger') : color('text/primary') }]}>{a.label}</Text>
    </Pressable>
  );
  return (
    <BottomSheet visible={!!title} onClose={onClose} title={title ?? ''}>
      <View style={{ paddingHorizontal: space.sm, paddingBottom: space.lg }}>
        {safe.map(row)}
        {danger.length ? <View style={{ height: 1, backgroundColor: color('border/subtle'), marginVertical: space.xs, marginHorizontal: space.md }} /> : null}
        {danger.map(row)}
      </View>
    </BottomSheet>
  );
}

/** The ⋯ button on a row: a full 44pt target. */
export function MoreButton({ label, onPress }: { label: string; onPress: () => void }) {
  const { color } = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} hitSlop={6} style={({ pressed }) => ({ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? color('bg/sunken') : 'transparent' })}>
      <DotsThreeVertical size={24} color={color('text/secondary')} weight="bold" />
    </Pressable>
  );
}

/** Reorder mode: two big arrow buttons. The end ones fade out instead of disappearing, so nothing jumps. */
export function ReorderButtons({ name, first, last, onMove }: { name: string; first: boolean; last: boolean; onMove: (dir: 'up' | 'down') => void }) {
  const { color, radius, space } = useTheme();
  const btn = (dir: 'up' | 'down', off: boolean) => {
    const Ico = dir === 'up' ? ArrowUp : ArrowDown;
    return (
      <Pressable
        onPress={() => onMove(dir)}
        disabled={off}
        accessibilityRole="button"
        accessibilityLabel={`Move ${name} ${dir}`}
        style={({ pressed }) => ({ width: 44, height: 44, borderRadius: radius.sm, borderWidth: 1, alignItems: 'center', justifyContent: 'center',
          borderColor: off ? color('border/subtle') : color('accent/default'), backgroundColor: pressed ? color('accent/tint') : color('bg/surface'), opacity: off ? 0.35 : 1 })}
      >
        <Ico size={20} color={off ? color('text/tertiary') : color('accent/default')} weight="bold" />
      </Pressable>
    );
  };
  return <View style={{ flexDirection: 'row', gap: space.xs, paddingRight: space.xs }}>{btn('up', first)}{btn('down', last)}</View>;
}

/** Swap an item one place up or down (for instant reorder before the server answers). */
export function swapped<T extends { id: string }>(list: T[], id: string, dir: 'up' | 'down'): T[] {
  const i = list.findIndex((x) => x.id === id);
  const j = dir === 'up' ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= list.length) return list;
  const next = list.slice();
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

/**
 * The four "show to students" switches for a subject or a chapter (CR additions A1). Off hides that type from
 * students (nothing is deleted). A type switched off for the whole subject shows as off and locked on its chapters.
 */
export function ContentSwitches({ kind, id, hidden, subjectHidden = [], subjectName, onChanged }: {
  kind: 'subject' | 'chapter'; id: string; hidden: ContentSwitch[]; subjectHidden?: ContentSwitch[]; subjectName?: string; onChanged: (hidden: ContentSwitch[]) => void;
}) {
  const { color, type, space } = useTheme();
  const { show } = useToast();
  // Callers key this component on the server's list, so a reload starts it fresh.
  const [local, setLocal] = useState<ContentSwitch[]>(hidden);
  const [busy, setBusy] = useState<ContentSwitch | null>(null);
  const flip = async (t: ContentSwitch, on: boolean) => {
    const prev = local;
    setLocal(on ? local.filter((x) => x !== t) : [...local, t]);
    setBusy(t);
    try {
      const r = await setContentSwitch(kind, id, t, on);
      onChanged(r.hidden_types ?? []);
      show(`${SWITCH_LABEL[t]} ${on ? 'shown to' : 'hidden from'} students`, 'success');
    } catch {
      setLocal(prev);
      show('Couldn’t change it. Try again.', 'error');
    } finally {
      setBusy(null);
    }
  };
  return (
    <View>
      {SWITCH_ORDER.map((t, i) => {
        const lockedOff = kind === 'chapter' && subjectHidden.includes(t);
        const on = !lockedOff && !local.includes(t);
        return (
          <View key={t} style={{ flexDirection: 'row', alignItems: 'center', minHeight: 52, gap: space.sm, borderTopWidth: i === 0 ? 0 : 1, borderTopColor: color('border/subtle') }}>
            <View style={{ flex: 1 }}>
              <Text style={[type['type/body-m-medium'], { color: lockedOff ? color('text/tertiary') : color('text/primary') }]}>{SWITCH_LABEL[t]}</Text>
              <Text style={[type['type/caption'], { color: color('text/tertiary') }]}>
                {lockedOff ? `Off for all of ${subjectName ?? 'this subject'}` : on ? 'Students see it' : kind === 'subject' ? 'Hidden in every chapter' : 'Hidden in this chapter'}
              </Text>
            </View>
            <AppSwitch value={on} disabled={lockedOff || busy === t} onValueChange={(v) => void flip(t, v)} accessibilityLabel={`${SWITCH_LABEL[t]} for students`} />
          </View>
        );
      })}
    </View>
  );
}

/** ContentSwitches in a sheet, opened from a subject's or chapter's ⋯ menu. */
export function ContentSwitchesSheet({ target, onClose, onChanged }: {
  target: { kind: 'subject' | 'chapter'; id: string; name: string; hidden: ContentSwitch[]; subjectHidden?: ContentSwitch[]; subjectName?: string } | null;
  onClose: () => void; onChanged: () => void;
}) {
  const { space, color, type } = useTheme();
  return (
    <BottomSheet visible={!!target} onClose={onClose} title={`Show to students: ${target?.name ?? ''}`}>
      {target ? (
        <View style={{ paddingHorizontal: space.lg, paddingBottom: space.lg, gap: space.xs }}>
          <Text style={[type['type/caption'], { color: color('text/secondary') }]}>
            {target.kind === 'subject' ? 'Switch a type off to hide it in every chapter of this subject.' : 'Switch a type off to hide it in this chapter only.'} Nothing is deleted.
          </Text>
          <ContentSwitches key={`${target.id}:${target.hidden.join(',')}`} kind={target.kind} id={target.id} hidden={target.hidden} subjectHidden={target.subjectHidden} subjectName={target.subjectName} onChanged={onChanged} />
        </View>
      ) : null}
    </BottomSheet>
  );
}
