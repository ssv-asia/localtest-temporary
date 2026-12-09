// Runtime-only authority for already-prepared retry requests. The identity is
// an opaque object, not the bearer token, email, or persisted device history.
const sessionIdentities = new WeakMap<object, object>();
export interface ChatRetryScope { sessionIdentity: object; conversationId: string }
export function captureChatRetryScope(session: object | null | undefined, conversationId: string): ChatRetryScope | null {
  if (!session || !conversationId) return null;
  let sessionIdentity = sessionIdentities.get(session);
  if (!sessionIdentity) {
    sessionIdentity = {};
    sessionIdentities.set(session, sessionIdentity);
  }
  return { sessionIdentity, conversationId };
}
export function canRetryChat(queued: ChatRetryScope | null | undefined, current: ChatRetryScope | null,
  loadedConversationId: string, focused: boolean): boolean {
  return !!(focused && queued && current && queued.sessionIdentity === current.sessionIdentity
    && queued.conversationId === current.conversationId && loadedConversationId === current.conversationId);
}
