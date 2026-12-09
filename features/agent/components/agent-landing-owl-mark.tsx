import { useContext } from 'react';
import { Image, type ImageStyle, type StyleProp } from 'react-native';

import { CompanionDrawnContext } from '@/features/mascot/companion-slot';

export function AgentLandingOwlMark({ style }: { style: StyleProp<ImageStyle> }) {
  const companionDrawn = useContext(CompanionDrawnContext);
  return <Image
    source={require('@/assets/images/expert-ai-owl-transparent.png')}
    style={companionDrawn ? [style, { opacity: 0.5 }] : style}
    resizeMode="contain"
    accessible={companionDrawn ? false : undefined}
    accessibilityLabel={companionDrawn ? undefined : 'Expert AI owl'}
  />;
}
