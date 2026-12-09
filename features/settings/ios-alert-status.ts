export type IosAlertPermission = 'allowed' | 'limited' | 'not-requested' | 'blocked' | 'check-unavailable';
export type IosRegistrationCheck = 'registered' | 'unavailable' | 'timeout';

export function iosAlertStatus(appEnabled: boolean, permission: IosAlertPermission | null) {
  if (!appEnabled) return 'Expert AI alerts are paused in app settings.';
  if (!permission) return 'Checking iPhone notification permission…';
  if (permission === 'check-unavailable') return 'Could not check iPhone notification permission. Try reopening Settings.';
  if (permission === 'blocked') return 'iPhone notification permission is off. Open iPhone Settings to allow alerts.';
  if (permission === 'not-requested') return 'iPhone notification permission has not been requested. Enable alerts from the task or app settings.';
  if (permission === 'limited') return 'iPhone allows limited notifications. Alerts may arrive quietly in Notification Center.';
  return 'iPhone notification permission is on. This does not confirm task result delivery.';
}

export function registrationMessage(result: IosRegistrationCheck) {
  if (result === 'registered') return 'This iPhone is registered for result alerts. No test push was sent, so delivery is not verified.';
  if (result === 'timeout') return 'The registration check timed out. You can still see results in Planner and Chat History.';
  return 'Expert AI could not register this iPhone for result alerts. Local reminders may still work; check Planner and Chat History for results.';
}

// Caller checks local preferences and OS permission first. Only returns an
// outcome, never stores/exposes the push token or sends a notification.
export async function checkIosRegistration(
  getToken: () => Promise<string | undefined>, timeoutMs = 5_000,
): Promise<IosRegistrationCheck> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.resolve().then(getToken)
        .then((token): IosRegistrationCheck => /^(?:Exponent|Expo)PushToken\[[A-Za-z0-9_-]+\]$/.test(token ?? '')
          ? 'registered' : 'unavailable', (): IosRegistrationCheck => 'unavailable'),
      new Promise<IosRegistrationCheck>(resolve => { timer = setTimeout(() => resolve('timeout'), timeoutMs); }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
