export type GatewayCloudTool = {
  type: 'function';
  function: { name: string; description: string; parameters: Record<string, unknown> };
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function parseGatewayCloudTools(body: unknown, requireExecution: boolean): GatewayCloudTool[] {
  if (!isRecord(body) || body.available === false || !Array.isArray(body.tools) ||
      (requireExecution && body.executionAvailable !== true)) return [];
  const serverExecutes = body.executionAvailable === true;
  const legacyName = /^archive_(list|create|rename|delete|delete_files|list_files|search|read|write_batch)$/;
  // Version-one server-executed productivity families. New operations within
  // these families need no mobile release. This never registers a local tool.
  const serverKnowledgeName = /^(?:archive|knowledge|notes)_[a-z][a-z0-9_]{0,49}$/;
  const seen = new Set<string>();
  return body.tools.slice(0, 64).flatMap((entry: unknown) => {
    if (!isRecord(entry) || typeof entry.name !== 'string' ||
        !(serverExecutes ? serverKnowledgeName : legacyName).test(entry.name) ||
        seen.has(entry.name) || typeof entry.description !== 'string' ||
        !entry.description.trim() || entry.description.length > 640) return [];
    const parameters = entry.inputSchema ?? { type: 'object', properties: {} };
    if (!isRecord(parameters) || parameters.type !== 'object' ||
        JSON.stringify(parameters).length > 12_000) return [];
    seen.add(entry.name);
    return [{ type: 'function', function: { name: entry.name, description: entry.description, parameters } }];
  });
}

export type GatewayArchiveFocusIntent = 'choose-archive' | 'open-your-knowledge' | 'presentation-only';

export function parseGatewayArchiveFocus(value: unknown): GatewayArchiveFocusIntent {
  if (!value || typeof value !== 'object') return 'choose-archive';
  const catalog = value as { version?: unknown; actions?: unknown };
  if (catalog.version !== 1 || !Array.isArray(catalog.actions) || catalog.actions.length > 12) return 'choose-archive';
  const match = catalog.actions.filter(x => x && typeof x === 'object' && x.id === 'agent.archive-focus');
  if (match.length !== 1) return 'choose-archive';
  const intent = match[0].intent;
  return intent === 'open-your-knowledge' || intent === 'presentation-only' ? intent : 'choose-archive';
}
