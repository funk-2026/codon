import { useEffect, useState } from 'react';
import { ScrollView, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ArrowsLeftRight, Bell, DeviceMobile, DownloadSimple, Fire, Flag, GraduationCap, Palette, SignOut, Trash, Vibrate } from 'phosphor-react-native';
import Constants from 'expo-constants';
import { SegmentedControl, useToast, ScreenHeader, Screen, ConfirmDialog } from '@/src/components';
import { AppSwitch, SettingsGroup, SettingsRow } from '@/src/settings/SettingsList';
import { useTheme } from '@/src/theme/ThemeProvider';
import { useAuth } from '@/src/auth/AuthContext';
import { deleteAccount } from '@/src/api/profile';
import { usePush } from '@/src/notifications/PushProvider';
import { ReminderRow } from '@/src/notifications/PracticeReminderRow';
import { getVibrateOnWrong, setVibrateOnWrong } from '@/src/settings/feedbackPrefs';
import { pushStatusCopy } from '@/src/notifications/logic';
import { ROUTES } from '@/src/navigation/routes';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { apiFetch } from '@/src/api/client';
import { useOpenRolePicker } from '@/src/navigation/useOpenRolePicker';

export default function SettingsRoute() {
  const { color, type, space, preference, setPreference } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const openRolePicker = useOpenRolePicker();

  const auth = useAuth();
  const { show } = useToast();
  const [vibrate, setVibrate] = useState(true);
  useEffect(() => {
    void getVibrateOnWrong().then(setVibrate);
  }, []);
  const changeVibrate = (v: boolean) => {
    setVibrate(v);
    void setVibrateOnWrong(v);
  };
  const switchRole = async () => {
    const { clearAdminActiveRole } = await import('@/src/auth/tokenStore');
    await clearAdminActiveRole();
    openRolePicker();
  };
  const [exporting, setExporting] = useState(false);
  // A copy of the student's own data (profile, plans, payments, tests) as a JSON file to save or share.
  const exportData = async () => {
    setExporting(true);
    try {
      const data = await apiFetch<unknown>('/me/export');
      const uri = `${FileSystem.cacheDirectory}my-codon-data.json`;
      await FileSystem.writeAsStringAsync(uri, JSON.stringify(data, null, 2), { encoding: FileSystem.EncodingType.UTF8 });
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri, { mimeType: 'application/json', dialogTitle: 'My Codon data' });
      else show('Sharing isn’t available on this device.', 'error');
    } catch {
      show('Couldn’t prepare your data. Try again.', 'error');
    } finally {
      setExporting(false);
    }
  };

  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const push = usePush();
  const pushOn = push.permission === 'granted' && push.prefs?.push_enabled !== false;
  const pushCopy = pushStatusCopy(push.permission, pushOn);
  const onPushToggle = async (want: boolean) => {
    if (push.permission === 'denied') return push.openSystemSettings();
    if (!want) {
      await push.disable();
      return;
    }
    const r = await push.enable();
    if (r === 'denied') show('Notifications are off for Codon in your phone’s settings.', 'error');
    else if (r === 'error') show('Couldn’t turn on notifications. Try again.', 'error');
    else if (r === 'unavailable') show('Notifications aren’t available on this build.', 'error');
  };

  const handleLogout = async () => {
    setLogoutConfirmOpen(false);
    await push.unregister();
    await auth.signOut();
    router.replace(ROUTES.auth.phoneEntry);
  };

  const handleDeleteAccount = async () => {
    if (deleting) return;
    setDeleting(true);
    try {
      await push.unregister();
      await deleteAccount();
      setDeleteConfirmOpen(false);
      await auth.signOut();
      router.replace(ROUTES.auth.phoneEntry);
    } catch {
      show('Couldn’t delete your account. Try again.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const isAdmin = auth.status === 'authenticated' && auth.user.role === 'admin';
  const version = Constants.expoConfig?.version ?? '';

  return (
    <Screen>
      <ScreenHeader title="Settings" />

      <ScrollView
        contentContainerStyle={{ paddingHorizontal: space.md, paddingTop: space.md, paddingBottom: space['3xl'] + insets.bottom, gap: space.lg }}
        showsVerticalScrollIndicator={false}
      >
        <SettingsGroup title="APPEARANCE AND FEEDBACK">
          <SettingsRow icon={Palette} label="Theme" caption="System follows your phone’s setting">
            <SegmentedControl
              options={[{ key: 'light' as const, label: 'Light' }, { key: 'dark' as const, label: 'Dark' }, { key: 'system' as const, label: 'System' }]}
              value={preference}
              onChange={setPreference}
            />
          </SettingsRow>
          <SettingsRow
            icon={Vibrate}
            tint="neutral"
            label="Wrong-answer vibration"
            caption="A short buzz in QBank and Custom Module Regular mode. Never during an exam."
            onPress={() => changeVibrate(!vibrate)}
            trailing={<AppSwitch value={vibrate} onValueChange={changeVibrate} accessibilityLabel="Wrong-answer vibration" />}
          />
        </SettingsGroup>

        <SettingsGroup title="NOTIFICATIONS">
          <SettingsRow
            icon={Bell}
            label="Push notifications"
            caption={pushCopy.caption}
            trailing={<AppSwitch value={pushOn} disabled={!pushCopy.canToggle} onValueChange={(v) => void onPushToggle(v)} accessibilityLabel="Push notifications" />}
          />
          {pushOn ? (
            <SettingsRow
              icon={Fire}
              tint="warning"
              label="Streak reminders"
              caption="A nudge if you’re about to lose your streak"
              trailing={<AppSwitch value={push.prefs?.streak_nudges !== false} onValueChange={(v) => void push.setPref({ streak_nudges: v }).catch(() => show('Couldn’t save.', 'error'))} accessibilityLabel="Streak reminders" />}
            />
          ) : null}
          {pushOn ? (
            <SettingsRow
              icon={Flag}
              tint="neutral"
              label="Question report updates"
              caption="When a question you reported is reviewed"
              trailing={<AppSwitch value={push.prefs?.report_updates !== false} onValueChange={(v) => void push.setPref({ report_updates: v }).catch(() => show('Couldn’t save.', 'error'))} accessibilityLabel="Question report updates" />}
            />
          ) : null}
        </SettingsGroup>

        <SettingsGroup title="DAILY REMINDERS" footer="Pick one or more times. Reminders come from your phone, so they work offline.">
          <ReminderRow kind="practice" />
          <ReminderRow kind="water" />
          <ReminderRow kind="breathing" />
        </SettingsGroup>

        <SettingsGroup title="ACCOUNT">
          <SettingsRow icon={GraduationCap} label="Change course" onPress={() => router.push({ pathname: ROUTES.auth.profileSetup as any, params: { edit: '1' } })} />
          {isAdmin ? <SettingsRow icon={ArrowsLeftRight} label="Switch role" onPress={() => void switchRole()} /> : null}
          <SettingsRow icon={DeviceMobile} label="Manage devices" onPress={() => router.push(ROUTES.student.manageDevices)} />
          <SettingsRow
            icon={DownloadSimple}
            label={exporting ? 'Preparing your data…' : 'Download my data'}
            caption="A copy of your profile, plans and test results"
            disabled={exporting}
            onPress={() => void exportData()}
          />
        </SettingsGroup>

        <SettingsGroup>
          <SettingsRow icon={SignOut} tint="neutral" label="Log out" onPress={() => setLogoutConfirmOpen(true)} />
          <SettingsRow icon={Trash} tone="danger" label="Delete account" caption="Permanently deletes your account and data" onPress={() => setDeleteConfirmOpen(true)} />
        </SettingsGroup>

        {version ? <Text style={[type['type/caption'], { color: color('text/tertiary'), textAlign: 'center' }]}>Codon v{version}</Text> : null}
      </ScrollView>

      <ConfirmDialog
        visible={logoutConfirmOpen}
        tone="danger"
        title="Log out of Codon?"
        message="You'll need your phone number and a new code to sign back in."
        confirmLabel="Log out"
        onConfirm={handleLogout}
        onCancel={() => setLogoutConfirmOpen(false)}
      />

      <ConfirmDialog
        visible={deleteConfirmOpen}
        tone="danger"
        title="Delete your account?"
        message="This permanently deletes your account, progress, and purchase history. This can't be undone."
        confirmLabel="Delete Account"
        loading={deleting}
        onConfirm={handleDeleteAccount}
        onCancel={() => setDeleteConfirmOpen(false)}
      />
    </Screen>
  );
}
