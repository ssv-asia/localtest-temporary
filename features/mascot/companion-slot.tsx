import { useIsFocused } from '@react-navigation/native';
import { Image } from 'expo-image';
import * as SecureStore from 'expo-secure-store';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, AppState, Keyboard, PanResponder, Platform, StyleSheet, Text, View } from 'react-native';

import { cleanOwlName, OWL_NAME_STORAGE_KEY } from './owl-name';
import { COMPANION_HITBOX, COMPANION_NAME_HEIGHT, DEFAULT_COMPANION_ANCHOR, companionDragAnchor, companionOffsets, companionSlotPose, companionTravel, parseCompanionAnchor, shouldShowCompanionSlot, type CompanionAnchor, type CompanionSurface } from './companion-slot-policy';

export const COMPANION_ENABLED_KEY = 'expert-ai.android.companion-hidden.v1'; // Preserve the Android preference.
const frames = {
  idle: { motion: require('./motion/idle.webp'), still: require('./motion/idle-still.webp') },
  working: { motion: require('./motion/working.webp'), still: require('./motion/working-still.webp') },
} as const;

const MOVE_ACTIONS = [
  { name: 'moveLeft', label: 'Move left' }, { name: 'moveRight', label: 'Move right' },
  { name: 'moveUp', label: 'Move up' }, { name: 'moveDown', label: 'Move down' },
  { name: 'resetPosition', label: 'Reset position' },
];

type SlotProps = { surface: CompanionSurface; blocked: boolean; busy: boolean; foregroundColor: string };

// Wrap just the measured message viewport. The header, composer, sheets, and
// editors are not part of the touch surface; web does not get a native overlay.
export function CompanionSlot({ children, ...props }: SlotProps & { children: ReactNode }) {
  if (Platform.OS !== 'ios' && Platform.OS !== 'android') return <>{children}</>;
  return <View style={styles.viewport}>{children}<CompanionOverlay {...props} /></View>;
}

function CompanionOverlay({ blocked, busy, foregroundColor, surface }: SlotProps) {
  const focused = useIsFocused();
  const native = Platform.OS === 'ios' || Platform.OS === 'android';
  const [hidden, setHidden] = useState<boolean | null>(null);
  const [active, setActive] = useState(AppState.currentState === 'active');
  const [keyboard, setKeyboard] = useState(Keyboard.isVisible());
  const [reduceMotion, setReduceMotion] = useState(true);
  const [name, setName] = useState('');
  const [bounds, setBounds] = useState({ width: 0, height: 0 });
  const [anchor, setAnchor] = useState<CompanionAnchor | null>(null);
  const [preview, setPreview] = useState<CompanionAnchor | null>(null);
  const positionKey = 'expert-ai.companion-position.v1.' + surface;
  const pendingPositionWrite = useRef(Promise.resolve());
  const travel = useMemo(() => companionTravel(bounds.width, bounds.height), [bounds.width, bounds.height]);
  const visible = shouldShowCompanionSlot({ native, focused, active, blocked, keyboard, hidden });
  const latest = useRef({ visible, travel, anchor, positionKey });
  latest.current = { visible, travel, anchor, positionKey };
  const dragStart = useRef<{ travel: CompanionAnchor; anchor: CompanionAnchor } | null>(null);

  useEffect(() => {
    let current = true;
    void SecureStore.getItemAsync(positionKey).then(value => {
      if (current) setAnchor(parseCompanionAnchor(value));
    }).catch(() => { if (current) setAnchor(DEFAULT_COMPANION_ANCHOR); });
    return () => { current = false; };
  }, [positionKey]);

  useEffect(() => {
    if (!visible) {
      dragStart.current = null;
      setPreview(null);
      setBounds({ width: 0, height: 0 });
    }
  }, [visible]);

  const save = useMemo(() => (next: CompanionAnchor) => {
    setAnchor(next);
    const key = latest.current.positionKey;
    pendingPositionWrite.current = pendingPositionWrite.current
      .then(() => SecureStore.setItemAsync(key, JSON.stringify(next))).catch(() => {});
  }, []);
  const pan = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_event, gesture) => Math.hypot(gesture.dx, gesture.dy) >= 6,
    onPanResponderGrant: () => {
      const { travel: geometry, anchor: origin, visible: allowed } = latest.current;
      dragStart.current = allowed && geometry && origin ? { travel: geometry, anchor: origin } : null;
    },
    onPanResponderMove: (_event, gesture) => {
      const start = dragStart.current;
      if (start && latest.current.visible && latest.current.travel === start.travel) {
        setPreview(companionDragAnchor(start.anchor, start.travel, gesture.dx, gesture.dy));
      }
    },
    onPanResponderRelease: (_event, gesture) => {
      const start = dragStart.current;
      if (start && latest.current.visible && latest.current.travel === start.travel) {
        save(companionDragAnchor(start.anchor, start.travel, gesture.dx, gesture.dy));
      }
      dragStart.current = null;
      setPreview(null);
    },
    onPanResponderTerminate: () => { dragStart.current = null; setPreview(null); },
  }), [save]);

  useEffect(() => {
    if (!native) return;
    const app = AppState.addEventListener('change', state => setActive(state === 'active'));
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', () => setKeyboard(true));
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setKeyboard(false));
    let current = true;
    let motionChanged = false;
    const motionPreference = AccessibilityInfo.addEventListener('reduceMotionChanged', value => {
      motionChanged = true;
      setReduceMotion(value);
    });
    void AccessibilityInfo.isReduceMotionEnabled().then(value => {
      if (current && !motionChanged) setReduceMotion(value);
    }).catch(() => {});
    return () => { current = false; app.remove(); motionPreference.remove(); show.remove(); hide.remove(); };
  }, [native]);

  useEffect(() => {
    setHidden(null);
    if (!native || !focused || !active || blocked || keyboard) return;
    let current = true;
    void SecureStore.getItemAsync(COMPANION_ENABLED_KEY).then(value => {
      if (current) setHidden(value === 'true');
    }).catch(() => {});
    void SecureStore.getItemAsync(OWL_NAME_STORAGE_KEY).then(value => {
      if (current) setName(cleanOwlName(value ?? ''));
    }).catch(() => { if (current) setName(''); });
    return () => { current = false; };
  }, [native, focused, active, blocked, keyboard]);

  if (!visible) return null;
  const pose = companionSlotPose(busy);
  const frame = frames[pose];
  const frameKey = pose + (reduceMotion ? ':still' : ':motion');
  return (
    <View testID="in-app-companion-slot" pointerEvents="box-none" style={styles.overlay}
      onLayout={({ nativeEvent: { layout } }) => {
        setBounds(current => current.width === layout.width && current.height === layout.height
          ? current : { width: layout.width, height: layout.height });
      }}>
      {travel && anchor ? <View {...pan.panHandlers} style={[styles.position, companionOffsets(preview ?? anchor, travel)]}
        accessible accessibilityLabel={name || 'Owl companion'}
        accessibilityHint="Drag the owl to move it within this chat"
        accessibilityActions={MOVE_ACTIONS}
        onAccessibilityAction={({ nativeEvent: { actionName } }) => {
          const { anchor: current, travel: extent } = latest.current;
          if (!latest.current.visible || !current || !extent) return;
          if (actionName === 'resetPosition') { save(DEFAULT_COMPANION_ANCHOR); return; }
          const vector = actionName === 'moveLeft' ? [-40, 0] : actionName === 'moveRight' ? [40, 0]
            : actionName === 'moveUp' ? [0, -40] : actionName === 'moveDown' ? [0, 40] : null;
          if (vector) save(companionDragAnchor(current, extent, vector[0], vector[1]));
        }}>
        <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <CompanionFrame key={frameKey} frame={frame} still={reduceMotion} />
          {name ? <Text numberOfLines={1} style={[styles.name, { color: foregroundColor }]}>{name}</Text> : null}
        </View>
      </View> : null}
    </View>
  );
}

function CompanionFrame({ frame, still }: { frame: typeof frames.idle; still: boolean }) {
  const [displayed, setDisplayed] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  return <View style={styles.sprite}>
    {!displayed ? <Image source={frame.still} autoplay={false} contentFit="contain" transition={0} style={StyleSheet.absoluteFill} /> : null}
    {!still ? <Image source={frame.motion} autoplay={!still} cachePolicy="none" contentFit="contain" transition={0}
      onDisplay={() => { if (mounted.current) setDisplayed(true); }}
      style={[StyleSheet.absoluteFill, { opacity: displayed ? 1 : 0 }]} /> : null}
  </View>;
}

const styles = StyleSheet.create({
  viewport: { flex: 1, minHeight: 0, position: 'relative' },
  overlay: { ...StyleSheet.absoluteFillObject, overflow: 'hidden', zIndex: 1 },
  position: { position: 'absolute', width: COMPANION_HITBOX, height: COMPANION_HITBOX },
  sprite: { width: COMPANION_HITBOX, height: COMPANION_HITBOX },
  name: { fontSize: 10, lineHeight: COMPANION_NAME_HEIGHT, position: 'absolute',
    textAlign: 'center', left: -8, width: COMPANION_HITBOX + 16, top: COMPANION_HITBOX },
});
