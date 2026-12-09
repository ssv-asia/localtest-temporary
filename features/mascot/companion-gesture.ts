export const COMPANION_VOICE_KEY = 'expert-ai.ios.companion-voice.v1';
export const COMPANION_TAP_WINDOW_MS = 300;
export const COMPANION_DOUBLE_DELAY_MS = COMPANION_TAP_WINDOW_MS + 20;

export function nextCompanionTapCount(count: number, last: number, now: number) {
  return last > 0 && now >= last && now - last <= COMPANION_TAP_WINDOW_MS ? Math.min(count + 1, 3) : 1;
}

export const COMPANION_REACTIONS = [
  { pose: 'tap', ms: 950 },
  { pose: 'success', ms: 1467 },
  { pose: 'thinking', ms: 1595 },
  { pose: 'working', ms: 933 },
  { pose: 'loading', ms: 667 },
  { pose: 'error', ms: 1233 },
  { pose: 'sleeping', ms: 3100 },
  { pose: 'idle', ms: 5300 },
] as const;
export type CompanionReaction = (typeof COMPANION_REACTIONS)[number];
export function nextCompanionReaction(index: number) {
  return COMPANION_REACTIONS[index % COMPANION_REACTIONS.length];
}

export function companionKeyboardBlocks(surface: 'simple-chat' | 'agent-cloud' | 'agent-computer', visible: boolean, ios = false) {
  return !ios && surface !== 'simple-chat' && visible;
}
