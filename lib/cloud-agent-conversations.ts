import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';

export interface CloudAgentMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: number;
  jobId?: string;
  /** Unique Gateway idempotency segment for a particular regeneration attempt. */
  attemptId?: string;
  iosArchiveCheckIn?: boolean;
  /** Device-only action or result: never replay into Gateway/paired inference. */
  localOnly?: boolean;
  startedAt?: number;
  turnDurationMs?: number;
  status?: 'running' | 'completed' | 'failed' | 'cancelled';
  phase?: string;
  progressLabel?: string;
  model?: string;
  error?: string;
  events?: { type: string; label: string; at: number; archive?: string; files?: string[]; changes?: { path: string; action: 'created' | 'updated'; added: number; removed: number; diff?: string }[] }[];
  pairedToolResults?: { id: string; name: string; arguments: string; result: string }[];
}

export interface CloudAgentConversation {
  id: string;
  title: string;
  messages: CloudAgentMessage[];
  createdAt: number;
  updatedAt: number;
  proactiveAt?: number;
  /** A selected local excerpt was shared to Cloud; never replay this chat to a paired device. */
  localKnowledgeCloudOnly?: true;
  /** Managed archive currently selected for this conversation. */
  archiveId?: string;
  /** Pi session used for explicit local computer tasks in this conversation. */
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

async function readAll(account: string): Promise<CloudAgentConversation[]> {
  const key = keyForAccount(account);
  const cached = cache.get(key);
  if (cached) return cached.map((item) => ({ ...item, messages: [...item.messages] }));
  try {
    const raw = Platform.OS === 'web'
      ? localStorage.getItem(key)
      : (await FileSystem.getInfoAsync(`${FileSystem.documentDirectory}${key}.json`)).exists
        ? await FileSystem.readAsStringAsync(`${FileSystem.documentDirectory}${key}.json`)
        : null;
    const parsed = raw ? JSON.parse(raw) : [];
    const conversations = Array.isArray(parsed) ? parsed.filter((item) => item && typeof item.id === 'string' && Array.isArray(item.messages)) : [];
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
  else await FileSystem.writeAsStringAsync(`${FileSystem.documentDirectory}${key}.json`, raw);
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
