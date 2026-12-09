import { Renderer } from 'react-native-marked';
import { MathEquation } from './math-equation';
import type { MathSpan } from './project-math';

/** Recognize only generated ephemeral slots; keep normal images and code on their original path. */
export function attachMarkdownMath<T extends Renderer>(renderer: T, spans: ReadonlyMap<string, MathSpan>,
  color: string, fontSize: number): T {
  if (!spans.size) return renderer;
  const image = renderer.image.bind(renderer);
  const code = renderer.code.bind(renderer);
  renderer.image = (...args) => {
    const math = spans.get(args[0]);
    return math && !math.display
      ? <MathEquation key={renderer.getKey()} math={math} color={color} fontSize={fontSize} />
      : image(...args);
  };
  renderer.code = (...args) => {
    const math = args[1] === 'expert-math' && spans.get(args[0].trim());
    return math && math.display
      ? <MathEquation key={renderer.getKey()} math={math} color={color} fontSize={fontSize + 1.5} />
      : code(...args);
  };
  return renderer;
}
