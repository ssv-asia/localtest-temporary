import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';

export interface CloudAgentMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: number;
  jobId?: string;
  attemptId?: string;
  status?: 'running' | 'completed' | 'failed' | 'cancelled';
  phase?: string;
  model?: string;
  turnDurationMs?: number;
  error?: string;
  events?: { type: string; label: string; at: number }[];
  /** Bounded paired-computer tool results kept in this account's device-local transcript. */
  pairedToolResults?: { id: string; name: string; arguments: string; result: string }[];
}

export interface CloudAgentConversation {
  id: string;
  title: string;
  messages: CloudAgentMessage[];
  createdAt: number;
  updatedAt: number;
  proactiveAt?: number;
  /** Current archive context for seamless return from the Archive panel. */
  archiveId?: string;
  /** Pi session backing paired-computer tool calls for this unified chat. */
  pairedSessionId?: string;
  pairedSessionFile?: string;
}

function keyForAccount(account: string): string {
  let hash = 2166136261;
  for (let i = 0; i < account.length; i++) hash = Math.imul(hash ^ account.charCodeAt(i), 16777619);
  return `cloud_agent_conversations_v1_${(hash >>> 0).toString(16)}`;
}

const cache = new Map<string, CloudAgentConversation[]>();
const writeChains = new Map<string, Promise<void>>();

function filePaths(account: string) {
  const file = `${FileSystem.documentDirectory}${keyForAccount(account)}.json`;
  return { file, backup: `${file}.bak`, temporary: `${file}.tmp` };
}

function parseConversations(raw: string): CloudAgentConversation[] | null {
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    return parsed.filter((item) => item && typeof item.id === 'string' && Array.isArray(item.messages));
  } catch {
    return null;
  }
}

async function readAll(account: string): Promise<CloudAgentConversation[]> {
  const key = keyForAccount(account);
  const cached = cache.get(key);
  if (cached) return cached.map((item) => ({ ...item, messages: [...item.messages] }));
  try {
    let conversations: CloudAgentConversation[] = [];
    if (Platform.OS === 'web') {
      const raw = localStorage.getItem(key);
      conversations = raw ? parseConversations(raw) ?? [] : [];
    } else {
      const paths = filePaths(account);
      for (const path of [paths.file, paths.backup, paths.temporary]) {
        try {
          if (!(await FileSystem.getInfoAsync(path)).exists) continue;
          const parsed = parseConversations(await FileSystem.readAsStringAsync(path));
          if (parsed) { conversations = parsed; break; }
        } catch { /* Try the backup snapshot before giving up. */ }
      }
    }
    cache.set(key, conversations);
    return conversations.map((item) => ({ ...item, messages: [...item.messages] }));
  } catch {
    cache.set(key, []);
    return [];
  }
}

async function writeAll(account: string, conversations: CloudAgentConversation[]): Promise<void> {
  const key = keyForAccount(account);
  cache.set(key, conversations);
  const raw = JSON.stringify(conversations);
  if (Platform.OS === 'web') localStorage.setItem(key, raw);
  else {
    const paths = filePaths(account);
    await FileSystem.writeAsStringAsync(paths.temporary, raw);
    if ((await FileSystem.getInfoAsync(paths.file)).exists) {
      await FileSystem.deleteAsync(paths.backup, { idempotent: true });
      await FileSystem.copyAsync({ from: paths.file, to: paths.backup });
      await FileSystem.deleteAsync(paths.file, { idempotent: true });
    }
    await FileSystem.moveAsync({ from: paths.temporary, to: paths.file });
  }
}

async function mutate(account: string, updater: (conversations: CloudAgentConversation[]) => CloudAgentConversation[]): Promise<void> {
  const key = keyForAccount(account);
  const previous = writeChains.get(key) ?? Promise.resolve();
  const operation = previous.catch(() => {}).then(async () => {
    await writeAll(account, updater(await readAll(account)));
  });
  writeChains.set(key, operation.then(() => undefined).catch(() => undefined));
  await operation;
}

export async function listCloudAgentConversations(account: string): Promise<CloudAgentConversation[]> {
  return (await readAll(account)).sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function saveCloudAgentConversation(account: string, conversation: CloudAgentConversation): Promise<void> {
  await mutate(account, (all) => {
    const index = all.findIndex((item) => item.id === conversation.id);
    const next = [...all];
    if (index >= 0) next[index] = conversation;
    else next.push(conversation);
    return next;
  });
}

export async function renameCloudAgentConversation(account: string, id: string, title: string): Promise<void> {
  await mutate(account, (all) => all.map((item) => item.id === id ? { ...item, title: title.trim().slice(0, 80), updatedAt: Date.now() } : item));
}

export async function deleteCloudAgentConversation(account: string, id: string): Promise<void> {
  await mutate(account, (all) => all.filter((item) => item.id !== id));
}
