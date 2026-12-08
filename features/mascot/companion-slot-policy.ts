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

export function companionSlotPose(busy: boolean): 'idle' | 'working' {
  return busy ? 'working' : 'idle';
}

export type CompanionSurface = 'simple-chat' | 'agent-cloud';
export type CompanionAnchor = { x: number; y: number };
export const DEFAULT_COMPANION_ANCHOR: CompanionAnchor = { x: .5, y: .1 };
export const COMPANION_HITBOX = 48;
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

export function companionTravel(width: number, height: number) {
  if (!Number.isFinite(width) || !Number.isFinite(height)) return null;
  const x = width - COMPANION_HITBOX - PADDING * 2;
  const y = height - COMPANION_HITBOX - COMPANION_NAME_HEIGHT - PADDING * 2;
  return x >= 0 && y >= 0 ? { x, y } : null;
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
