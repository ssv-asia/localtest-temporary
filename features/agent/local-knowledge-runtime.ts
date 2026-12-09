// First-party, on-device capability contract. Only the native sheet can
// approve these operations. It has no model tool schema or remote transport.
export type LocalKnowledgeKind = 'note' | 'document' | 'project' | 'chat';
export type LocalKnowledgeItem = {
  id: string; kind: LocalKnowledgeKind; title: string; version: number;
  text?: string; projectId?: string | null; readOnlyReason?: string;
};
export type LocalKnowledgeScope = { token: string; conversationId?: string; protectedConversationId?: string };
export type LocalKnowledgeMutation =
  | { operation: 'create'; kind: 'document' | 'project'; title: string; text?: string }
  | { operation: 'edit'; kind: 'note' | 'document' | 'project'; id: string; title?: string; text?: string }
  | { operation: 'organize'; kind: 'chat'; id: string; projectId: string | null };
export type LocalKnowledgePlan = {
  readonly before: Readonly<LocalKnowledgeItem> | null;
  readonly destination: Readonly<LocalKnowledgeItem> | null;
  readonly change: Readonly<LocalKnowledgeMutation>;
  readonly expiresAt: number;
};
export type KnowledgeOutcome = 'verified' | 'conflict' | 'unverified';
export interface LocalKnowledgeStore {
  list(kind: LocalKnowledgeKind, idWithBody?: string): Promise<LocalKnowledgeItem[]>;
  apply(plan: LocalKnowledgePlan, scope: LocalKnowledgeScope, isCurrent: () => Promise<boolean>): Promise<KnowledgeOutcome>;
}

const idPatterns = {
  note: /^\d{4}-\d{2}-\d{2}$/,
  document: /^doc_[a-z0-9_]{4,75}$/i,
  project: /^proj_[a-z0-9_]{4,75}$/i,
  chat: /^[a-z0-9_-]{4,81}$/i,
};
export function isLocalKnowledgeCommand(text: string) {
  return /^(?:\/knowledge|(?:please\s+)?(?:open|show)\s+(?:my\s+|your\s+)?(?:local\s+)?knowledge)[.!?]?$/i.test(text.trim());
}
const cleanTitle = (s: string | undefined) =>
  typeof s === 'string' && !!s.trim() && s === s.trim() && s.length <= 120 && !/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(s);
const cleanText = (s: string | undefined) => typeof s === 'string' && !!s.trim() && s.length <= 24_000;

export function listKnowledgeItems(kind: LocalKnowledgeKind, items: LocalKnowledgeItem[], query = '') {
  const q = query.trim().slice(0, 100).toLowerCase();
  const matches = items.filter(item => item.kind === kind && idPatterns[kind].test(item.id) &&
    typeof item.title === 'string' && (!q || (item.title + ' ' + item.id).toLowerCase().includes(q)));
  return { matches: matches.slice(0, 60).map(({ text, ...metadata }) => metadata), total: matches.length };
}

export function createLocalKnowledgeRuntime(store: LocalKnowledgeStore, scope: LocalKnowledgeScope, isCurrent: () => Promise<boolean>, now = Date.now) {
  let pending: LocalKnowledgePlan | null = null;
  let writing = false;
  async function requireCurrent() {
    if (!scope.token || !await isCurrent()) throw Error('Reopen Your Knowledge in the current session.');
  }
  async function list(kind: LocalKnowledgeKind, query = '') {
    await requireCurrent();
    const result = listKnowledgeItems(kind, await store.list(kind), query);
    await requireCurrent();
    return result;
  }
  async function locate(kind: LocalKnowledgeKind, id: string) {
    if (!idPatterns[kind].test(id)) throw Error('Choose a saved item from this device.');
    const item = (await store.list(kind, id)).find(row => row.kind === kind && row.id === id);
    if (!item) throw Error('The item was not found. Refresh the list.');
    return Object.freeze({ ...item });
  }
  async function open(kind: LocalKnowledgeKind, id: string) {
    await requireCurrent();
    const item = await locate(kind, id);
    await requireCurrent();
    return item;
  }
  async function listProjectChats(id: string) {
    await requireCurrent();
    await locate('project', id);
    const result = listKnowledgeItems('chat', (await store.list('chat')).filter(item => item.projectId === id));
    await requireCurrent();
    return result;
  }
  async function preview(change: LocalKnowledgeMutation) {
    pending = null;
    if (writing) throw Error('A change is already being verified.');
    await requireCurrent();
    let before: Readonly<LocalKnowledgeItem> | null = null;
    let destination: Readonly<LocalKnowledgeItem> | null = null;
    if (change.operation === 'create') {
      if (!cleanTitle(change.title) || (change.kind === 'document' && (!scope.conversationId || !cleanText(change.text)))) {
        throw Error('Enter a title and, for a document, Markdown text up to 24,000 characters.');
      }
    } else {
      before = await locate(change.kind, change.id);
      if (before.readOnlyReason) throw Error(before.readOnlyReason);
      if (change.operation === 'edit') {
        if ((change.kind !== 'note' && !cleanTitle(change.title)) || (change.kind !== 'project' && !cleanText(change.text))) {
          throw Error('Enter a title and valid note or document text before previewing.');
        }
      } else {
        if (change.id === scope.protectedConversationId) throw Error('Move this chat from History after closing it.');
        if (change.projectId !== null) destination = await locate('project', change.projectId);
        if (change.projectId === (before.projectId ?? null)) throw Error('The chat is already in that location.');
      }
    }
    await requireCurrent();
    const plan = Object.freeze({ before, destination, change: Object.freeze({ ...change }), expiresAt: now() + 5 * 60_000 });
    pending = plan;
    return plan;
  }
  async function confirm(plan: LocalKnowledgePlan) {
    if (writing || !pending || plan !== pending || plan.expiresAt <= now()) throw Error('Review a fresh preview first.');
    // Claim once, even if readback cannot prove whether the write committed.
    pending = null;
    writing = true;
    try {
      await requireCurrent();
      return await store.apply(plan, scope, isCurrent);
    } finally {
      writing = false;
    }
  }
  return { list, listProjectChats, open, preview, confirm, discard: () => { pending = null; } };
}
