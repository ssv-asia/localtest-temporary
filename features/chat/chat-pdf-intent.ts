// Deliberately local: only convert content already present in this chat.
export interface PdfCandidate {
  id?: string;
  role: string;
  text: string;
  streaming?: boolean;
  queued?: boolean;
  failed?: boolean;
}

export type ChatPdfIntent =
  | { kind: 'export'; title: string; markdown: string }
  | { kind: 'needsContent' }
  | { kind: 'tooLarge' }
  | null;

const request = /^(?:(?:please\s+)?(?:(?:can|could|would)\s+you\s+)?(?:make|create|generate|export|save|download|turn|convert)\s+(?:(?:me\s+)?(?:this|it|(?:the\s+)?(?:last|previous)\s+(?:reply|response|answer))\s+(?:(?:as|into|to)\s+)?)?(?:me\s+)?(?:an?\s+)?pdf(?:\s+file)?|\/pdf)(?:\s+please)?\s*([.!?]|:[\s\S]*)?$/i;
const maxChars = 120_000;

export function isChatPdfRequest(raw: string): boolean {
  return request.test(raw.trim());
}

export function chatPdfIntent(raw: string, messages: readonly PdfCandidate[], verifiedReplyId?: string): ChatPdfIntent {
  const match = request.exec(raw.trim());
  if (!match) return null;
  const explicit = match[1]?.startsWith(':') === true;
  const latest = messages[messages.length - 1];
  const markdown = explicit ? match[1].slice(1).trim()
    : !!verifiedReplyId && latest?.id === verifiedReplyId && latest.role === 'assistant' && !latest.streaming && !latest.queued && !latest.failed ? latest.text.trim() : '';
  if (!markdown) return { kind: 'needsContent' };
  if (markdown.length > maxChars) return { kind: 'tooLarge' };
  const heading = /^#{1,3}\s+([^\r\n]+)/m.exec(markdown)?.[1]?.trim();
  return { kind: 'export', title: heading?.slice(0, 90) || 'Expert AI document', markdown };
}
