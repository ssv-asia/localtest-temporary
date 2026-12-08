import { Platform } from 'react-native';
import { reconcileIosCheckIn } from '@/features/daily-notes/ios-check-in';
import { useAppSettingsStore } from '@/features/settings/store';
import { NotificationsService } from '@/lib/notifications-service';
import { useScheduledTasksStore } from './store';

let reconcileChain: Promise<unknown> = Promise.resolve();

/** Passive restoration/cleanup. Planner tasks and Gateway jobs are never cancelled here. */
export function reconcileIosLocalAlerts(): Promise<void> {
  if (Platform.OS !== 'ios') return Promise.resolve();
  const operation = reconcileChain.then(async () => {
    if (!useAppSettingsStore.getState().loaded) return;
    // Make room for due alarms before refilling optional tips.
    const taskAlarms = await Promise.allSettled([
      useAppSettingsStore.getState().pushNotifications
        ? useScheduledTasksStore.getState().restoreMissingReminders()
        : NotificationsService.pauseIosTaskReminders(),
    ]);
    const checkIn = await Promise.allSettled([reconcileIosCheckIn()]);
    const tips = await Promise.allSettled([NotificationsService.refreshIosHelpfulTips()]);
    const failure = [...taskAlarms, ...checkIn, ...tips].find((item) => item.status === 'rejected');
    if (failure?.status === 'rejected') throw failure.reason;
  });
  reconcileChain = operation.catch(() => {});
  return operation;
}
