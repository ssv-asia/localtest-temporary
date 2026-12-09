/**
 * Admission policy for a future Save Chat to Archive entry point.
 *
 * Only the account-scoped store may supply origin evidence. A session observed
 * in the UI while opening or re-saving a device-global chat is not evidence.
 */
type ChatOwner = { kind: 'account'; accountId: string } | { kind: 'unverified' };
type Origin = { kind: 'new-private-chat' | 'verified-private-mutation'; accountId: string } | { kind: 'unknown' };
const unverified: ChatOwner = { kind: 'unverified' };

export function deriveArchiveChatOwner(previous: ChatOwner | undefined, origin: Origin): ChatOwner {
  if (origin.kind === 'unknown' || !origin.accountId) return unverified;
  if (!previous) return origin.kind === 'new-private-chat'
    ? { kind: 'account', accountId: origin.accountId } : unverified;
  return origin.kind === 'verified-private-mutation' && previous.kind === 'account' && previous.accountId === origin.accountId
    ? previous
    : unverified;
}

type ChatVersion = {
  id: string;
  // A revision issued by the account-scoped store, not a mutable UI timestamp.
  revision: string;
  owner: ChatOwner;
  complete: boolean;
};
type Destination = {
  id: string;
  accountId: string;
  private: boolean;
  writable: boolean;
};
type ReviewedSave = {
  accountId: string;
  chatId: string;
  revision: string;
  archiveId: string;
};

export function reviewArchiveChatSave(
  accountId: string | null, chat: ChatVersion, picked: Destination | null,
): ReviewedSave | null {
  if (!accountId || !chat.id || !chat.revision || !chat.complete
    || chat.owner.kind !== 'account' || chat.owner.accountId !== accountId
    || !picked?.id || picked.accountId !== accountId || !picked.private || !picked.writable) return null;
  return { accountId, chatId: chat.id, revision: chat.revision, archiveId: picked.id };
}

/** After the explicit preview/confirm step, re-read the real session,
 * chat revision and current archive from the account-scoped stores. */
export function canCommitReviewedArchiveChat(
  reviewed: ReviewedSave, accountId: string | null, chat: ChatVersion, currentArchive: Destination | null,
): boolean {
  const current = reviewArchiveChatSave(accountId, chat, currentArchive);
  return current !== null
    && current.accountId === reviewed.accountId
    && current.chatId === reviewed.chatId
    && current.revision === reviewed.revision
    && current.archiveId === reviewed.archiveId;
}
