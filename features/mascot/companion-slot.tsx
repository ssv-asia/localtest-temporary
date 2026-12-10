import { useIsFocused } from '@react-navigation/native';
import { Image } from 'expo-image';
import * as SecureStore from 'expo-secure-store';
import { createContext, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, AppState, Easing, Keyboard, PanResponder, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { cleanOwlName, OWL_NAME_STORAGE_KEY } from './owl-name';
import { IOS_OWL_SIZE_KEY, companionStatus, parseIosOwlSize, type IosOwlSize, COMPANION_NAME_HEIGHT, DEFAULT_COMPANION_ANCHOR, companionDragAnchor, companionOffsets, companionSlotPose, companionSpriteSize, companionTravel, parseCompanionAnchor, shouldShowCompanionSlot, type CompanionAnchor, type CompanionSurface } from './companion-slot-policy';

import { COMPANION_DOUBLE_DELAY_MS, COMPANION_REACTIONS, companionKeyboardBlocks, nextCompanionTapCount, nextCompanionReaction, type CompanionReaction } from './companion-gesture';

// Descendants such as the Agent landing can de-emphasize duplicate artwork.
export const CompanionDrawnContext = createContext(false);

export const COMPANION_ENABLED_KEY = 'expert-ai.android.companion-hidden.v1'; // Preserve the Android preference.
const frames = {
  idle: { motion: require('./motion/idle.webp'), still: require('./motion/idle-still.webp') },
  working: { motion: require('./motion/working.webp'), still: require('./motion/working-still.webp') },
  tap: { motion: require('./motion/tap.webp'), still: require('./motion/tap-still.webp') },
  success: { motion: require('./motion/success.webp'), still: require('./motion/success-still.webp') },
  thinking: { motion: require('./motion/thinking.webp'), still: require('./motion/thinking-still.webp') },
  loading: { motion: require('./motion/loading.webp'), still: require('./motion/loading-still.webp') },
  error: { motion: require('./motion/error.webp'), still: require('./motion/error-still.webp') },
  sleeping: { motion: require('./motion/sleeping.webp'), still: require('./motion/sleeping-still.webp') },
} as const;

const MOVE_ACTIONS = [
  { name: 'moveLeft', label: 'Move left' }, { name: 'moveRight', label: 'Move right' },
  { name: 'moveUp', label: 'Move up' }, { name: 'moveDown', label: 'Move down' },
  { name: 'resetPosition', label: 'Reset position' },
];

type SlotProps = {
  surface: CompanionSurface; blocked: boolean; busy: boolean; foregroundColor: string;
  voiceListening?: boolean; onVoiceShortcut?: () => void; onOpenSettings?: () => void;
  interactionBlocked?: boolean;
};

// Wrap just the measured message viewport. The header, composer, sheets, and
// editors are not part of the touch surface; web does not get a native overlay.
export function CompanionSlot({ children, ...props }: SlotProps & { children: ReactNode }) {
  const [companionDrawn, setCompanionDrawn] = useState(false);
  if (Platform.OS !== 'ios' && Platform.OS !== 'android') return <>{children}</>;
  const reportDrawn = Platform.OS === 'ios' && props.surface !== 'simple-chat' ? setCompanionDrawn : undefined;
  return <View style={styles.viewport}>
    {reportDrawn ? <CompanionDrawnContext.Provider value={companionDrawn}>{children}</CompanionDrawnContext.Provider> : children}
    <CompanionOverlay {...props} reportDrawn={reportDrawn} />
  </View>;
}

function CompanionOverlay({ blocked, busy, foregroundColor, surface, voiceListening = false, onVoiceShortcut, onOpenSettings, interactionBlocked = false, reportDrawn }: SlotProps & { reportDrawn?: (drawn: boolean) => void }) {
  const focused = useIsFocused();
  const native = Platform.OS === 'ios' || Platform.OS === 'android';
  const [hidden, setHidden] = useState<boolean | null>(null);
  const [active, setActive] = useState(AppState.currentState === 'active');
  const [keyboard, setKeyboard] = useState(Keyboard.isVisible());
  const [reduceMotion, setReduceMotion] = useState(true);
  const [name, setName] = useState('');
  const [iosSize, setIosSize] = useState<IosOwlSize>('Medium');
  const [bounds, setBounds] = useState({ width: 0, height: 0 });
  const [anchor, setAnchor] = useState<CompanionAnchor | null>(null);
  const [preview, setPreview] = useState<CompanionAnchor | null>(null);
  const positionKey = 'expert-ai.companion-position.v1.' + surface;
  const pendingPositionWrite = useRef(Promise.resolve());
  const spriteSize = companionSpriteSize(surface, bounds.width, bounds.height, Platform.OS === 'ios' ? iosSize : undefined);
  const travel = useMemo(() => companionTravel(bounds.width, bounds.height, spriteSize), [bounds.width, bounds.height, spriteSize]);
  const keyboardBlocks = companionKeyboardBlocks(surface, keyboard, Platform.OS === 'ios');
  const visible = shouldShowCompanionSlot({ native, focused, active, blocked, keyboard: keyboardBlocks, hidden });
  const companionDrawn = visible && !!travel && !!anchor;
  useLayoutEffect(() => {
    reportDrawn?.(companionDrawn);
  }, [companionDrawn, reportDrawn]);
  const canInteract = visible && !interactionBlocked;
  const latest = useRef({ visible: canInteract, travel, anchor, positionKey });
  latest.current = { visible: canInteract, travel, anchor, positionKey };
  const dragStart = useRef<{ travel: CompanionAnchor; anchor: CompanionAnchor } | null>(null);
  const gestures = Platform.OS === 'ios' && (surface === 'simple-chat' || !!onOpenSettings);
  const canPreview = gestures && canInteract && !busy && !voiceListening;
  const inputGate = useRef({ visible: canInteract, canPreview, busy, voiceListening, onVoiceShortcut });
  inputGate.current = { visible: canInteract, canPreview, busy, voiceListening, onVoiceShortcut };
  const [reaction, setReaction] = useState<{ current: CompanionReaction; at: number } | null>(null);
  const reactionIndex = useRef(0);
  const taps = useRef({ count: 0, at: 0 });
  const waitingForTriple = useRef<ReturnType<typeof setTimeout> | null>(null);
  const resetTaps = useCallback(() => {
    taps.current = { count: 0, at: 0 };
    if (waitingForTriple.current) clearTimeout(waitingForTriple.current);
    waitingForTriple.current = null;
  }, []);
  useEffect(() => resetTaps, [resetTaps]);
  useEffect(() => { if (!canInteract) resetTaps(); }, [canInteract, resetTaps]);
  useEffect(() => { if (!canPreview) setReaction(null); }, [canPreview]);
  useEffect(() => {
    if (!reaction) return;
    const timer = setTimeout(() => setReaction(null), reaction.current.ms);
    return () => clearTimeout(timer);
  }, [reaction]);
  const openSettings = () => {
    resetTaps();
    if (gestures && inputGate.current.visible && !inputGate.current.voiceListening) onOpenSettings?.();
  };
  const playNextAnimation = () => {
    if (inputGate.current.canPreview) setReaction({ current: nextCompanionReaction(reactionIndex.current++), at: Date.now() });
  };
  const handleTap = () => {
    if (!inputGate.current.visible || !gestures) return;
    const now = Date.now();
    const count = nextCompanionTapCount(taps.current.count, taps.current.at, now);
    taps.current = { count, at: now };
    if (count === 3) {
      resetTaps();
      playNextAnimation();
      return;
    }
    if (inputGate.current.canPreview) setReaction({ current: COMPANION_REACTIONS[0], at: now });
    // Wait through the third-tap window before touching the composer mic.
    if (count !== 2 || waitingForTriple.current) return;
    waitingForTriple.current = setTimeout(() => {
      resetTaps();
      const current = inputGate.current;
      if (current.visible && AppState.currentState === 'active' && (!current.busy || current.voiceListening)) {
        current.onVoiceShortcut?.();
      }
    }, COMPANION_DOUBLE_DELAY_MS);
  };

  useEffect(() => {
    let current = true;
    void SecureStore.getItemAsync(positionKey).then(value => {
      if (current) setAnchor(parseCompanionAnchor(value));
    }).catch(() => { if (current) setAnchor(DEFAULT_COMPANION_ANCHOR); });
    return () => { current = false; };
  }, [positionKey]);

  useEffect(() => {
    if (!canInteract) {
      dragStart.current = null;
      setPreview(null);
    }
    if (!visible) setBounds({ width: 0, height: 0 });
  }, [canInteract, visible]);

  const save = useMemo(() => (next: CompanionAnchor) => {
    setAnchor(next);
    const key = latest.current.positionKey;
    pendingPositionWrite.current = pendingPositionWrite.current
      .then(() => SecureStore.setItemAsync(key, JSON.stringify(next))).catch(() => {});
  }, []);
  const pan = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_event, gesture) => Math.hypot(gesture.dx, gesture.dy) >= 6,
    onPanResponderGrant: () => {
      resetTaps();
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
  }), [save, resetTaps]);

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
    if (!native || !focused || !active || blocked || keyboardBlocks) {
      setHidden(null);
      return;
    }
    // Settings has its own native modal touch shield. Keep the existing
    // sprite and geometry behind it; refresh prefs when dismissal completes.
    if (interactionBlocked) return;
    let current = true;
    void SecureStore.getItemAsync(COMPANION_ENABLED_KEY).then(value => {
      if (current) setHidden(value === 'true');
    }).catch(() => {});
    void SecureStore.getItemAsync(OWL_NAME_STORAGE_KEY).then(value => {
      if (current) setName(cleanOwlName(value ?? ''));
    }).catch(() => { if (current) setName(''); });
    if (Platform.OS === 'ios') {
      void SecureStore.getItemAsync(IOS_OWL_SIZE_KEY).then(value => {
        if (current) setIosSize(parseIosOwlSize(value));
      }).catch(() => {});
    }
    return () => { current = false; };
  }, [native, focused, active, blocked, keyboardBlocks, interactionBlocked]);

  const iosAgent = Platform.OS === 'ios' && surface !== 'simple-chat';
  const thinkingOffset = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!iosAgent || !companionDrawn || !busy || voiceListening || reduceMotion) return;
    // Keep activity visible even when iOS is still decoding the animated WebP.
    // Use the native driver and don't occupy a VirtualizedList interaction handle.
    const options = { duration: 680, easing: Easing.inOut(Easing.sin), useNativeDriver: true, isInteraction: false };
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(thinkingOffset, { ...options, toValue: -3 }),
      Animated.timing(thinkingOffset, { ...options, toValue: 0 }),
    ]));
    loop.start();
    return () => { loop.stop(); thinkingOffset.setValue(0); };
  }, [iosAgent, companionDrawn, busy, voiceListening, reduceMotion, thinkingOffset]);

  if (!visible) return null;
  const shownReaction = canPreview ? reaction : null;
  const pose = shownReaction?.current.pose ?? companionSlotPose(busy, voiceListening, iosAgent);
  const status = Platform.OS === 'ios' ? companionStatus(busy, voiceListening) : '';
  const frameKey = pose + (reduceMotion ? ':still' : ':' + (shownReaction?.at ?? 'live'));
  return (
    <View testID="in-app-companion-slot" pointerEvents={interactionBlocked ? 'none' : 'box-none'} style={styles.overlay}
      accessibilityElementsHidden={interactionBlocked} importantForAccessibility={interactionBlocked ? 'no-hide-descendants' : 'auto'}
      onLayout={({ nativeEvent: { layout } }) => {
        setBounds(current => current.width === layout.width && current.height === layout.height
          ? current : { width: layout.width, height: layout.height });
      }}>
      {travel && anchor ? <View {...pan.panHandlers} style={[styles.position, { width: spriteSize, height: spriteSize }, companionOffsets(preview ?? anchor, travel)]}
        accessible accessibilityLabel={(name || 'Owl companion') + (status ? ', ' + status : '')}
        accessibilityHint={onVoiceShortcut ? 'Drag to move. Double-tap to dictate, triple-tap for an animation, or hold for settings.'
          : gestures ? 'Drag to move. Triple-tap for an animation, or hold for settings.' : 'Drag to move the owl within this chat.'}
        accessibilityActions={gestures ? [...MOVE_ACTIONS, { name: 'animation', label: 'Preview owl animation' },
          ...(onVoiceShortcut ? [{ name: 'dictation', label: voiceListening ? 'Finish dictation' : 'Start dictation' }] : []),
          ...(onOpenSettings && !voiceListening ? [{ name: 'settings', label: 'Open companion settings' }] : [])] : MOVE_ACTIONS}
        onAccessibilityAction={({ nativeEvent: { actionName } }) => {
          const { anchor: current, travel: extent } = latest.current;
          if (!latest.current.visible || !current || !extent) return;
          if (actionName === 'settings') { openSettings(); return; }
          if (actionName === 'animation') { resetTaps(); playNextAnimation(); return; }
          if (actionName === 'dictation') { resetTaps(); onVoiceShortcut?.(); return; }
          if (actionName === 'resetPosition') { save(DEFAULT_COMPANION_ANCHOR); return; }
          const vector = actionName === 'moveLeft' ? [-40, 0] : actionName === 'moveRight' ? [40, 0]
            : actionName === 'moveUp' ? [0, -40] : actionName === 'moveDown' ? [0, 40] : null;
          if (vector) save(companionDragAnchor(current, extent, vector[0], vector[1]));
        }}>
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Pressable pointerEvents={gestures ? "auto" : "none"} accessible={false} onPress={gestures ? handleTap : undefined}
            onLongPress={gestures && onOpenSettings ? openSettings : undefined}>
            <Animated.View style={iosAgent ? { transform: [{ translateY: thinkingOffset }] } : undefined}>
              <CompanionFrame pose={pose} frameKey={frameKey} still={reduceMotion} size={spriteSize} />
            </Animated.View>
          </Pressable>
          {status ? <View pointerEvents="none" style={[styles.status, { top: spriteSize, width: spriteSize }]}>
            <Text testID="owl-status" adjustsFontSizeToFit minimumFontScale={0.8} numberOfLines={1} style={styles.statusText}>{status}</Text>
          </View> : name ? <View pointerEvents="none" style={StyleSheet.absoluteFill}><Text numberOfLines={1} style={[styles.name, { color: foregroundColor, width: spriteSize + 16, top: spriteSize }]}>{name}</Text></View> : null}
        </View>
      </View> : null}
    </View>
  );
}

function CompanionFrame({ pose, frameKey, still, size }: { pose: keyof typeof frames; frameKey: string; still: boolean; size: number }) {
  const request = useMemo(() => ({ pose, frameKey }), [pose, frameKey]);
  const latest = useRef(request);
  latest.current = request;
  const [displayed, setDisplayed] = useState<typeof request | null>(null);
  const waitingForFrame = displayed !== request;
  // Don't remount the whole sprite on reaction, voice, or Reduce Motion
  // changes. Keep the previous decoded pose until the new one can draw.
  const fallback = frames[displayed?.pose ?? pose].still;
  return <View pointerEvents="none" style={{ width: size, height: size }}>
    <Image accessible={false} source={fallback} autoplay={false} cachePolicy="memory" contentFit="contain" transition={0}
      style={[StyleSheet.absoluteFill, { opacity: waitingForFrame ? 1 : 0 }]} />
    <Image key={frameKey} accessible={false} source={still ? frames[pose].still : frames[pose].motion}
      autoplay={!still} cachePolicy={still ? "memory" : "none"} contentFit="contain" transition={0}
      onDisplay={() => { if (latest.current === request) setDisplayed(request); }}
      style={[StyleSheet.absoluteFill, { opacity: waitingForFrame ? 0 : 1 }]} />
  </View>;
}

const styles = StyleSheet.create({
  viewport: { flex: 1, minHeight: 0, position: 'relative' },
  overlay: { ...StyleSheet.absoluteFillObject, overflow: 'hidden', zIndex: 1 },
  position: { position: 'absolute' },
  status: { position: 'absolute', alignItems: 'center', height: COMPANION_NAME_HEIGHT },
  statusText: { color: '#fff', backgroundColor: '#242838', borderRadius: 6, overflow: 'hidden',
    paddingHorizontal: 4, fontSize: 11, fontWeight: '600', lineHeight: COMPANION_NAME_HEIGHT },
  name: { fontSize: 10, lineHeight: COMPANION_NAME_HEIGHT, position: 'absolute',
    textAlign: 'center', left: -8 },
});
