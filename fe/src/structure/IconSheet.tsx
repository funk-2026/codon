import { useState } from 'react';
import { Text, View } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import { useQueryClient } from '@tanstack/react-query';
import { BottomSheet, PrimaryButton, SecondaryButton, TextButton, useToast } from '@/src/components';
import { useTheme } from '@/src/theme/ThemeProvider';
import { ApiError } from '@/src/api/client';
import { completeMedia, presignMedia } from '@/src/api/media';
import { setStructureIcon } from '@/src/api/structure';
import { useMediaUpload } from '@/src/media/useMediaUpload';
import { putFile } from '@/src/media/upload';
import { pickDocument } from './pickDocument';
import type { MediaView } from '@/src/rich/ast';
import { RoundIcon } from './RoundIcon';

export type IconTarget = { kind: 'subject' | 'chapter'; id: string; name: string; icon?: MediaView | null };

/**
 * Upload icon (CR6, admin and teacher): choose a PNG or JPG from the photos, or an SVG from Files; it previews in the
 * round shape the app shows, and only Save puts it on the subject or chapter. Remove goes back to the first letter.
 */
export function IconSheet(props: { target: IconTarget | null; onClose: () => void }) {
  // Keyed on the subject or chapter, so a new one always starts with nothing picked.
  return <IconSheetBody key={props.target?.id ?? 'none'} {...props} />;
}

function IconSheetBody({ target, onClose }: { target: IconTarget | null; onClose: () => void }) {
  const { color, type, space } = useTheme();
  const { show } = useToast();
  const qc = useQueryClient();
  const [picked, setPicked] = useState<{ id: string; view: MediaView } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const photo = useMediaUpload('structure_icon', { onReady: (it) => it.mediaId && it.view && setPicked({ id: it.mediaId, view: it.view }) });
  const photoBusy = photo.items.some((i) => i.stage !== 'ready' && i.stage !== 'failed');
  const failed = photo.items.find((i) => i.stage === 'failed');

  const chooseSvg = async () => {
    const f = await pickDocument(['image/svg+xml']);
    if (!f) return;
    setBusy('Uploading…');
    try {
      const bytes = f.size ?? ((await FileSystem.getInfoAsync(f.uri)) as { size?: number }).size ?? 0;
      const ps = await presignMedia({ purpose: 'structure_icon', file_name: f.name, content_type: 'image/svg+xml', bytes });
      await putFile(ps.upload_url, f.uri, ps.headers).promise;
      const done = await completeMedia(ps.media_id!);
      setPicked({ id: done.media.id, view: done.view });
    } catch (e) {
      show(e instanceof ApiError ? e.message : 'Couldn’t upload that SVG.', 'error');
    } finally {
      setBusy(null);
    }
  };
  const save = async (mediaId: string) => {
    if (!target) return;
    setBusy(mediaId ? 'Saving…' : 'Removing…');
    try {
      await setStructureIcon(target.kind, target.id, mediaId);
      await qc.invalidateQueries();
      show(mediaId ? 'Icon saved' : 'Icon removed', 'success');
      onClose();
    } catch (e) {
      show(e instanceof ApiError ? e.message : 'Couldn’t save the icon.', 'error');
    } finally {
      setBusy(null);
    }
  };

  const shown = picked?.view ?? target?.icon ?? null;
  return (
    <BottomSheet visible={!!target} onClose={onClose} title={`Icon: ${target?.name ?? ''}`} dismissable={!busy}>
      <View style={{ gap: space.md, paddingHorizontal: space.lg, paddingBottom: space.lg }}>
        <View style={{ alignItems: 'center', gap: space.xs }}>
          <View style={{ padding: space.md, borderRadius: 16, backgroundColor: color('bg/sunken') }}>
            <RoundIcon media={shown} name={target?.name ?? ''} size={96} />
          </View>
          <Text style={[type['type/caption'], { color: color('text/secondary') }]}>{picked ? 'Preview: this is how students will see it' : shown ? 'Current icon' : 'No icon yet: students see the first letter'}</Text>
        </View>
        <Text style={[type['type/caption'], { color: color('text/tertiary') }]}>512 × 512 px, PNG or SVG with a transparent background, a simple light-blue line icon kept inside the middle 70%. Don’t draw a circle; the app adds it.</Text>
        {failed ? <Text style={[type['type/caption'], { color: color('semantic/danger') }]}>{failed.error?.message ?? 'That image couldn’t be used.'}</Text> : null}
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          <View style={{ flex: 1 }}><SecondaryButton label="PNG or JPG" onPress={() => void photo.pickFromLibrary(false)} disabled={!!busy || photoBusy} /></View>
          <View style={{ flex: 1 }}><SecondaryButton label="SVG file" onPress={() => void chooseSvg()} disabled={!!busy || photoBusy} /></View>
        </View>
        <PrimaryButton label={busy ?? (photoBusy ? 'Uploading…' : 'Save icon')} onPress={() => picked && void save(picked.id)} loading={!!busy || photoBusy} disabled={!picked} />
        {target?.icon ? <TextButton label="Remove icon (use the first letter)" onPress={() => void save('')} /> : null}
      </View>
    </BottomSheet>
  );
}
