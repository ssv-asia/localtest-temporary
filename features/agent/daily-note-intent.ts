export type AgentDailyNoteIntent =
  | { kind: 'open' }
  | { kind: 'append'; content: string }
  | { kind: 'help' };

const today = "(?:today['\u2019]s\\s+)?daily note(?:\\s+for today)?";
const open = new RegExp(`^(?:please\\s+)?(?:open|edit|create|start)\\s+(?:(?:my|the|a|new)\\s+)*${today}[.!?]?$`, 'i');
const append = new RegExp(`^(?:please\\s+)?(?:add|append|save|write)(?:\\s+(?:this|text))?\\s+(?:to|in)\\s+(?:my\\s+)?${today}\\s*:\\s*([\\s\\S]*)$`, 'i');
const noteMutation = /^(?:please\s+)?(?:add|append|save|write|edit|create|start|replace|delete|clear|update)\b[\s\S]*\bdaily note\b/i;

export function parseAgentDailyNoteIntent(input: string): AgentDailyNoteIntent | null {
  const text = input.trim();
  if (open.test(text)) return { kind: 'open' };
  const match = append.exec(text);
  if (match) {
    const content = match[1].trim();
    return content && content.length <= 8_000 ? { kind: 'append', content } : { kind: 'help' };
  }
  if (noteMutation.test(text)) return { kind: 'help' };
  return null;
}
