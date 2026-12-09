import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import { useAppSettingsStore } from '@/features/settings/store';
import * as SecureStore from 'expo-secure-store';
import { iosTipDate, iosTipSchedule, isHelpfulTip, IOS_TIP_CADENCE_MS } from './ios-helpful-tip-plan';

// Curated "by the way" notifications — rotated through the month at a calm cadence.
// Kept broad on purpose: Expert AI is a general research/reasoning assistant, not only
// an AEC tool. A handful of architecture/construction prompts remain (that vault is a
// real differentiator), but most speak to everyday research, writing, learning,
// planning and quick-fact use so the rotation never feels repetitive or niche.
const NOTIFICATION_MESSAGES = [
  // --- Research & fact-checking ---
  { title: 'Check it before you send it', body: 'Paste a claim or a stat into Expert AI and get it verified with sources.' },
  { title: 'Go deeper in a minute', body: 'Ask Expert AI to summarise both sides of any topic you are weighing up.' },
  { title: 'One good question', body: 'Not sure where to start? Describe what you are trying to learn and let Expert AI map it out.' },
  { title: 'Second opinion, on tap', body: 'Run your reasoning past Expert AI before you commit to a decision.' },
  { title: 'Look it up properly', body: 'Expert AI can search the web, cite what it finds, and skip the guesswork.' },

  // --- Writing & communication ---
  { title: 'Tighten that draft', body: 'Drop an email or a paragraph into Expert AI and ask for a clearer version.' },
  { title: 'Say it in half the words', body: 'Expert AI can trim a long message down without losing the point.' },
  { title: 'Stuck on the opening line?', body: 'Tell Expert AI what you want to say and let it get you started.' },
  { title: 'Match the tone', body: 'Ask Expert AI to rewrite something formal, friendly, or straight to the point.' },
  { title: 'Reply, sorted', body: 'Forward the gist of a tricky message and Expert AI will draft a reply you can edit.' },

  // --- Learning & explaining ---
  { title: 'Explain it like I have five minutes', body: 'Any concept, any field — Expert AI can pitch it at whatever level you need.' },
  { title: 'Learn something today', body: 'Ask Expert AI to teach you one useful idea from a field you know nothing about.' },
  { title: 'Break down the jargon', body: 'Paste a dense paragraph and ask Expert AI what it actually means.' },
  { title: 'From zero', body: 'Starting a new subject? Ask Expert AI for a beginner roadmap and the first three steps.' },
  { title: 'Test your understanding', body: 'Explain something to Expert AI and let it point out what you missed.' },

  // --- Planning & productivity ---
  { title: 'Turn the mess into a plan', body: 'List everything on your mind and ask Expert AI to sort it into next actions.' },
  { title: 'Think it through', body: 'Describe a decision you are facing and let Expert AI lay out the trade-offs.' },
  { title: 'Draft the agenda', body: 'Tell Expert AI the goal of your meeting and get a tight agenda back.' },
  { title: 'Plan the week', body: 'Give Expert AI your priorities and constraints, get a realistic schedule.' },
  { title: 'Break the big task down', body: 'Ask Expert AI to split a daunting project into small, doable pieces.' },

  // --- Quick facts & everyday help ---
  { title: 'Quick answer', body: 'Conversions, calculations, timezones, definitions — Expert AI handles the small stuff fast.' },
  { title: 'Settle the question', body: 'Have a quick factual thing to check? Expert AI can look it up and cite it.' },
  { title: 'Weather, currency, time', body: 'Expert AI has live tools for the practical questions that come up mid-task.' },
  { title: 'Name that thing', body: 'Describe what you are trying to remember and Expert AI will help you find the word.' },
  { title: 'Two minutes, one insight', body: 'Ask Expert AI for one non-obvious fact about whatever you are working on.' },

  // --- Architecture / engineering / construction (the specialist vault) ---
  { title: 'Codes and standards, cited', body: 'Ask Expert AI about a building code clause and get the exact wording, not a paraphrase.' },
  { title: 'Design question?', body: 'Structural, materials, services, sustainability — Expert AI draws on a curated AEC vault.' },
  { title: 'Check the requirement', body: 'Expert AI can quote NBC and other standards verbatim, with the source.' },
  { title: 'Spec it right', body: 'Ask Expert AI about materials, methods, or detailing for your next project.' },
  { title: 'Planning a build', body: 'Expert AI can walk you through compliance, sequencing, and technical detail.' },

  // --- Gentle re-engagement ---
  { title: 'Anything on your mind?', body: 'Expert AI is one tap away whenever a question comes up.' },
  { title: 'Pick up where you left off', body: 'Your past conversations are still here in Expert AI.' },
  { title: 'Got a minute?', body: 'Ask Expert AI the thing you have been meaning to look up.' },
  { title: 'Here when you need it', body: 'Research, writing, planning, quick facts — Expert AI is ready when you are.' },
  { title: 'Make the next hour easier', body: 'Tell Expert AI what you are about to do and ask how to do it faster.' },
];
const BY_THE_WAY_PREFERENCE_KEY = 'simple_chat_notifications_enabled';

// System notification triggers (for agent mode, simple chat, tasks)
export interface SystemNotification {
  type: 'agent_ready' | 'task_completed' | 'task_failed' | 'high_complexity_query' | 'response_ready' | 'response_failed';
  title: string;
  body: string;
  data?: Record<string, string>;
}

export type NotificationScheduleResult =
  | { ok: true; scheduled: number }
  | { ok: false; reason: 'unsupported' | 'permission-denied' | 'schedule-failed' };

// Gateway chat jobs receive Expo Push Service tokens, not native APNs/FCM
// device tokens. addPushTokenListener emits the latter, so it must only
// invalidate the cached Expo token and never overwrite it with event.data.
let cachedExpoPushToken: string | null | undefined;
let cachedAndroidPushToken: string | null | undefined;
let notificationHandlerConfigured = false;
let pushTokenListenerRegistered = false;
let iosTipQueue: Promise<unknown> = Promise.resolve();
function serializeIosTips<T>(work: () => Promise<T>): Promise<T> {
  const result = iosTipQueue.then(work);
  iosTipQueue = result.catch(() => {});
  return result;
}

let iosTaskAlarmQueue: Promise<unknown> = Promise.resolve();
function serializeIosTaskAlarm<T>(work: () => Promise<T>): Promise<T> {
  const result = iosTaskAlarmQueue.then(work);
  iosTaskAlarmQueue = result.catch(() => {});
  return result;
}

export class NotificationsService {
  /** Removes pending local due alerts without mutating any Planner task or Gateway job. */
  static async pauseIosTaskReminders(): Promise<void> {
    if (Platform.OS !== 'ios') return;
    await serializeIosTaskAlarm(async () => {
      if (useAppSettingsStore.getState().pushNotifications) return;
      const queued = await Notifications.getAllScheduledNotificationsAsync();
      const dueAlerts = queued.filter(({ content }) => content.data?.kind === 'scheduled_task');
      await Promise.all(dueAlerts.map(({ identifier }) => Notifications.cancelScheduledNotificationAsync(identifier)));
    });
  }

  static async setByTheWayNotificationsPreference(enabled: boolean): Promise<void> {
    const value = String(enabled);
    if (Platform.OS === 'web') localStorage.setItem(BY_THE_WAY_PREFERENCE_KEY, value);
    else await SecureStore.setItemAsync(BY_THE_WAY_PREFERENCE_KEY, value);
  }

  /** Startup refresh is passive and does not opt people into tips. */
  static async refreshIosHelpfulTips(): Promise<void> {
    if (Platform.OS !== 'ios') return;
    await serializeIosTips(async () => {
      const enabled = useAppSettingsStore.getState().pushNotifications;
      const preference = enabled && await SecureStore.getItemAsync(BY_THE_WAY_PREFERENCE_KEY);
      const result = await this.scheduleIosHelpfulTips(enabled && preference === 'true');
      if (!enabled && !result.ok) throw new Error('Could not pause Helpful Tips');
    });
  }

  /** Saved preference and OS queue share a lock with passive reconciliation. */
  static async setIosHelpfulTipsEnabled(enabled: boolean): Promise<NotificationScheduleResult> {
    if (Platform.OS !== 'ios') return { ok: false, reason: 'unsupported' };
    return serializeIosTips(async (): Promise<NotificationScheduleResult> => {
      if (enabled && (!useAppSettingsStore.getState().pushNotifications || !(await this.requestPermission()))) {
        return { ok: false, reason: 'permission-denied' };
      }
      try {
        const prior = await SecureStore.getItemAsync(BY_THE_WAY_PREFERENCE_KEY);
        const result = await this.scheduleIosHelpfulTips(enabled);
        if (!result.ok) return result;
        try { await this.setByTheWayNotificationsPreference(enabled); }
        catch {
          await this.scheduleIosHelpfulTips(prior === 'true').catch(() => {});
          return { ok: false, reason: 'schedule-failed' };
        }
        return result;
      } catch { return { ok: false, reason: 'schedule-failed' }; }
    });
  }

  static async getIosHelpfulTipsStatus() {
    if (Platform.OS !== 'ios') return null;
    const scheduled = (await Notifications.getAllScheduledNotificationsAsync()).filter(isHelpfulTip);
    const dates = scheduled.map(iosTipDate).filter((date): date is number => date !== null && date > Date.now());
    return { allowed: useAppSettingsStore.getState().pushNotifications && await this.hasPermission(),
      count: scheduled.length, nextAt: dates.length ? Math.min(...dates) : null };
  }

  /** Only a direct test-button gesture; never prompts or changes preferences. */
  // An explicit founder-console device check; it never registers or sends a remote push.
  static async queueLocalDeviceAlertCheck(): Promise<boolean> {
    if (Platform.OS === 'web' || !useAppSettingsStore.getState().pushNotifications
      || (await Notifications.getPermissionsAsync()).status !== 'granted') return false;
    await this.init();
    await Notifications.scheduleNotificationAsync({
      identifier: 'expert-ai.admin.local-device-check',
      content: { title: 'Expert AI local test', body: 'This was scheduled on this device.', sound: 'default',
        data: { kind: 'admin_local_device_check' } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: 20 },
    });
    return true;
  }

  static async sendIosHelpfulTipsTest(): Promise<boolean> {
    if (Platform.OS !== 'ios' || !useAppSettingsStore.getState().pushNotifications || !(await this.hasPermission())) return false;
    try {
      if ((await SecureStore.getItemAsync(BY_THE_WAY_PREFERENCE_KEY)) !== 'true') return false;
      await Notifications.scheduleNotificationAsync({
        identifier: 'expert-ai.ios.helpful-tip.test',
        content: { title: 'Expert AI test alert', body: 'This checks notifications on this iPhone.',
          sound: 'default', data: { kind: 'by_the_way_test' } },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: 1 },
      });
      return true;
    } catch { return false; }
  }

  private static async scheduleIosHelpfulTips(enabled: boolean): Promise<NotificationScheduleResult> {
      if (enabled && (!useAppSettingsStore.getState().pushNotifications || !(await this.hasPermission()))) {
        return { ok: false, reason: 'permission-denied' };
      }
      try {
        const scheduled = await Notifications.getAllScheduledNotificationsAsync();
        const tips = scheduled.filter(isHelpfulTip);
        if (!enabled) {
          await Promise.all(tips.map((item) => Notifications.cancelScheduledNotificationAsync(item.identifier)));
          return { ok: true, scheduled: 0 };
        }
        const legacy = tips.filter(item => iosTipDate(item) === null);
        await Promise.all(legacy.map(item => Notifications.cancelScheduledNotificationAsync(item.identifier)));
        const legacyIds = new Set(legacy.map(item => item.identifier));
        const current = scheduled.filter(item => !legacyIds.has(item.identifier));
        let count = tips.length - legacy.length;
        const hasDailyReminder = current.some(item => item.content.data?.kind === 'daily_note_check_in');
        for (const { id, scheduledFor } of iosTipSchedule(Date.now(), current)) {
          const day = new Date(scheduledFor);
          const slot = Math.floor(Date.UTC(day.getFullYear(), day.getMonth(), day.getDate()) / IOS_TIP_CADENCE_MS);
          const note = !hasDailyReminder && slot % 3 === 0;
          const message = note ? { title: 'A moment for your Daily Note', body: 'Capture one idea or plan what’s next.' } : NOTIFICATION_MESSAGES[slot % NOTIFICATION_MESSAGES.length];
          try {
            const queued = await Notifications.scheduleNotificationAsync({
              identifier: id,
              content: { title: message.title, body: message.body, sound: 'default',
                data: { kind: 'by_the_way', scheduledFor, destination: note ? 'daily_note' : 'chat' } },
              trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(scheduledFor) },
            });
            if (queued === id) count++;
          } catch { /* Keep every existing date, even if iOS won't append more. */ }
        }
        return count > 0 ? { ok: true, scheduled: count } : { ok: false, reason: 'schedule-failed' };
      } catch {
        return { ok: false, reason: 'schedule-failed' };
      }
  }

  /** Subscribe to taps on a system notification so callers can reconcile or
   * route immediately, including when the app was already in memory. */
  static addResponseListener(listener: (data: Record<string, unknown>) => void) {
    if (Platform.OS === 'web') return null;
    return Notifications.addNotificationResponseReceivedListener((response) => {
      const data = response.notification.request.content.data;
      listener(data && typeof data === 'object'
        ? { ...(data as Record<string, unknown>), ...(Platform.OS === 'ios' && data.kind === 'daily_note_check_in' ? { checkInDelivery: response.notification.date } : {}) }
        : {});
    });
  }

  /** Read a notification tap that launched the app from a cold start. */
  static async getLastResponseData(): Promise<Record<string, unknown> | null> {
    if (Platform.OS === 'web') return null;
    try {
      const response = await Notifications.getLastNotificationResponseAsync();
      const data = response?.notification.request.content.data;
      return data && typeof data === 'object'
        ? { ...(data as Record<string, unknown>), ...(Platform.OS === 'ios' && data.kind === 'daily_note_check_in' ? { checkInDelivery: response?.notification.date } : {}) }
        : null;
    } catch {
      return null;
    }
  }

  /** Clear a cold-start response after the app has consumed its route. Without
   * this, a failed scheduled task could be retried again on every relaunch. */
  static clearLastResponse() {
    if (Platform.OS === 'web') return;
    try {
      Notifications.clearLastNotificationResponse();
    } catch {
      // Some native implementations may not expose this API; routing still
      // remains guarded by the task status and the in-memory duplicate check.
    }
  }

  static async init() {
    if (Platform.OS === 'web') return;
    if (Platform.OS === 'android' && !useAppSettingsStore.getState().pushNotifications) return;

    // Preserve Android's existing startup permission behavior. iOS requests
    // permission contextually when the user schedules work or enables alerts.
    if (Platform.OS === 'android' && !(await this.requestPermission())) {
      console.warn('[Notifications] Permission denied');
      return;
    }

    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('responses', {
        name: 'Responses',
        importance: Notifications.AndroidImportance.HIGH,
        sound: 'default',
        vibrationPattern: [0, 150, 100, 150],
        lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
      }).catch((err) => console.warn('[Notifications] Failed to configure response channel:', err));
    }

    if (!notificationHandlerConfigured) {
      Notifications.setNotificationHandler({
        handleNotification: async () => {
          const show = Platform.OS !== 'ios' || useAppSettingsStore.getState().pushNotifications;
          return { shouldShowAlert: show, shouldPlaySound: show, shouldSetBadge: show,
            shouldShowBanner: show, shouldShowList: show };
        },
      });
      notificationHandlerConfigured = true;
    }
    if (!pushTokenListenerRegistered) {
      Notifications.addPushTokenListener((event) => {
        if (Platform.OS === 'android') {
          // Preserve the APK's established token listener behavior in this
          // iOS-focused migration change.
          cachedAndroidPushToken = event.data || null;
          return;
        }
        // A rotated native token makes the associated Expo token stale. Fetch
        // the new Expo token the next time a durable job needs push delivery.
        cachedExpoPushToken = undefined;
      });
      pushTokenListenerRegistered = true;
    }
  }

  /** Ask for permission only when the user starts a notification-dependent action. */
  static async requestPermission(): Promise<boolean> {
    if (Platform.OS === 'web') return false;
    try {
      let permission = await Notifications.getPermissionsAsync();
      if (permission.status !== 'granted' && permission.canAskAgain) {
        permission = await Notifications.requestPermissionsAsync();
      }
      return permission.status === 'granted';
    } catch (err) {
      console.warn('[Notifications] Failed to check permission:', err);
      return false;
    }
  }

  /** Check existing permission without prompting. Used to restore reminders
   * after users enable notifications later in the system Settings app. */
  static async hasPermission(): Promise<boolean> {
    if (Platform.OS === 'web') return false;
    try {
      return (await Notifications.getPermissionsAsync()).status === 'granted';
    } catch (err) {
      console.warn('[Notifications] Failed to read permission:', err);
      return false;
    }
  }

  /** Pending local notifications, or null if iOS could not return the queue. */
  static async getScheduledNotificationIds(): Promise<Set<string> | null> {
    if (Platform.OS === 'web') return new Set();
    try {
      const scheduled = await Notifications.getAllScheduledNotificationsAsync();
      return new Set(scheduled.map((item) => item.identifier));
    } catch (err) {
      console.warn('[Notifications] Failed to inspect scheduled notifications:', err);
      return null;
    }
  }

  /** Returns an Expo push token only when permission is already granted.
   * Ordinary chat sends must not trigger a notification permission prompt;
   * scheduling flows request it contextually before attempting reminders. */
  static async getPushToken(): Promise<string | undefined> {
    if (Platform.OS === 'web') return undefined;
    if (!useAppSettingsStore.getState().pushNotifications) return undefined;
    if (Platform.OS === 'android' && cachedAndroidPushToken !== undefined) {
      return cachedAndroidPushToken || undefined;
    }
    try {
      const projectId = Constants.expoConfig?.extra?.eas?.projectId || Constants.easConfig?.projectId;
      if (Platform.OS === 'android' && (!projectId || (await Notifications.getPermissionsAsync()).status !== 'granted')) {
        cachedAndroidPushToken = null;
        return undefined;
      }
      const permissionGranted = (await Notifications.getPermissionsAsync()).status === 'granted';
      if (!permissionGranted) {
        if (Platform.OS === 'android') cachedAndroidPushToken = null;
        else cachedExpoPushToken = null;
        return undefined;
      }
      if (Platform.OS === 'android' && cachedAndroidPushToken) return cachedAndroidPushToken;
      if (Platform.OS === 'ios' && !useAppSettingsStore.getState().pushNotifications) return undefined;
      if (cachedExpoPushToken) return cachedExpoPushToken;
      if (!projectId) {
        if (Platform.OS === 'android') cachedAndroidPushToken = null;
        else cachedExpoPushToken = null;
        return undefined;
      }
      const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
      if (Platform.OS === 'android') cachedAndroidPushToken = token || null;
      else cachedExpoPushToken = token || null;
      if (Platform.OS === 'ios' && !useAppSettingsStore.getState().pushNotifications) return undefined;
      return token || undefined;
    } catch (err) {
      if (Platform.OS === 'android') cachedAndroidPushToken = null;
      else cachedExpoPushToken = null;
      console.warn('[Notifications] Failed to obtain push token:', err);
      return undefined;
    }
  }

  // Schedule rotating by-the-way notifications every three hours.
  static async scheduleByTheWayNotifications(enabled: boolean = true): Promise<boolean> {
    return (await this.scheduleByTheWayNotificationsWithResult(enabled)).ok;
  }

  /** Detailed result for settings UI; a denied permission is different from a
   * granted permission where iOS could not queue any requests. */
  static async scheduleByTheWayNotificationsWithResult(
    enabled: boolean = true,
  ): Promise<NotificationScheduleResult> {
    if (Platform.OS === 'web') return { ok: false, reason: 'unsupported' };

    if (Platform.OS === 'ios') return serializeIosTips(() => this.scheduleIosHelpfulTips(enabled));

    // Remove only this feature's scheduled tips. A global cancel would also
    // delete task reminders and other app-owned local notifications.
    const scheduled = await Notifications.getAllScheduledNotificationsAsync().catch(() => []);
    const tips = scheduled.filter((item) => item.content.data && (item.content.data as Record<string, unknown>).kind === 'by_the_way');

    if (!enabled) {
      await Promise.all(tips.map((item) => Notifications.cancelScheduledNotificationAsync(item.identifier).catch(() => {})));
      return { ok: true, scheduled: 0 };
    }
    if (!useAppSettingsStore.getState().pushNotifications) return { ok: false, reason: 'permission-denied' };
    const permission = await Notifications.getPermissionsAsync().catch(() => ({ status: 'undetermined' as const }));
    if (permission.status !== 'granted' && !(await this.requestPermission())) return { ok: false, reason: 'permission-denied' };
    // Do not reset the notification clock every time the app opens. Refill the
    // rolling queue only after half of its three-hour reminders have fired.
    if (tips.length >= 8) return { ok: true, scheduled: tips.length };
    await Promise.all(tips.map((item) => Notifications.cancelScheduledNotificationAsync(item.identifier).catch(() => {})));

    // Keep a short rolling queue so reminders do not crowd out scheduled-task
    // notifications in iOS's finite pending-notification queue.
    const intervalSeconds = 3 * 60 * 60;
    const notificationCount = 16;

    let scheduledCount = 0;
    for (let i = 0; i < notificationCount; i++) {
      const message = NOTIFICATION_MESSAGES[i % NOTIFICATION_MESSAGES.length];
      const triggerSeconds = intervalSeconds * (i + 1);

      try {
        await Notifications.scheduleNotificationAsync({
          content: {
          title: message.title,
          body: message.body,
          sound: 'default',
          channelId: 'responses',
          badge: 1,
          data: { kind: 'by_the_way' },
          } as Notifications.NotificationContentInput,
          trigger: {
            type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
            seconds: triggerSeconds,
          },
        });
        scheduledCount += 1;
      } catch (err) {
        console.warn('[Notifications] Failed to schedule notification:', err);
      }
    }
    return scheduledCount > 0
      ? { ok: true, scheduled: scheduledCount }
      : { ok: false, reason: 'schedule-failed' };
  }

  // Send immediate system notification (e.g., task completed, agent ready)
  static async sendSystemNotification(notification: SystemNotification): Promise<boolean> {
    if (Platform.OS === 'web') return false;
    if (!useAppSettingsStore.getState().pushNotifications) return false;

    try {
      // A response completing is not itself a consent gesture. Request access
      // in task scheduling or the notification settings control; all other
      // notifications use only permission the user has already granted.
      if (!(await this.hasPermission())) return false;
      await Notifications.scheduleNotificationAsync({
        content: {
          title: notification.title,
          body: notification.body,
          sound: 'default',
          channelId: 'responses',
          badge: 1,
          data: notification.data || {},
        } as Notifications.NotificationContentInput,
        trigger: { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: 1 },
      });
      return true;
    } catch (err) {
      console.warn('[Notifications] Failed to send system notification:', err);
      return false;
    }
  }

  // System notification helpers
  static notifyTaskCompleted(_taskName: string, taskId?: string, conversationId?: string) {
    const isAndroid = Platform.OS === 'android';
    return this.sendSystemNotification({
      type: 'task_completed',
      title: 'Task completed',
      body: isAndroid ? `"${_taskName}" has finished running.` : 'A scheduled task finished. Open Expert AI to view the result.',
      data: isAndroid ? {} : {
        type: 'task_completed',
        ...(taskId ? { taskId } : {}),
        ...(conversationId ? { conversationId } : {}),
      },
    });
  }

  static notifyTaskFailed(_taskName: string, _reason?: string, taskId?: string, conversationId?: string) {
    const isAndroid = Platform.OS === 'android';
    return this.sendSystemNotification({
      type: 'task_failed',
      title: isAndroid ? 'Task failed' : 'Task needs attention',
      body: isAndroid ? `"${_taskName}" encountered an error${_reason ? `: ${_reason}` : ''}.` : 'A scheduled task could not finish. Open Expert AI to review it.',
      data: isAndroid ? {} : {
        type: 'task_failed',
        ...(taskId ? { taskId } : {}),
        ...(conversationId ? { conversationId } : {}),
      },
    });
  }

  static notifyAgentReady(_workspaceName: string) {
    return this.sendSystemNotification({
      type: 'agent_ready',
      title: 'Agent ready',
      body: Platform.OS === 'android' ? `Your agent in "${_workspaceName}" is ready to chat.` : 'Your connected agent is ready. Open Expert AI to continue.',
    });
  }

  static notifyComplexQuery() {
    return this.sendSystemNotification({
      type: 'high_complexity_query',
      title: 'Processing complex query',
      body: 'This might take a bit longer - we\'re working on it.',
    });
  }

  static notifyResponseReady() {
    return this.sendSystemNotification({
      type: 'response_ready',
      title: 'Response ready',
      body: 'Tap to see the full answer.',
    });
  }

  static notifyResponseFailed(conversationId?: string) {
    return this.sendSystemNotification({
      type: 'response_failed',
      title: 'Response needs attention',
      body: 'A response could not finish. Open Expert AI to review or retry it.',
      data: {
        type: 'response_failed',
        ...(conversationId ? { conversationId } : {}),
      },
    });
  }

  // ---- Scheduled tasks -----------------------------------------------------
  // Legacy/local fallback for scheduled tasks. Durable tasks created through
  // simple-chat are executed by the gateway and use its completion push; this
  // reminder remains available when the gateway cannot accept a job.
  static async scheduleTaskReminder(
    taskId: string,
    _prompt: string,
    whenMs: number,
  ): Promise<string | null> {
    if (Platform.OS === 'web') return null;
    const schedule = () => this.enqueueTaskReminder(taskId, _prompt, whenMs);
    return Platform.OS === 'ios' ? serializeIosTaskAlarm(schedule) : schedule();
  }

  private static async enqueueTaskReminder(taskId: string, _prompt: string, whenMs: number): Promise<string | null> {
    if (!useAppSettingsStore.getState().pushNotifications) return null;
    const when = new Date(whenMs);
    if (when.getTime() <= Date.now()) return null; // past
    try {
      if (Platform.OS === 'ios' && !(await this.hasPermission())) return null;
      return await Notifications.scheduleNotificationAsync({
        content: {
          title: '⏰ Scheduled task is due',
          body: Platform.OS === 'android'
            ? (_prompt.length > 90 ? `${_prompt.slice(0, 90)}…` : _prompt)
            : 'Open Expert AI to review your scheduled task in Planner.',
          sound: 'default',
          data: Platform.OS === 'android'
            ? { kind: 'scheduled_task', taskId }
            : { kind: 'scheduled_task', taskId, scheduledFor: String(whenMs) },
        },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: when },
      });
    } catch (err) {
      console.warn('[Notifications] Failed to schedule task reminder:', err);
      return null;
    }
  }

  static async cancelScheduled(notificationId: string | null | undefined) {
    if (!notificationId || Platform.OS === 'web') return;
    try {
      await Notifications.cancelScheduledNotificationAsync(notificationId);
    } catch {
      /* already fired or cancelled */
    }
  }

  // Get a random by-the-way message (for testing)
  static getRandomMessage() {
    return NOTIFICATION_MESSAGES[Math.floor(Math.random() * NOTIFICATION_MESSAGES.length)];
  }

  // Get all messages (for debugging/admin)
  static getAllMessages() {
    return NOTIFICATION_MESSAGES;
  }
}
