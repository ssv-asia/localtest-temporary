/** Deterministic fast path for common natural-language reminder requests. */
export interface ScheduledTaskIntent {
  prompt: string;
  scheduledFor?: number;
}

const REQUEST_PREFIX = /^\s*(?:(?:please|kindly)\s+|i\s+(?:want|need)\s+(?:you\s+)?(?:to\s+)?|i\s+would\s+like\s+(?:you\s+)?(?:to\s+)?|(?:can|could|would)\s+(?:you|we)\s+)?(?:remind\s+me(?:\s+(?:to|that))?|set\s+(?:a\s+)?(?:task|reminder)(?:\s+to)?|(?:add|create|make)\s+(?:a\s+)?(?:scheduled\s+)?(?:task|reminder)(?:\s+for\s+me)?(?:\s+to)?|schedule(?:\s+(?:a\s+|the\s+)?(?:task|reminder))?(?:\s+for\s+me)?(?:\s+to)?|follow\s+up)\s*/i;
const WEEKDAY = '(?:sun(?:day)?|mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?)';
const WEEKDAY_INDEX: Record<string, number> = {
  sun: 0, sunday: 0, mon: 1, monday: 1, tue: 2, tues: 2, tuesday: 2,
  wed: 3, wednesday: 3, thu: 4, thur: 4, thurs: 4, thursday: 4,
  fri: 5, friday: 5, sat: 6, saturday: 6,
};

function localDate(year: number, month: number, day: number) {
  const date = new Date(year, month - 1, day, 0, 0, 0, 0);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
    ? date
    : null;
}

function parseDueTime(text: string, now: Date): number | undefined {
  const relative = text.match(/\b(?:in|after)\s+(\d+)\s*(minutes?|mins?|hours?|hrs?|days?|weeks?)\b/i);
  if (relative) {
    const amount = Number(relative[1]);
    const unit = relative[2].toLowerCase();
    const multiplier = unit.startsWith('min') ? 60_000 : unit.startsWith('h') ? 3_600_000 : unit.startsWith('w') ? 7 * 86_400_000 : 86_400_000;
    const result = now.getTime() + amount * multiplier;
    return result > now.getTime() + 5_000 ? result : undefined;
  }

  // Accept spoken 12-hour forms and explicit 24-hour times such as 19:00.
  const twelveHour = text.match(/\b(?:at\s*)?(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)\b/i);
  const twentyFourHour = text.match(/\b(?:at\s*)?([01]?\d|2[0-3]):([0-5]\d)\b/i);
  const dayWord = text.match(/\b(today|tomorrow|tonight)\b/i)?.[1]?.toLowerCase();
  const isoDate = text.match(/\b(?:on\s+)?(20\d{2})-(\d{1,2})-(\d{1,2})\b/i);
  const usDate = text.match(/\b(?:on\s+)?(\d{1,2})\/(\d{1,2})\/(20\d{2})\b/i);
  const weekday = text.match(new RegExp(`\\b(?:(next|this)\\s+)?(${WEEKDAY})\\b`, 'i'));
  if (!twelveHour && !twentyFourHour) return undefined;

  let hour: number;
  let minute: number;
  if (twelveHour) {
    const hour12 = Number(twelveHour[1]);
    minute = Number(twelveHour[2] || 0);
    if (hour12 < 1 || hour12 > 12 || minute > 59) return undefined;
    const meridiem = twelveHour[3].replace(/\./g, '').toLowerCase();
    hour = (hour12 % 12) + (meridiem === 'pm' ? 12 : 0);
  } else {
    hour = Number(twentyFourHour![1]);
    minute = Number(twentyFourHour![2]);
  }

  let due = new Date(now);
  if (isoDate) {
    const parsed = localDate(Number(isoDate[1]), Number(isoDate[2]), Number(isoDate[3]));
    if (!parsed) return undefined;
    due = parsed;
  } else if (usDate) {
    const parsed = localDate(Number(usDate[3]), Number(usDate[1]), Number(usDate[2]));
    if (!parsed) return undefined;
    due = parsed;
  } else if (dayWord === 'tomorrow') {
    due.setDate(due.getDate() + 1);
  } else if (weekday) {
    const name = weekday[2].toLowerCase();
    const target = WEEKDAY_INDEX[name];
    const delta = (target - now.getDay() + 7) % 7;
    due.setDate(due.getDate() + (delta === 0 ? 7 : delta));
  } else if (dayWord !== 'today' && dayWord !== 'tonight') {
    // A clock by itself is ambiguous; caller opens the custom time sheet.
    return undefined;
  }

  due.setHours(hour, minute, 0, 0);
  if (due.getTime() <= now.getTime() + 5_000 && !isoDate && !usDate && dayWord !== 'tomorrow' && !weekday) {
    due.setDate(due.getDate() + 1);
  }
  return due.getTime() > now.getTime() + 5_000 ? due.getTime() : undefined;
}

function extractTask(prompt: string): string {
  let task = prompt
    .replace(new RegExp(`\\b(?:(?:next|this)\\s+)?${WEEKDAY}\\b`, 'ig'), ' ')
    .replace(/\b(?:in|after)\s+\d+\s*(?:minutes?|mins?|hours?|hrs?|days?|weeks?)\b/ig, ' ')
    .replace(/\b(?:today|tomorrow|tonight)\b/ig, ' ')
    .replace(/\b(?:on\s+)?20\d{2}-\d{1,2}-\d{1,2}\b/ig, ' ')
    .replace(/\b(?:on\s+)?\d{1,2}\/\d{1,2}\/20\d{2}\b/ig, ' ')
    .replace(/\b(?:at\s*)?\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)\b/ig, ' ')
    .replace(/\b(?:at\s*)?(?:[01]?\d|2[0-3]):[0-5]\d\b/ig, ' ')
    .replace(/^\s*(?:for|on|at)\s+/i, ' ')
    .replace(/\b(?:please\s+)?remind\s+me(?:\s+(?:to|for))?\s*/i, ' ')
    .replace(/\b(?:scheduled\s+)?(?:task|reminder)\s+(?:for\s+me\s+)?(?:to\s+)?/i, ' ')
    .replace(/^\s*(?:to|that|for|on|at)\s+/i, ' ')
    .replace(/^[\s,;:.-]+|[\s,;:.-]+$/g, '')
    .trim();
  // If a scheduling clause precedes the action, discard the empty clause left behind.
  task = task.replace(/^\s*(?:me\s+)?(?:for\s+)?/i, '').trim();
  return task;
}

export function parseScheduledTaskIntent(input: string, now = new Date()): ScheduledTaskIntent | null {
  // Adding a task to a note is a note-edit request, not a scheduled run.
  if (/\b(?:daily\s+notes?|journal)\b/i.test(input) && !/\b(?:schedule|scheduled|remind(?:er)?)\b/i.test(input)) return null;
  const match = REQUEST_PREFIX.exec(input);
  if (!match) return null;
  const remainder = input.slice(match[0].length).trim();
  const prompt = extractTask(remainder);
  // An explicit but incomplete scheduling request should open the task sheet
  // with an editable blank prompt. Letting it fall through to the LLM can turn
  // "schedule a task" into prose in the user's daily note without creating a
  // task record.
  return { prompt, scheduledFor: parseDueTime(input, now) };
}
