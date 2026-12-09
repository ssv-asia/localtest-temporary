import { memo } from 'react';
import { ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { SvgXml } from 'react-native-svg';
import type { MathSpan } from './project-math';

export const MathEquation = memo(function MathEquation({ math, color, fontSize }: {
  math: MathSpan; color: string; fontSize: number;
}) {
  const { width, fontScale } = useWindowDimensions();
  // Load the renderer only when a preview actually has an equation.
  const engine = require('./render-equation') as typeof import('./render-equation');
  const image = engine.renderEquation(math.latex, math.display);
  if (!image) return <Text style={{ color, fontSize }}>{math.source}</Text>;
  const size = fontSize * fontScale;
  const desired = image.w * size;
  const w = math.display ? Math.min(desired, 4200) : Math.min(desired, Math.max(50, width - 64));
  const h = image.h * w / image.w;
  const svg = <SvgXml color={color} xml={image.xml} width={w} height={h} />;
  if (math.display) return <ScrollView horizontal nestedScrollEnabled style={{ marginVertical: 6 }}
    contentContainerStyle={{ flexGrow: 1, justifyContent: 'center' }}>
    <View accessible accessibilityLabel={'Equation: ' + math.latex}>{svg}</View>
  </ScrollView>;
  return <View accessible accessibilityLabel={'Equation: ' + math.latex} style={{ width: w, height: h }}>{svg}</View>;
});
