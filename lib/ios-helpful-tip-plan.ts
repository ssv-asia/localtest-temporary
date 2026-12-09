export const IOS_TIP_CADENCE_MS = 2 * 24 * 60 * 60 * 1000;
export const IOS_TIP_LIMIT = 4;
const IOS_ALL_REQUEST_BUDGET = 48; // Reserve space in iOS's finite queue for user reminders.
const ID_PREFIX = 'expert-ai.ios.helpful-tip.v3.';
export type ExistingIosNotification = { identifier: string; content: { data?: Record<string, unknown> } };

export function isHelpfulTip(request: ExistingIosNotification) {
  return request.content.data?.kind === 'by_the_way';
}

export function iosTipDate(request: ExistingIosNotification) {
  const time = request.content.data?.scheduledFor;
  return typeof time === 'number' && Number.isSafeInteger(time) && request.identifier === ID_PREFIX + time ? time : null;
}

export function iosTipSchedule(now: number, pending: ExistingIosNotification[]) {
  const tips = pending.filter(isHelpfulTip);
  const allowed = Math.max(0, Math.min(IOS_TIP_LIMIT - tips.length, IOS_ALL_REQUEST_BUDGET - pending.length));
  const latest = tips.reduce((end, tip) => Math.max(end, iosTipDate(tip) ?? 0), now);
  const time = new Date(latest);
  const plan = [];
  for (let i = 0; i < allowed; i++) {
    time.setDate(time.getDate() + 2);
    time.setHours(17, 0, 0, 0);
    const scheduledFor = time.getTime();
    plan.push({ id: ID_PREFIX + scheduledFor, scheduledFor });
  }
  return plan;
}
