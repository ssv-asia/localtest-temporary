import { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, PanResponder, Platform, Pressable, ScrollView, StyleSheet, Text, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Fonts } from '@/constants/theme';

const ROW = 30;
const THRESHOLD = 7;
const MAX_ROWS = 12;

function wrap(value: number, min: number, max: number) {
  const size = max - min + 1;
  return ((value - min) % size + size) % size + min;
}

type Props = {
  label: 'Hour' | 'Minute';
  min: number;
  max: number;
  value: number;
  color: string;
  lineColor: string;
  step?: number;
  onChange: (value: number) => void;
};

export function ScheduleTimeWheel(props: Props) {
  return Platform.OS === 'ios' ? <IosScheduleTimeWheel {...props} /> : <ResponderTimeWheel {...props} />;
}

type ScrollEvent = NativeSyntheticEvent<NativeScrollEvent>;

function IosScheduleTimeWheel({ label, min, max, value, color, lineColor, step = 1, onChange }: Props) {
  // Native UIKit scrolling is independent of JS responder capture, which can be
  // lost in an iOS modal. Three finite copies give native scrolling a full lap
  // in both directions without constantly moving the content under a finger.
  const slots = Math.max(1, Math.floor((max - min) / step) + 1);
  const center = (next: number) => slots + Math.max(0, Math.min(slots - 1, Math.round((next - min) / step)));
  const indexAt = (y: number) => Math.max(0, Math.min(slots * 3 - 1, Math.round(y / ROW)));
  const initialOffset = useRef({ x: 0, y: center(value) * ROW }).current;
  const scroll = useRef<ScrollView>(null);
  const active = useRef(false);
  const fallback = useRef<ReturnType<typeof setTimeout> | null>(null);
  const committed = useRef(value);
  const lastOffset = useRef(initialOffset.y);
  const [selection, setSelection] = useState(center(value));
  const rows = useMemo(() => Array.from({ length: slots * 3 }, (_, row) => min + (row % slots) * step), [slots,min,step]);
  const clearFallback = () => {
    if (fallback.current) clearTimeout(fallback.current);
    fallback.current = null;
  };
  useEffect(() => () => {
    if (fallback.current) clearTimeout(fallback.current);
  }, []);
  useEffect(() => {
    if (value === committed.current) return;
    active.current = false;
    if (fallback.current) clearTimeout(fallback.current);
    fallback.current = null;
    committed.current = value;
    const row = slots + Math.max(0, Math.min(slots - 1, Math.round((value - min) / step)));
    lastOffset.current = row * ROW;
    setSelection(row);
    scroll.current?.scrollTo({ y: row * ROW, animated: false });
  }, [value, slots, min, step]);

  const settle = (offset: number) => {
    if (!active.current || !Number.isFinite(offset)) return;
    active.current = false;
    clearFallback();
    const row = indexAt(offset);
    const next = rows[row];
    const previous = committed.current;
    committed.current = next;
    const recentered = center(next);
    lastOffset.current = recentered * ROW;
    setSelection(recentered);
    // A snap reaches the same numeral in the middle repeat; no visual jump.
    if (row !== recentered || Math.abs(offset - row * ROW) > 0.5) {
      scroll.current?.scrollTo({ y: recentered * ROW, animated: false });
    }
    if (next !== previous) onChange(next);
  };
  const adjust = (direction: number) => {
    active.current = false;
    clearFallback();
    const next = min + ((center(committed.current) % slots + direction + slots) % slots) * step;
    if (next === committed.current) return;
    committed.current = next;
    const row = center(next);
    lastOffset.current = row * ROW;
    setSelection(row);
    scroll.current?.scrollTo({ y: row * ROW, animated: false });
    onChange(next);
  };
  const unit = label.toLowerCase();
  return <View style={styles.column}>
    <Pressable accessibilityRole="button" accessibilityLabel={`Decrease ${unit}`} onPress={() => adjust(-1)} style={styles.button}>
      <Ionicons name="chevron-up" size={17} color={color} />
    </Pressable>
    <View accessible accessibilityRole="adjustable" accessibilityLabel={label} accessibilityValue={{ min, max, now: value }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(event) => {
        if (event.nativeEvent.actionName === 'increment') adjust(1);
        if (event.nativeEvent.actionName === 'decrement') adjust(-1);
      }} style={styles.window}>
      <ScrollView ref={scroll} testID={`ios-schedule-${unit}-wheel`} contentOffset={initialOffset}
        accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
        snapToInterval={ROW} snapToAlignment="start" decelerationRate="fast" bounces={false}
        showsVerticalScrollIndicator={false} contentInsetAdjustmentBehavior="never" scrollEventThrottle={16}
        contentContainerStyle={styles.iosSlots}
        onScrollBeginDrag={() => { clearFallback(); active.current = true; }}
        onScroll={({ nativeEvent }: ScrollEvent) => {
          if (!active.current || !Number.isFinite(nativeEvent.contentOffset.y)) return;
          lastOffset.current = nativeEvent.contentOffset.y;
          setSelection(indexAt(lastOffset.current));
        }}
        onScrollEndDrag={({ nativeEvent }: ScrollEvent) => {
          if (!active.current) return;
          clearFallback();
          lastOffset.current = nativeEvent.contentOffset.y;
          const target = nativeEvent.targetContentOffset?.y;
          // A slow release may not emit momentum events. Confirm the native
          // target then; a fling cancels this and settles on momentum end.
          fallback.current = setTimeout(() => settle(Number.isFinite(target) ? target! : lastOffset.current), 140);
        }}
        onMomentumScrollBegin={clearFallback}
        onMomentumScrollEnd={({ nativeEvent }: ScrollEvent) => { settle(nativeEvent.contentOffset.y); }}>
        {rows.map((number, row) => <Text key={row} style={[styles.number, { color }, row !== selection && styles.neighbor]}>
          {String(number).padStart(2, '0')}
        </Text>)}
      </ScrollView>
      <View pointerEvents="none" style={[styles.selection, { borderColor: lineColor }]} />
    </View>
    <Pressable accessibilityRole="button" accessibilityLabel={`Increase ${unit}`} onPress={() => adjust(1)} style={styles.button}>
      <Ionicons name="chevron-down" size={17} color={color} />
    </Pressable>
  </View>;
}

function ResponderTimeWheel({ label, min, max, value, color, lineColor, step = 1, onChange }: Props) {
  const offset = useRef(new Animated.Value(0)).current;
  const motionOff = useRef(true);
  const current = useRef({ value, min, max, step, onChange });
  current.current = { value, min, max, step, onChange };
  const anchor = useRef(value);
  const [preview, setPreview] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled().then(enabled => {
      if (alive) motionOff.current = enabled;
    }).catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', enabled => { motionOff.current = enabled; });
    return () => { alive = false; sub.remove(); offset.stopAnimation(); };
  }, [offset]);

  const adjust = (direction: number) => {
    const next = current.current;
    next.onChange(wrap(next.value + direction * next.step, next.min, next.max));
  };
  const pan = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_, gesture) =>
      gesture.numberActiveTouches === 1 && Math.abs(gesture.dy) >= THRESHOLD
      && Math.abs(gesture.dy) > Math.abs(gesture.dx) * 1.25,
    onPanResponderGrant: () => {
      offset.stopAnimation();
      offset.setValue(0);
      anchor.current = current.current.value;
    },
    onPanResponderMove: (_, { dy }) => {
      const next = current.current;
      const rows = Math.max(-MAX_ROWS, Math.min(MAX_ROWS, -dy / ROW));
      const whole = Math.sign(rows) * Math.round(Math.abs(rows));
      setPreview(wrap(anchor.current + whole * next.step, next.min, next.max));
      offset.setValue(motionOff.current ? 0 : (whole - rows) * ROW);
    },
    onPanResponderRelease: (_, { dy }) => {
      const next = current.current;
      const rows = Math.max(-MAX_ROWS, Math.min(MAX_ROWS, -dy / ROW));
      const whole = Math.sign(rows) * Math.round(Math.abs(rows));
      if (whole) next.onChange(wrap(anchor.current + whole * next.step, next.min, next.max));
      setPreview(null);
      if (motionOff.current) offset.setValue(0);
      else Animated.timing(offset, { toValue: 0, duration: 125, easing: Easing.out(Easing.cubic), useNativeDriver: Platform.OS !== 'web' }).start();
    },
    onPanResponderTerminate: () => {
      setPreview(null);
      offset.setValue(0);
    },
    onPanResponderTerminationRequest: () => false,
  }), [offset]);

  const active = preview ?? value;
  const unit = label.toLowerCase();
  return (
    <View style={styles.column}>
      <Pressable accessibilityRole="button" accessibilityLabel={`Decrease ${unit}`} onPress={() => adjust(-1)} style={styles.button}>
        <Ionicons name="chevron-up" size={17} color={color} />
      </Pressable>
      <View
        {...pan.panHandlers}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        accessibilityValue={{ min, max, now: value }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(event) => {
          if (event.nativeEvent.actionName === 'increment') adjust(1);
          if (event.nativeEvent.actionName === 'decrement') adjust(-1);
        }}
        style={styles.window}
      >
        <View pointerEvents="none" style={[styles.selection, { borderColor: lineColor }]} />
        <Animated.View pointerEvents="none" style={[styles.reel, { transform: [{ translateY: offset }] }]}>
          {[-2, -1, 0, 1, 2].map(relative => (
            <Text
              key={relative}
              importantForAccessibility="no"
              style={[styles.number, { color }, relative !== 0 && styles.neighbor]}
            >
              {String(wrap(active + relative * step, min, max)).padStart(2, '0')}
            </Text>
          ))}
        </Animated.View>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={`Increase ${unit}`} onPress={() => adjust(1)} style={styles.button}>
        <Ionicons name="chevron-down" size={17} color={color} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  column: { alignItems: 'center', width: 68 },
  button: { width: 48, height: 44, alignItems: 'center', justifyContent: 'center' },
  window: { width: '100%', height: ROW * 2 + 8, overflow: 'hidden' },
  iosSlots: { paddingVertical: (ROW + 8) / 2 },
  reel: { position: 'absolute', top: (ROW * 2 + 8 - ROW * 5) / 2, alignSelf: 'center', width: '100%' },
  selection: { position: 'absolute', top: (ROW + 8) / 2, left: 4, right: 4, height: ROW, borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth },
  number: { height: ROW, lineHeight: ROW, textAlign: 'center', fontSize: 25, fontFamily: Fonts.sansSemiBold, fontVariant: ['tabular-nums'] },
  neighbor: { opacity: 0.38, fontSize: 19 },
});
