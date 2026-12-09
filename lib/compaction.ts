// Conversation compaction — the gap that mirrors Claude Code's own /compact.
// Without this, every single turn resent the ENTIRE message history from the
// start of the conversation, forever — linearly growing cost and latency with
// no ceiling. This keeps the most recent messages verbatim and folds
// everything older into one running summary, regenerated incrementally (old
// summary + only the newly-aged-out messages, never the whole history again)
// so the summarization call itself stays cheap regardless of how long the
// conversation ultimately gets.
import type { ChatMessage } from './gateway-client';
import { streamChatCompletion } from './gateway-client';

export interface DisplayMessageLike {
  role: 'user' | 'assistant';
  text: string;
}

// Below this many messages, compaction does nothing — not worth the extra
// completion call for a short chat.
const TRIGGER_MESSAGE_COUNT = 30;
// Always kept verbatim, uncompacted — recent turns matter most for coherence.
const KEEP_RECENT_COUNT = 12;

interface CompactionState {
  summary: string;
  /** Exact already-summarized prefix; edits/branches must not reuse it. */
  prefix: DisplayMessageLike[];
}

const MAX_CACHED_CONVERSATIONS = 12;
const MAX_CACHE_PREFIX = 512;
let cacheOwner: object | null = null;
let cacheOwnerToken: string | null = null;
let cacheVersion = 0;
const stateByConversation = new Map<string, CompactionState>();

function ownsPrefix(existing: CompactionState, older: DisplayMessageLike[]): boolean {
  return existing.prefix.length <= older.length
    && existing.prefix.every((m, i) => m.role === older[i].role && m.text === older[i].text);
}

/** Drop cached state for a conversation — call when it's deleted or cleared,
 *  so a reused/new conversation id (shouldn't happen, but defensively) never
 *  inherits a stale summary. */
export function clearCompactionState(conversationId: string): void {
  stateByConversation.delete(conversationId);
  cacheVersion++;
}

async function summarize(
  priorSummary: string | null,
  newOlderMessages: DisplayMessageLike[],
  session: { token: string },
  model: string,
): Promise<string> {
  const transcript = newOlderMessages.map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.text}`).join('\n');
  const prompt = priorSummary
    ? `Existing summary of the conversation so far:\n"""\n${priorSummary}\n"""\n\nAdditional messages that happened since that summary:\n"""\n${transcript}\n"""\n\nProduce ONE updated summary covering everything (the existing summary plus the new messages) — concise, preserving names/decisions/facts/ongoing context a reply would need. Reply with ONLY the summary.`
    : `Summarize this part of a conversation concisely, preserving names/decisions/facts/ongoing context a reply would need:\n"""\n${transcript}\n"""\n\nReply with ONLY the summary.`;

  let result = '';
  let failed = false;
  await new Promise<void>((resolve) => {
    streamChatCompletion(
      [{ role: 'system', content: 'You summarize conversations concisely and factually. Output only the summary, no preamble.' }, { role: 'user', content: prompt }],
      { token: session.token, model },
      {
        onDelta: (chunk: string) => { result += chunk; },
        onDone: () => resolve(),
        onError: () => { failed = true; resolve(); },
      },
    );
  });
  return failed ? '' : result.trim();
}

/**
 * Returns the ChatMessage array to actually send: recent messages verbatim,
 * older ones folded into a summary system-message when the conversation is
 * long enough to warrant it. Falls back to the full uncompacted history on
 * any failure — compaction is a cost/latency optimization, never something
 * that should be able to break a send.
 */
export async function buildHistoryForSend(
  conversationId: string,
  systemMessage: ChatMessage,
  messages: DisplayMessageLike[],
  session: { token: string },
  model: string,
  { compact = true }: { compact?: boolean } = {},
): Promise<ChatMessage[]> {
  const toChatMessage = (m: DisplayMessageLike): ChatMessage => ({ role: m.role, content: m.text });

  // Bind cache to the exact local session object, not a persisted conversation
  // ID that can be restored after a sign-out, token change or account switch.
  const sessionToken = session.token;
  if (cacheOwner !== session || cacheOwnerToken !== sessionToken) {
    stateByConversation.clear();
    cacheOwner = session;
    cacheOwnerToken = sessionToken;
    cacheVersion++;
  }
  const currentVersion = cacheVersion;
  if (!compact || messages.length <= TRIGGER_MESSAGE_COUNT) {
    return [systemMessage, ...messages.map(toChatMessage)];
  }

  try {
    const olderMessages = messages.slice(0, messages.length - KEEP_RECENT_COUNT);
    const recentMessages = messages.slice(messages.length - KEEP_RECENT_COUNT);
    const cached = stateByConversation.get(conversationId);
    const existing = cached && ownsPrefix(cached, olderMessages) ? cached : null;

    let summary: string;
    if (existing && existing.prefix.length === olderMessages.length) {
      // Already covers exactly this much — nothing new to fold in.
      summary = existing.summary;
    } else {
      const alreadyCovered = existing?.prefix.length ?? 0;
      const newOlder = olderMessages.slice(alreadyCovered);
      summary = await summarize(existing?.summary ?? null, newOlder, session, model);
      if (!summary) {
        // Summarization failed silently (onError path) — don't cache a blank
        // summary, and fall through to sending full history this once.
        return [systemMessage, ...messages.map(toChatMessage)];
      }
      if (cacheOwner === session && cacheOwnerToken === sessionToken && session.token === sessionToken && cacheVersion === currentVersion && olderMessages.length <= MAX_CACHE_PREFIX) {
        if (!stateByConversation.has(conversationId) && stateByConversation.size >= MAX_CACHED_CONVERSATIONS) {
          const oldest = stateByConversation.keys().next().value;
          if (oldest !== undefined) stateByConversation.delete(oldest);
        }
        stateByConversation.set(conversationId, { summary, prefix: olderMessages.map(m => ({ role: m.role, text: m.text })) });
      }
    }

    return [
      systemMessage,
      { role: 'system', content: `Summary of earlier conversation (for context, not verbatim):\n${summary}` },
      ...recentMessages.map(toChatMessage),
    ];
  } catch {
    return [systemMessage, ...messages.map(toChatMessage)];
  }
}
