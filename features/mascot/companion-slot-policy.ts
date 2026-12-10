export function shouldShowCompanionSlot({ native, focused, active, blocked, keyboard, hidden }: {
  native: boolean;
  focused: boolean;
  active: boolean;
  blocked: boolean;
  keyboard: boolean;
  hidden: boolean | null;
}) {
  return native && focused && active && !blocked && !keyboard && hidden === false;
}

export function companionSlotPose(busy: boolean, voiceListening = false, agentThinking = false): 'idle' | 'working' | 'loading' | 'thinking' {
  // The native pack calls the wing-spread flying loop 'loading'.
  return voiceListening ? 'loading' : busy ? (agentThinking ? 'thinking' : 'working') : 'idle';
}

export type CompanionSurface = 'simple-chat' | 'agent-cloud' | 'agent-computer';
export type CompanionAnchor = { x: number; y: number };
export const DEFAULT_COMPANION_ANCHOR: CompanionAnchor = { x: .5, y: .1 };
export const COMPANION_HITBOX = 48;
const COMPANION_COMFORT_SIZE = 68;
export const IOS_OWL_SIZE_KEY = 'expert-ai.ios.owl-size.v1';
export const IOS_OWL_SIZES = { Small: 68, Medium: 88, Large: 108 } as const;
export type IosOwlSize = keyof typeof IOS_OWL_SIZES;

export function parseIosOwlSize(value: string | null): IosOwlSize {
  return value === 'Small' || value === 'Large' ? value : 'Medium';
}

export function companionStatus(busy: boolean, voiceListening: boolean) {
  return voiceListening ? 'Listening' : busy ? 'Thinking' : 'Ready';
}
export const COMPANION_NAME_HEIGHT = 16;
const PADDING = 8;

const clampUnit = (n: number, fallback: number) => Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : fallback;

export function parseCompanionAnchor(raw: string | null): CompanionAnchor {
  try {
    const value = JSON.parse(raw || 'null');
    if (value && typeof value.x === 'number' && typeof value.y === 'number') {
      return { x: clampUnit(value.x, DEFAULT_COMPANION_ANCHOR.x), y: clampUnit(value.y, DEFAULT_COMPANION_ANCHOR.y) };
    }
  } catch { /* Ignore malformed device-local preferences. */ }
  return DEFAULT_COMPANION_ANCHOR;
}

export function companionTravel(width: number, height: number, spriteSize = COMPANION_HITBOX) {
  if (!Number.isFinite(width) || !Number.isFinite(height)) return null;
  const x = width - spriteSize - PADDING * 2;
  const y = height - spriteSize - COMPANION_NAME_HEIGHT - PADDING * 2;
  return x >= 0 && y >= 0 ? { x, y } : null;
}

export function companionSpriteSize(surface: CompanionSurface, width: number, height: number, iosSize?: IosOwlSize) {
  if (iosSize) {
    return [IOS_OWL_SIZES[iosSize], COMPANION_COMFORT_SIZE, COMPANION_HITBOX]
      .find(size => companionTravel(width, height, size)) ?? COMPANION_HITBOX;
  }
  // Bigger in Simple Chat, but fall back instead of disappearing when the keyboard squeezes the viewport.
  return surface === 'simple-chat' && companionTravel(width, height, COMPANION_COMFORT_SIZE)
    ? COMPANION_COMFORT_SIZE : COMPANION_HITBOX;
}

export function companionOffsets(anchor: CompanionAnchor, travel: CompanionAnchor) {
  return { left: PADDING + anchor.x * travel.x, top: PADDING + anchor.y * travel.y };
}

export function companionDragAnchor(anchor: CompanionAnchor, travel: CompanionAnchor, dx: number, dy: number): CompanionAnchor {
  return {
    x: travel.x > 0 ? clampUnit(anchor.x + dx / travel.x, anchor.x) : anchor.x,
    y: travel.y > 0 ? clampUnit(anchor.y + dy / travel.y, anchor.y) : anchor.y,
  };
}
