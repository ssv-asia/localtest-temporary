import { resilientFetch } from '@/lib/gateway-client';
import { checkedConnectionToolReceipt, parseConnectionCatalog, parseConnectionTools,
  toolQuery, validConnectionId, validFlowId, type ReviewedConnection, type ReviewedConnectionTool } from './connection-contract';

async function send(token: string, suffix: string, post?: Record<string, unknown>): Promise<unknown> {
  if (!token) throw Error('Sign in to review your available connections.');
  const response = await resilientFetch('/v1/connections/' + suffix, {
    method: post ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + token, ...(post ? { 'Content-Type': 'application/json' } : {}) },
    ...(post ? { body: JSON.stringify(post) } : {}),
  }, { singleAttempt: true, retries: 0, attemptTimeoutMs: 18_000 });
  if (!response.ok || (suffix.endsWith('/start') && response.status !== 201)) throw Error('This reviewed connection is not currently available.');
  const raw = await response.text();
  if (raw.length > 72_000) throw Error('The connection response could not be verified.');
  try { return JSON.parse(raw); } catch { throw Error('The connection response could not be verified.'); }
}

export async function loadConnections(token: string) {
  return parseConnectionCatalog(await send(token,'catalog'));
}
export async function startConnection(token: string, id: string) {
  if (!validConnectionId(id)) throw Error('Choose an available reviewed connection.');
  return send(token,id + '/start', { confirm:true });
}
export async function readConnectionFlow(token: string, id: string) {
  if (!validFlowId(id)) throw Error('This is not a verified connection attempt.');
  return send(token,'flows/' + id);
}
export async function loadConnectionTools(token: string, connections: readonly ReviewedConnection[]) {
  if (!connections.some(item => item.eligible && item.status === 'connected')) return [];
  return parseConnectionTools(await send(token,'tools'), connections);
}
export async function invokeConnectionTool(token: string, tool: ReviewedConnectionTool, raw: string, isCurrent: () => Promise<boolean>) {
  // Re-resolve the exact advertised tool to reject disconnected, revoked, or
  // changed capabilities even if this sheet still holds an old selection.
  if (!await isCurrent()) throw Error('Reopen Connections in the current chat.');
  const live = (await loadConnectionTools(token, await loadConnections(token))).find(item =>
    item.id === tool.id && item.connectionId === tool.connectionId && item.label === tool.label &&
    item.minimum === tool.minimum && item.maximum === tool.maximum);
  const query = live && toolQuery(live, raw);
  if (!live || !query || !await isCurrent()) throw Error('The approved tool is no longer available.');
  const result = checkedConnectionToolReceipt(await send(token,'tools/' + live.id + '/invoke', { arguments:{ query }, confirm:true }), live);
  if (!await isCurrent()) throw Error('The chat changed before the result could be shown.');
  return result;
}

export async function revokeConnection(token: string, id: string, isCurrent: () => Promise<boolean>) {
  if (!validConnectionId(id) || !await isCurrent()) throw Error('Reopen Connections in the current chat.');
  const current = (await loadConnections(token)).find(row => row.id === id);
  if (!current?.eligible || current.status !== 'connected' || !await isCurrent()) throw Error('This connection is no longer active.');
  const body = await send(token,id + '/revoke', { confirm:true }) as { id?: unknown; status?: unknown } | null;
  if (body?.id !== id || body.status !== 'disabled' || !await isCurrent()) throw Error('The disconnect could not be verified.');
}
