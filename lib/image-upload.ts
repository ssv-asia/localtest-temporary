// Image attach flow for chat: pick a photo (camera or gallery), always run
// on-device ML Kit analysis first (free, private, works for every tier/model),
// and separately offer sending the raw image itself for tiers whose model is
// vision-capable. Nothing here ever uploads a raw image unless the user picks
// the "Send image" option explicitly — the default path only ever sends text.
import { Platform } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import type { ChatContentPart } from './gateway-client';
import { analyzeImageOnDevice, describeAnalysis, type ImageAnalysisResult } from './image-analysis';

export interface PickedImage {
  uri: string;
  width?: number;
  height?: number;
  analysis: ImageAnalysisResult;
}

async function requestPermission(useCamera: boolean): Promise<boolean> {
  const result = useCamera
    ? await ImagePicker.requestCameraPermissionsAsync()
    : await ImagePicker.requestMediaLibraryPermissionsAsync();
  return result.granted;
}

/** Opens the camera or gallery, returns the picked image plus its on-device
 *  analysis, or null if the user cancelled or permission was denied. */
export async function pickAndAnalyzeImage(useCamera: boolean): Promise<PickedImage | null> {
  const useIosSystemPhotosPicker = Platform.OS === 'ios' && !useCamera;
  // On iOS 16+, Expo presents PHPicker when library editing is off. It gives
  // us just the explicitly selected photo, without requesting PhotoKit access.
  if (!useIosSystemPhotosPicker && !(await requestPermission(useCamera))) return null;

  const existingOptions = { quality: 0.8, allowsEditing: false };
  const result = useCamera
    ? await ImagePicker.launchCameraAsync(existingOptions)
    : await ImagePicker.launchImageLibraryAsync(useIosSystemPhotosPicker ? {
        ...existingOptions,
        mediaTypes: ['images'],
        allowsMultipleSelection: false,
        exif: false,
        preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
      } : existingOptions);

  if (result.canceled || !result.assets?.[0]) return null;
  const { uri, width, height } = result.assets[0];
  // Local OCR is optional. Returning a preview does not depend on ML Kit
  // succeeding or finishing a slow pass on this device.
  let timer: ReturnType<typeof setTimeout> | undefined;
  const empty: ImageAnalysisResult = { text: '', labels: [] };
  try {
    const analysis = await Promise.race([
      Promise.resolve().then(() => analyzeImageOnDevice(uri)).catch(() => empty),
      new Promise<ImageAnalysisResult>(resolve => { timer = setTimeout(() => resolve(empty), 1400); }),
    ]);
    return { uri, width, height, analysis };
  } finally { clearTimeout(timer); }
}

/** The default, always-available path: fold the on-device analysis into plain
 *  text prepended to the user's message. Works with every model/tier since by
 *  the time it reaches the gateway it's just text. */
export function buildTextOnlyMessage(picked: PickedImage, userText: string): string {
  const description = describeAnalysis(picked.analysis);
  return userText ? `${description}\n\n${userText}` : description;
}

/** The opt-in path for vision-capable models: downsizes the image (keeps the
 *  request small/fast) and returns it as a base64 data: URI content part,
 *  alongside the user's text. Caller decides whether to offer this based on
 *  the signed-in tier. */
export async function buildImageContentParts(
  picked: PickedImage,
  userText: string,
): Promise<ChatContentPart[]> {
  if (Platform.OS === 'ios') {
    // The Gateway's request parser caps JSON at one million bytes. Keep one
    // JPEG well below that limit and leave room for history and the prompt.
    const { width, height } = picked;
    for (const [edge, compress] of [[1024, 0.72], [768, 0.65], [512, 0.58]] as const) {
      const portrait = !!width && !!height && height > width;
      const resize = portrait ? { height: edge } : { width: edge };
      const actions = width && height && Math.max(width, height) <= edge ? [] : [{ resize }];
      const image = await ImageManipulator.manipulateAsync(picked.uri, actions,
        { compress, format: ImageManipulator.SaveFormat.JPEG, base64: true });
      if (image.base64 && image.base64.length <= 560_000) {
        return withImagePrompt([{type:'image_url',image_url:{url:`data:image/jpeg;base64,${image.base64}`}}], userText);
      }
    }
    throw new Error('This photo is too large to attach. Try a smaller photo or add its extracted text.');
  }
  const resized = await ImageManipulator.manipulateAsync(
    picked.uri,
    [{ resize: { width: 1024 } }],
    { compress: 0.7, format: ImageManipulator.SaveFormat.JPEG, base64: true },
  );
  const parts: ChatContentPart[] = [];
  if (userText) parts.push({ type: 'text', text: userText });
  if (resized.base64) {
    parts.push({ type: 'image_url', image_url: { url: `data:image/jpeg;base64,${resized.base64}` } });
  }
  return parts;
}

export function withImagePrompt(parts: ChatContentPart[], userText: string): ChatContentPart[] {
  const photos = parts.filter(part => part.type === 'image_url');
  const text = userText.trim() || 'Describe the attached image.';
  return [{ type: 'text', text }, ...photos];
}
