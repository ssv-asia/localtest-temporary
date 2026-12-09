export type ConnectionScope = { token: string; turnId: string };
export type FlowStatus = 'authorization_pending' | 'connected' | 'cancelled' | 'expired' | 'disabled';
type CatalogStatus = FlowStatus | 'not_connected' | 'unavailable';
export type ReviewedConnection = { id: string; label: string; eligible: boolean; status: CatalogStatus };
export type BrowserFlow = { flowId: string; authorizationUrl: string; expiresAt: number };
export type ReviewedConnectionTool = { id: string; connectionId: string; label: string; minimum: number; maximum: number };
export const CONNECTOR_AUTHORIZATION_BASE = 'https://api.ssv.asia/v1/connections/authorize/';
export const validConnectionId = (id: unknown): id is string => typeof id === 'string' && id.trim() === id && /^[a-z][a-z0-9_]{1,31}$/.test(id);
export const validFlowId = (id: unknown): id is string => typeof id === 'string' && id.length === 32 && /^[a-f0-9]{32}$/.test(id);
const validToolId = (id: unknown): id is string => typeof id === 'string' && id.trim() === id && /^[a-z][a-z0-9_]{1,63}$/.test(id);
const flowStatuses = new Set<unknown>(['authorization_pending','connected','cancelled','expired','disabled']);
const record = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const label = (x: unknown): x is string => typeof x === 'string' && !!x.trim() && x.length <= 80 && !/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(x);

export function isConnectionsCommand(value: string) {
  return /^(?:\/connections|(?:please\s+)?(?:open|show)\s+(?:(?:my|your)\s+)?connections)[.!?]?$/i.test(value.trim());
}

export function parseConnectionCatalog(body: unknown): ReviewedConnection[] {
  if (!record(body) || !Array.isArray(body.connections) || body.connections.length > 30) throw Error('Could not verify the connection catalog.');
  const ids = new Set<string>();
  return body.connections.map(row => {
    if (!record(row) || !validConnectionId(row.id) || ids.has(row.id) || !label(row.label) || typeof row.eligible !== 'boolean' ||
      (!flowStatuses.has(row.status) && row.status !== 'not_connected' && row.status !== 'unavailable')) throw Error('Could not verify the connection catalog.');
    ids.add(row.id);
    return { id: row.id, label: row.label, eligible: row.eligible, status: row.status as CatalogStatus };
  });
}

export function checkedBrowserFlow(body: unknown, now=Date.now()): BrowserFlow {
  if (!record(body) || body.status !== 'authorization_pending' || !validFlowId(body.flowId) ||
      body.authorizationUrl !== CONNECTOR_AUTHORIZATION_BASE + body.flowId || typeof body.expiresAt !== 'number' ||
      !Number.isSafeInteger(body.expiresAt) || body.expiresAt <= now || body.expiresAt > now + 30 * 60_000) {
    throw Error('The browser handoff could not be verified.');
  }
  return { flowId: body.flowId, authorizationUrl: body.authorizationUrl, expiresAt: body.expiresAt };
}

export function checkedConnectionStatus(body: unknown, id: string, flow: BrowserFlow): FlowStatus {
  if (!record(body) || body.id !== id || body.flowId !== flow.flowId || body.expiresAt !== flow.expiresAt || !flowStatuses.has(body.status)) {
    throw Error('Could not verify this connection attempt.');
  }
  return body.status as FlowStatus;
}

export function parseConnectionTools(body: unknown, connections: readonly ReviewedConnection[]): ReviewedConnectionTool[] {
  if (!record(body) || !Array.isArray(body.tools) || body.tools.length > 30) throw Error('Could not verify the tool catalog.');
  const active = new Set(connections.filter(row => row.eligible && row.status === 'connected').map(row => row.id));
  const seen = new Set<string>();
  return body.tools.flatMap(row => {
    if (!record(row) || !validToolId(row.id) || seen.has(row.id) || !label(row.label) || !validConnectionId(row.connectionId) ||
      row.readOnly !== true || !active.has(row.connectionId) || !record(row.inputSchema)) return [];
    const shape = row.inputSchema;
    if (shape.type !== 'object' || shape.additionalProperties !== false || !Array.isArray(shape.required) ||
      shape.required.length !== 1 || shape.required[0] !== 'query' || !record(shape.properties) ||
      Object.keys(shape.properties).length !== 1 || !record(shape.properties.query)) return [];
    const property = shape.properties.query;
    // Recognize one bounded native text control, not arbitrary executable schemas.
    if (Object.keys(property).some(key => !['type','minLength','maxLength','description'].includes(key)) ||
      property.type !== 'string' || typeof property.minLength !== 'number' || typeof property.maxLength !== 'number' ||
      !Number.isSafeInteger(property.minLength) || !Number.isSafeInteger(property.maxLength) ||
      property.minLength < 1 || property.maxLength < property.minLength || property.maxLength > 500) return [];
    seen.add(row.id);
    return [{ id: row.id, connectionId: row.connectionId, label: row.label, minimum: property.minLength, maximum: property.maxLength }];
  });
}

export function toolQuery(tool: ReviewedConnectionTool, raw: string): string | null {
  const value = raw.trim();
  return value.length >= tool.minimum && value.length <= tool.maximum &&
    !/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(value) ? value : null;
}

export function checkedConnectionToolReceipt(body: unknown, tool: ReviewedConnectionTool): string {
  if (!record(body) || body.toolId !== tool.id || body.firstPartyOnly !== true || !record(body.result) ||
      typeof body.result.text !== 'string' || !body.result.text.trim() || body.result.text.length > 16_000) {
    throw Error('This tool result could not be verified.');
  }
  return body.result.text;
}

/** In-memory scope. Responses from the browser are never parsed or accepted. */
export function createConnectionHandoff(deps: {
  isCurrent: () => Promise<boolean>;
  start: (id: string) => Promise<unknown>;
  open: (url: string) => Promise<unknown>;
  status: (flowId: string) => Promise<unknown>;
  now?: () => number;
}) {
  let revision = 0;
  let pending: { id: string; flow: BrowserFlow } | null = null;
  let started = false;
  let browserOpened = false;
  const seen = new Set<string>();
  async function ensureCurrent(generation: number) {
    if (generation !== revision || !await deps.isCurrent() || generation !== revision) throw Error('Return to the chat where you started this connection.');
  }
  async function refresh(): Promise<FlowStatus | null> {
    const item = pending;
    if (!item) return null;
    const generation = revision;
    await ensureCurrent(generation);
    const response = await deps.status(item.flow.flowId);
    await ensureCurrent(generation);
    if (item !== pending) return null;
    const status = checkedConnectionStatus(response, item.id, item.flow);
    if (status !== 'authorization_pending') pending = null;
    return status;
  }
  async function connect(row: ReviewedConnection) {
    if (started || pending || !validConnectionId(row.id) || !row.eligible ||
        !['not_connected','cancelled','expired'].includes(row.status)) throw Error('This connection cannot be started right now.');
    started = true;
    const generation = revision;
    try {
      await ensureCurrent(generation);
      const flow = checkedBrowserFlow(await deps.start(row.id), (deps.now ?? Date.now)());
      await ensureCurrent(generation);
      if (seen.has(flow.flowId) || seen.size >= 100) throw Error('Reopen Connections before trying again.');
      seen.add(flow.flowId);
      pending = { id: row.id, flow };
      browserOpened = true;
      // A dismissed browser does not prove cancellation or connection.
      try { await deps.open(flow.authorizationUrl); } finally { if (generation === revision) browserOpened = false; }
      return await refresh();
    } finally { if (generation === revision) started = false; }
  }
  return { connect, refresh, canRefresh: () => pending !== null && !browserOpened,
    clear: () => { revision++; pending = null; started = false; browserOpened = false; } };
}
