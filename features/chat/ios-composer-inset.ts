import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Keyboard, Platform, TextInput, useWindowDimensions, type KeyboardEvent, type KeyboardMetrics, type View } from 'react-native';

export type Rect = { x: number; y: number; width: number; height: number };

/** RN's iOS observer converts the keyboard's screen frame into key-window coordinates. */
export function iosComposerInset(view: Rect | null, keyboard: KeyboardMetrics | null, safeBottom: number) {
  const safe = Math.max(0, safeBottom);
  if (!view || !keyboard) return { bottom: safe, docked: false };
  const { screenX: x, screenY: y, width, height } = keyboard;
  const right = view.x + view.width;
  const bottom = view.y + view.height;
  // Keep floating/split/hardware keyboards from lifting the entire viewport.
  // Allow only a sub-point rounding difference at the measured window edges.
  if (![x, y, width, height, view.x, view.y, view.width, view.height].every(Number.isFinite) ||
    width <= 0 || height <= 0 || view.width <= 0 || view.height <= 0 ||
    x - view.x >= 1 || right - (x + width) >= 1 ||
    bottom - (y + height) >= 1 || bottom - y < 1) {
    return { bottom: safe, docked: false };
  }
  const overlap = Math.min(view.height, bottom - y);
  return { bottom: Math.max(safe, overlap), docked: overlap > safe };
}

export function useIosComposerInset(safeBottom: number, enabled = true) {
  const rootRef = useRef<View>(null);
  const viewport = useRef<Rect | null>(null);
  const frame = useRef<KeyboardMetrics | null>(null);
  const active = useRef(true);
  const measurement = useRef(0);
  const [layout, setLayout] = useState(() => iosComposerInset(null, null, safeBottom));
  const { width, height } = useWindowDimensions();
  const apply = useCallback((event?: KeyboardEvent) => {
    const next = iosComposerInset(viewport.current, active.current ? frame.current : null, safeBottom);
    if (event) Keyboard.scheduleLayoutAnimation(event);
    setLayout((previous) => previous.bottom === next.bottom && previous.docked === next.docked ? previous : next);
  }, [safeBottom]);
  const measure = useCallback(() => {
    if (Platform.OS !== 'ios' || !enabled) return;
    const epoch = ++measurement.current;
    rootRef.current?.measureInWindow((x, y, width, height) => {
      if (measurement.current !== epoch) return;
      viewport.current = { x, y, width, height };
      // Read the latest frame, not the frame that initiated the async measurement.
      apply();
    });
  }, [apply, enabled]);
  useEffect(() => {
    if (Platform.OS !== 'ios' || !enabled) return;
    measure();
    apply();
  }, [width, height, measure, apply, enabled]);
  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    if (!enabled) { frame.current = null; viewport.current = null; apply(); return; }
    active.current = !AppState.currentState || AppState.currentState === 'active';
    const change = (event: KeyboardEvent) => {
      if (!active.current || event.isEventFromThisApp === false) return;
      frame.current = event.endCoordinates;
      if (viewport.current) apply(event);
      else measure();
    };
    const hide = (event: KeyboardEvent) => {
      if (event.isEventFromThisApp === false) return;
      frame.current = null;
      apply(event);
    };
    const subscriptions = [
      Keyboard.addListener('keyboardWillShow', change),
      Keyboard.addListener('keyboardWillChangeFrame', change),
      Keyboard.addListener('keyboardDidShow', change),
      Keyboard.addListener('keyboardDidChangeFrame', change),
      Keyboard.addListener('keyboardWillHide', hide),
      Keyboard.addListener('keyboardDidHide', hide),
      AppState.addEventListener('change', (state) => {
        active.current = state === 'active';
        frame.current = active.current && TextInput.State.currentlyFocusedInput() ? Keyboard.metrics() ?? null : null;
        // Native events subsequently supersede the snapshot. No JS timeout or
        // geometry from the suspended viewport is used on the new screen.
        viewport.current = null;
        apply();
        if (active.current) measure();
      }),
    ];
    return () => {
      ++measurement.current;
      subscriptions.forEach((subscription) => subscription.remove());
    };
  }, [apply, measure, enabled]);
  return { rootRef, measure, ...layout };
}
