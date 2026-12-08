import * as SecureStore from 'expo-secure-store';

type Marker = { account: string; id: string };
const key = 'expert_ai_unread_task_results_v1';
const maximum = 24;
let writes: Promise<unknown> = Promise.resolve();

function readMarkers(raw: string | null): Marker[] {
  try {
    const value = JSON.parse(raw ?? '[]');
    return Array.isArray(value) ? value.filter((item) => typeof item?.account === 'string' && typeof item?.id === 'string').slice(-maximum) : [];
  } catch { return []; }
}

export function shouldRecordUnreadTaskResult(item: {
  persisted: boolean; status: string; text: string; error?: string | null; taskConversationId?: string; conversationId: string; visible: boolean;
}): boolean {
  return item.persisted && item.status === 'completed' && !item.error && Boolean(item.text.trim())
    && item.taskConversationId === item.conversationId && !item.visible;
}

export async function readUnreadTaskResults(account: string): Promise<string[]> {
  await writes;
  return readMarkers(await SecureStore.getItemAsync(key)).filter((item) => item.account === account).map((item) => item.id);
}

export function updateUnreadTaskResults(account: string, id: string, unread: boolean): Promise<string[]> {
  const operation = writes.then(async () => {
    const previous = readMarkers(await SecureStore.getItemAsync(key));
    const mine = (item: Marker) => item.account === account && item.id === id;
    if (unread === previous.some(mine)) return previous.filter((item) => item.account === account).map((item) => item.id);
    const updated = previous.filter((item) => !mine(item));
    if (unread) updated.push({ account, id });
    const bounded = updated.slice(-maximum);
    await SecureStore.setItemAsync(key, JSON.stringify(bounded));
    return bounded.filter((item) => item.account === account).map((item) => item.id);
  });
  writes = operation.catch(() => {});
  return operation;
}
