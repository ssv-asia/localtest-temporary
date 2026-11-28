import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';

const KEY = 'expert_ai_agent_session_titles_v1';
const filePath = `${FileSystem.documentDirectory}${KEY}.json`;
let cache: Record<string, string> | null = null;
let writeChain: Promise<void> = Promise.resolve();

export async function getAgentSessionTitles(): Promise<Record<string, string>> {
  if (cache) return { ...cache };
  try {
    const raw = Platform.OS === 'web'
      ? localStorage.getItem(KEY)
      : (await FileSystem.getInfoAsync(filePath)).exists
        ? await FileSystem.readAsStringAsync(filePath)
        : null;
    const parsed = raw ? JSON.parse(raw) : {};
    cache = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    cache = {};
  }
  return { ...cache };
}

export async function setAgentSessionTitle(sessionId: string, title: string | null): Promise<void> {
  const operation = writeChain.then(async () => {
    const titles = await getAgentSessionTitles();
    if (title?.trim()) titles[sessionId] = title.trim();
    else delete titles[sessionId];
    cache = titles;
    const raw = JSON.stringify(titles);
    if (Platform.OS === 'web') localStorage.setItem(KEY, raw);
    else await FileSystem.writeAsStringAsync(filePath, raw);
  });
  writeChain = operation.then(() => undefined).catch(() => undefined);
  await operation;
}
