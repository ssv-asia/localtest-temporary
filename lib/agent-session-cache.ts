import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import type { ChatMessage } from '@expertai/client';

export interface CachedAgentSession {
  serverId: string;
  sessionId: string;
  sessionFile: string;
  workspaceId?: string;
  cwd: string;
  title: string;
  messages: ChatMessage[];
  updatedAt: number;
}

const STORAGE_KEY = 'expert_ai_agent_session_cache_v1';
const FILE_PATH = `${FileSystem.documentDirectory}${STORAGE_KEY}.json`;
let cache: CachedAgentSession[] | null = null;
let writeChain: Promise<void> = Promise.resolve();

async function readAll(): Promise<CachedAgentSession[]> {
  if (cache) return cache;
  try {
    const raw = Platform.OS === 'web'
      ? localStorage.getItem(STORAGE_KEY)
      : (await FileSystem.getInfoAsync(FILE_PATH)).exists
        ? await FileSystem.readAsStringAsync(FILE_PATH)
        : null;
    const parsed = raw ? JSON.parse(raw) : [];
    cache = Array.isArray(parsed) ? parsed.filter((item) => item && typeof item.sessionId === 'string' && Array.isArray(item.messages)) : [];
  } catch {
    cache = [];
  }
  return cache;
}

async function writeAll(items: CachedAgentSession[]): Promise<void> {
  const bounded = [...items].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 200);
  const raw = JSON.stringify(bounded);
  if (Platform.OS === 'web') localStorage.setItem(STORAGE_KEY, raw);
  else {
    const temporary = `${FILE_PATH}.tmp`;
    const backup = `${FILE_PATH}.bak`;
    await FileSystem.writeAsStringAsync(temporary, raw);
    if ((await FileSystem.getInfoAsync(FILE_PATH)).exists) {
      await FileSystem.deleteAsync(backup, { idempotent: true });
      await FileSystem.copyAsync({ from: FILE_PATH, to: backup });
      await FileSystem.deleteAsync(FILE_PATH, { idempotent: true });
    }
    await FileSystem.moveAsync({ from: temporary, to: FILE_PATH });
  }
  cache = bounded;
}

export async function listCachedAgentSessions(serverId: string): Promise<CachedAgentSession[]> {
  return (await readAll()).filter((item) => item.serverId === serverId).sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function getCachedAgentSession(serverId: string, sessionId: string): Promise<CachedAgentSession | null> {
  return (await readAll()).find((item) => item.serverId === serverId && item.sessionId === sessionId) ?? null;
}

export async function saveCachedAgentSession(item: CachedAgentSession): Promise<void> {
  const operation = writeChain.then(async () => {
    const all = await readAll();
    const next = all.filter((saved) => saved.serverId !== item.serverId || saved.sessionId !== item.sessionId);
    const messages = item.messages.slice(-120).map((message) => ({
      ...message,
      text: message.text.slice(0, 200_000),
      thinking: message.thinking?.slice(0, 8_000),
      isStreaming: false,
      toolCalls: message.toolCalls?.map((call) => ({
        ...call,
        arguments: call.arguments.slice(0, 8_000),
        result: call.result?.slice(0, 12_000),
        partialResult: call.partialResult?.slice(0, 4_000),
        resultImages: undefined,
        diff: call.diff?.slice(0, 12_000),
      })),
    }));
    next.push({ ...item, messages });
    await writeAll(next);
  });
  writeChain = operation.then(() => undefined).catch(() => undefined);
  await operation;
}

export async function deleteCachedAgentSession(serverId: string, sessionId: string): Promise<void> {
  const operation = writeChain.then(async () => {
    await writeAll((await readAll()).filter((item) => item.serverId !== serverId || item.sessionId !== sessionId));
  });
  writeChain = operation.then(() => undefined).catch(() => undefined);
  await operation;
}
