import * as Notifications from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import { useAppSettingsStore } from '@/features/settings/store';
import { NotificationsService } from '@/lib/notifications-service';

export const DAILY_NOTE_CHECK_IN_KIND = 'daily_note_check_in';
const SCHEDULE_ID = 'expertai.ios.daily-note-check-in.v1';
const KEY = 'expertai.ios.daily-note-check-in.preference.v1';
export type CheckInConfig = { enabled: boolean; hour: number; minute: number };
type Block = 'unsupported' | 'app-disabled' | 'permission' | 'schedule-failed';
type Result = { ok: true; config: CheckInConfig } | { ok: false; reason: Block };
const DEFAULT: CheckInConfig = { enabled: false, hour: 9, minute: 0 };
let queue: Promise<unknown> = Promise.resolve();
function serial<T>(work: () => Promise<T>): Promise<T> {
  const result = queue.then(work);
  queue = result.catch(() => {});
  return result;
}
export function parseCheckInTime(hours: string, minutes: string) {
  if (!/^\d{1,2}$/.test(hours) || !/^\d{1,2}$/.test(minutes)) return null;
  const hour = Number(hours);
  const minute = Number(minutes);
  return hour >= 0 && hour < 24 && minute >= 0 && minute < 60 ? { hour, minute } : null;
}
export async function readIosCheckIn(): Promise<CheckInConfig> {
  if (Platform.OS !== 'ios') return { ...DEFAULT };
  const raw = await SecureStore.getItemAsync(KEY);
  if (!raw) return { ...DEFAULT };
  const value: unknown = JSON.parse(raw);
  if (!value || typeof value !== 'object') throw new Error('Invalid Daily Note reminder preference');
  const { enabled, hour, minute } = value as Partial<CheckInConfig>;
  if (typeof enabled !== 'boolean' || typeof hour !== 'number' || typeof minute !== 'number' ||
    !parseCheckInTime(String(hour), String(minute))) throw new Error('Invalid Daily Note reminder preference');
  return { enabled, hour, minute };
}
async function applyNative(config: CheckInConfig) {
  if (!config.enabled) {
    await Notifications.cancelScheduledNotificationAsync(SCHEDULE_ID);
    return;
  }
  // Expo SDK 54 maps DAILY to repeating UNCalendarNotificationTrigger on iOS.
  // UNNotificationCenter replaces an existing request with this same identifier.
  const identifier = await Notifications.scheduleNotificationAsync({
    identifier: SCHEDULE_ID,
    content: { title: 'Daily Note check-in', body: 'Take a moment to plan today or jot something down.',
      sound: 'default', data: { kind: DAILY_NOTE_CHECK_IN_KIND } },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DAILY, hour: config.hour, minute: config.minute },
  });
  if (identifier !== SCHEDULE_ID) throw new Error('Could not confirm the Daily Note reminder identifier');
}
/** The caller is an intentional Enable or Save Time interaction, never a lifecycle effect. */
export function saveIosCheckIn(config: CheckInConfig): Promise<Result> {
  return serial(async () => {
    if (Platform.OS !== 'ios') return { ok: false, reason: 'unsupported' };
    if (!parseCheckInTime(String(config.hour), String(config.minute))) return { ok: false, reason: 'schedule-failed' };
    try {
      const previous = await readIosCheckIn();
      if (config.enabled) {
        if (!useAppSettingsStore.getState().pushNotifications) return { ok: false, reason: 'app-disabled' };
        if (!(await NotificationsService.requestPermission())) return { ok: false, reason: 'permission' };
        await NotificationsService.init();
      }
      await applyNative(config);
      try {
        await SecureStore.setItemAsync(KEY, JSON.stringify(config));
      } catch (error) {
        await applyNative(previous).catch(() => {});
        throw error;
      }
      return { ok: true, config };
    } catch {
      return { ok: false, reason: 'schedule-failed' };
    }
  });
}
/** Warm/cold restore never asks permissions or guesses on storage failure. */
export function reconcileIosCheckIn(): Promise<void> {
  return serial(async () => {
    if (Platform.OS !== 'ios') return;
    if (!useAppSettingsStore.getState().pushNotifications) {
      await Notifications.cancelScheduledNotificationAsync(SCHEDULE_ID);
      return;
    }
    const config = await readIosCheckIn();
    if (!config.enabled || !(await NotificationsService.hasPermission())) {
      await Notifications.cancelScheduledNotificationAsync(SCHEDULE_ID);
      return;
    }
    const queued = await Notifications.getAllScheduledNotificationsAsync();
    if (!queued.some((item) => item.identifier === SCHEDULE_ID)) await applyNative(config);
  });
}
