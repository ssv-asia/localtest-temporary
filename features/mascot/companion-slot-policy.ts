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
