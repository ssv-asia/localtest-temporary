export const IOS_TIP_CADENCE_MS = 3 * 60 * 60 * 1000;
export const IOS_TIP_LIMIT = 16;
const IOS_ALL_REQUEST_BUDGET = 48; // Reserve space in iOS's finite queue for user reminders.
const ID_PREFIX = 'expert-ai.ios.helpful-tip.v2.';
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
  // Legacy interval notifications don't expose their absolute due date. Leave
  // the whole old series alone until it drains rather than firing new tips on
  // top of it or moving a soon-to-fire tip.
  if (tips.some((tip) => iosTipDate(tip) === null)) return [];
  const allowed = Math.max(0, Math.min(IOS_TIP_LIMIT - tips.length, IOS_ALL_REQUEST_BUDGET - pending.length));
  const horizon = now + IOS_TIP_LIMIT * IOS_TIP_CADENCE_MS;
  const latest = tips.reduce((end, tip) => Math.max(end, iosTipDate(tip) ?? 0), now);
  const plan = [];
  for (let next = latest + IOS_TIP_CADENCE_MS; plan.length < allowed && next <= horizon; next += IOS_TIP_CADENCE_MS) {
    plan.push({ id: ID_PREFIX + next, scheduledFor: next });
  }
  return plan;
}
