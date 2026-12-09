import { applyKnowledgeChatProject, listConversations } from '@/lib/chat-history';
import { applyKnowledgeNote, listDailyNotes } from '@/lib/daily-notes';
import { applyKnowledgeDocument, listDocuments } from '@/lib/documents-store';
import { applyKnowledgeProject, listProjects } from '@/lib/projects-store';
import type { LocalKnowledgeStore } from './local-knowledge-runtime';

const nativeKinds = new Set(['markdown', 'text']);
const chatPreview = (messages: { role: string; text: string }[]) => messages.slice(-20)
  .map(message => (message.role === 'user' ? 'You: ' : 'Assistant: ') + (typeof message.text === 'string' ? message.text.slice(0, 1_500) : '')).join('\n\n');

export const localKnowledgeStore: LocalKnowledgeStore = {
  async list(kind, idWithBody) {
    switch (kind) {
      case 'note': return (await listDailyNotes()).map(row => ({ kind, id: row.id, title: row.title, version: row.updatedAt, ...(row.id === idWithBody ? { text: row.body } : {}) }));
      case 'document': return (await listDocuments()).map(row => ({ kind, id: row.id, title: row.title, version: row.updatedAt,
        ...(nativeKinds.has(row.kind) ? row.id === idWithBody ? { text: row.content } : {} : { readOnlyReason: 'Open this document format from its existing Documents viewer.' }) }));
      case 'project': return (await listProjects()).map(row => ({ kind, id: row.id, title: row.name, version: row.updatedAt }));
      case 'chat': return (await listConversations()).slice(0, 400).map(row => ({ kind, id: row.id, title: row.title, version: row.updatedAt,
        ...(row.id === idWithBody ? { text: chatPreview(row.messages) } : {}), projectId: row.projectId ?? null }));
    }
  },
  async apply(plan, scope, isCurrent) {
    const change = plan.change;
    const before = plan.before ?? undefined;
    try {
      if (!await isCurrent()) return 'conflict';
      let verified = false;
      if (change.operation === 'create') {
        verified = change.kind === 'project'
          ? await applyKnowledgeProject(change.title, undefined, isCurrent)
          : await applyKnowledgeDocument({ title: change.title, content: change.text!, conversationId: scope.conversationId }, isCurrent);
      } else if (change.operation === 'edit' && before) {
        if (change.kind === 'note') verified = await applyKnowledgeNote(before, change.text!, isCurrent);
        if (change.kind === 'document') verified = await applyKnowledgeDocument({ title: change.title!, content: change.text!, before }, isCurrent);
        if (change.kind === 'project') verified = await applyKnowledgeProject(change.title!, before, isCurrent);
      } else if (change.operation === 'organize' && before && change.id !== scope.protectedConversationId) {
        const stillCurrent = async () => {
          if (!await isCurrent()) return false;
          if (!change.projectId) return true;
          return (await listProjects()).some(project => project.id === change.projectId &&
            project.name === plan.destination?.title && project.updatedAt === plan.destination?.version) && await isCurrent();
        };
        verified = await applyKnowledgeChatProject(before, change.projectId, stillCurrent);
      }
      return verified ? 'verified' : 'conflict';
    } catch {
      return 'unverified'; // Never repeat an uncertain write.
    }
  },
};
