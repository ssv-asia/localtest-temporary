import { useIsFocused } from '@react-navigation/native';
import { Image } from 'expo-image';
import * as SecureStore from 'expo-secure-store';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, Keyboard, Platform, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { cleanOwlName, OWL_NAME_STORAGE_KEY } from './owl-name';
import { companionSlotPose, shouldShowCompanionSlot } from './companion-slot-policy';

export const COMPANION_ENABLED_KEY = 'expert-ai.android.companion-hidden.v1'; // Preserve the Android preference.
const frames = {
  idle: { motion: require('./motion/idle.webp'), still: require('./motion/idle-still.webp') },
  working: { motion: require('./motion/working.webp'), still: require('./motion/working-still.webp') },
} as const;

// In-flow and display-only: this slot never steals gestures or starts a voice session.
export function CompanionSlot({ blocked, busy, foregroundColor, style }: {
  blocked: boolean;
  busy: boolean;
  foregroundColor: string;
  style?: StyleProp<ViewStyle>;
}) {
  const focused = useIsFocused();
  const native = Platform.OS === 'ios' || Platform.OS === 'android';
  const [hidden, setHidden] = useState<boolean | null>(null);
  const [active, setActive] = useState(AppState.currentState === 'active');
  const [keyboard, setKeyboard] = useState(Keyboard.isVisible());
  const [reduceMotion, setReduceMotion] = useState(true);
  const [name, setName] = useState('');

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

  if (!shouldShowCompanionSlot({ native, focused, active, blocked, keyboard, hidden })) return null;
  const pose = companionSlotPose(busy);
  const frame = frames[pose];
  const frameKey = pose + (reduceMotion ? ':still' : ':motion');
  return (
    <View testID="in-app-companion-slot" pointerEvents="none" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={[styles.slot, style]}>
      <CompanionFrame key={frameKey} frame={frame} still={reduceMotion} />
      {name ? <Text numberOfLines={1} style={[styles.name, { color: foregroundColor }]}>{name}</Text> : null}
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
  slot: { alignItems: 'center', justifyContent: 'center', alignSelf: 'center', flexDirection: 'row', columnGap: 4 },
  sprite: { width: 48, height: 48 },
  name: { fontSize: 11, flexShrink: 1, maxWidth: 124 },
});
