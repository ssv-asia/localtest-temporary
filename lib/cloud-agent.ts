import { parseGatewayArchiveFocus, parseGatewayCloudTools } from '@/features/agent/gateway-cloud-tool-manifest';
import { parseIosArchiveDiscovery, type IosArchiveAction } from '@/features/agent/ios-archive-action';
import { resilientFetch } from '@/lib/gateway-client';
import type { ChatJob } from '@/lib/chat-jobs';
import { createChatJob } from '@/lib/chat-jobs';
import type { ChatMessage } from '@/lib/gateway-client';

export interface ManagedArchive {
  id: string;
  name: string;
  subject: string;
  createdAt: string;
  updatedAt: string;
  visibility: 'private' | 'public';
  source?: 'managed' | 'github-user';
  repoFullName?: string | null;
}

export interface ManagedArchiveFile {
  path: string;
  size: number;
  updatedAt?: string;
  entryType?: 'file' | 'directory';
}

export interface CloudAgentTool {
  [key: string]: unknown;
  type: 'function';
  function: { name: string; description: string; parameters: Record<string, unknown> };
}

async function readGatewayJson<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => ({})) as { error?: string | { message?: string } };
  if (!response.ok) {
    const message = typeof body.error === 'string' ? body.error : body.error?.message;
    throw new Error(message || `Gateway request failed (${response.status}).`);
  }
  return body as T;
}

export async function listManagedArchiveCatalog(token: string): Promise<{ archives: ManagedArchive[]; unlinkAvailable: boolean; createAvailable: boolean }> {
  const response = await resilientFetch('/v1/archives', { headers: { Authorization: `Bearer ${token}` } });
  const body = await readGatewayJson<{ archives?: ManagedArchive[]; capabilities?: { unlink?: unknown; ownedArchiveCreate?: unknown } }>(response);
  return { archives: Array.isArray(body.archives) ? body.archives : [], unlinkAvailable: body.capabilities?.unlink === true, createAvailable: body.capabilities?.ownedArchiveCreate === true };
}

export async function listManagedArchives(token: string): Promise<ManagedArchive[]> {
  return (await listManagedArchiveCatalog(token)).archives;
}

export async function unlinkSingleManagedGithubArchive(token: string, archive: ManagedArchive): Promise<void> {
  if (archive.source !== 'github-user' || !/^[a-f0-9]{20}$/.test(archive.id) || !archive.updatedAt) throw new Error('Choose a linked GitHub archive.');
  const response = await resilientFetch(`/v1/archives/${archive.id}/unlink`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ confirmation: 'unlink', expectedUpdatedAt: archive.updatedAt }),
  }, { singleAttempt: true, retries: 0 });
  const body = await readGatewayJson<{ ok?: boolean; disconnected?: boolean; archiveId?: string; repositoryDeleted?: boolean }>(response);
  if (body.ok !== true || body.disconnected !== true || body.archiveId !== archive.id || body.repositoryDeleted !== false) {
    throw new Error('Unlink not verified. Refresh the archive list before trying again.');
  }
}

/** Links one repo the user explicitly selected in the GitHub picker to their
 *  account-scoped Cloud Agent catalog. The Gateway encrypts the OAuth token
 *  before retaining it so background jobs can perform approved Git operations. */
export async function linkGithubArchive(token: string, githubToken: string, repoFullName: string): Promise<ManagedArchive> {
  const response = await resilientFetch('/v1/archives/github/link', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ githubToken, repoFullName }),
  });
  const body = await readGatewayJson<{ archive: ManagedArchive }>(response);
  return body.archive;
}

export async function disconnectGithubArchives(token: string): Promise<void> {
  const response = await resilientFetch('/v1/archives/github', {
    method: 'DELETE', headers: { Authorization: `Bearer ${token}` },
  });
  await readGatewayJson<{ ok: boolean; disconnected: boolean }>(response);
}

export async function createManagedArchive(token: string, name: string, subject = ''): Promise<ManagedArchive> {
  const response = await resilientFetch('/v1/archives', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ name, subject }),
  }, { singleAttempt: true, retries: 0, attemptTimeoutMs: 24_000 });
  const body = await readGatewayJson<{ archive?: ManagedArchive; starterFiles?: string[]; starterFilesVerified?: boolean }>(response);
  if (response.status !== 201 || !body.archive || !/^[a-f0-9]{20}$/.test(body.archive.id) ||
      body.archive.name !== name.trim() || body.archive.visibility !== 'private' || body.archive.source !== 'managed' ||
      body.starterFilesVerified !== true || !Array.isArray(body.starterFiles) || body.starterFiles.length !== 4 ||
      !['index.md','agents.md','plan.md','soul.md'].every(path => body.starterFiles?.includes(path))) {
    throw new Error('Archive creation could not be verified. Refresh your archives before trying again.');
  }
  return body.archive;
}

export async function updateManagedArchive(token: string, archiveId: string, updates: { name?: string; subject?: string }): Promise<ManagedArchive> {
  const response = await resilientFetch(`/v1/archives/${encodeURIComponent(archiveId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(updates),
  });
  const body = await readGatewayJson<{ archive: ManagedArchive }>(response);
  return body.archive;
}

export async function deleteManagedArchive(token: string, archiveId: string): Promise<void> {
  const response = await resilientFetch(`/v1/archives/${encodeURIComponent(archiveId)}`, {
    method: 'DELETE', headers: { Authorization: `Bearer ${token}` },
  }, { singleAttempt: true, retries: 0 });
  await readGatewayJson<{ ok: boolean }>(response);
}

export async function writeManagedArchiveFile(token: string, archiveId: string, path: string, content: string, expectedUpdatedAt?: string): Promise<{ manifestVersion: number; fileUpdatedAt: string; verified: boolean; path: string }> {
  const response = await resilientFetch(`/v1/archives/${encodeURIComponent(archiveId)}/file?${new URLSearchParams({ path }).toString()}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ content, ...(expectedUpdatedAt ? { expectedUpdatedAt } : {}) }),
  });
  const body = await readGatewayJson<{ manifestVersion?: number; fileUpdatedAt?: string; verified?: boolean; path?: string }>(response);
  return { manifestVersion: Number(body.manifestVersion) || 0, fileUpdatedAt: String(body.fileUpdatedAt || ''), verified: body.verified === true, path: typeof body.path === 'string' ? body.path : '' };
}

export async function deleteManagedArchiveFile(token: string, archiveId: string, path: string): Promise<void> {
  const query = new URLSearchParams({ path });
  const response = await resilientFetch(`/v1/archives/${encodeURIComponent(archiveId)}/file?${query.toString()}`, {
    method: 'DELETE', headers: { Authorization: `Bearer ${token}` },
  });
  await readGatewayJson<{ deleted: string[] }>(response);
}

export async function renameManagedArchiveFile(token: string, archiveId: string, path: string, newPath: string, expectedUpdatedAt: string): Promise<{ manifestVersion: number; fileUpdatedAt: string; verified: boolean; path: string }> {
  const query = new URLSearchParams({ path });
  const response = await resilientFetch(`/v1/archives/${encodeURIComponent(archiveId)}/file?${query.toString()}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ newPath, expectedUpdatedAt }),
  });
  const body = await readGatewayJson<{ manifestVersion?: number; fileUpdatedAt?: string; verified?: boolean; path?: string }>(response);
  return { manifestVersion: Number(body.manifestVersion) || 0, fileUpdatedAt: String(body.fileUpdatedAt || ''), verified: body.verified === true, path: typeof body.path === 'string' ? body.path : '' };
}

export async function listManagedArchiveFiles(token: string, archiveId: string, offset = 0, limit = 100, path = ''): Promise<{ files: ManagedArchiveFile[]; total: number; nextOffset: number | null; manifestVersion: number }> {
  const query = new URLSearchParams({ offset: String(Math.max(0, offset)), limit: String(Math.min(200, Math.max(1, limit))) });
  if (path) query.set('path', path);
  const response = await resilientFetch(`/v1/archives/${encodeURIComponent(archiveId)}/files?${query.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const body = await readGatewayJson<{ files?: ManagedArchiveFile[]; total?: number; offset?: number; hasMore?: boolean; manifestVersion?: number }>(response);
  const files = Array.isArray(body.files) ? body.files : [];
  const nextOffset = body.hasMore ? (body.offset ?? offset) + files.length : null;
  return { files, total: Number(body.total) || 0, nextOffset, manifestVersion: Number(body.manifestVersion) || 0 };
}

export async function readManagedArchiveFile(token: string, archiveId: string, path: string): Promise<{ content: string; truncated: boolean; manifestVersion: number; fileUpdatedAt?: string }> {
  const query = new URLSearchParams({ path });
  const response = await resilientFetch(`/v1/archives/${encodeURIComponent(archiveId)}/file?${query.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const body = await readGatewayJson<{ content?: string; truncated?: boolean; manifestVersion?: number; fileUpdatedAt?: string }>(response);
  return { content: typeof body.content === 'string' ? body.content : '', truncated: !!body.truncated, manifestVersion: Number(body.manifestVersion) || 0, fileUpdatedAt: body.fileUpdatedAt };
}

export async function loadCloudAgentCatalog(token: string, requireExecution = false) {
  const response = await resilientFetch('/v1/agent/cloud/tools', { headers: { Authorization: `Bearer ${token}` } });
  const body = await readGatewayJson<{ available?: boolean; executionAvailable?: boolean; error?: string; tools?: { name: string; description: string; inputSchema?: Record<string, unknown> }[]; clientActions?: unknown }>(response);
  if (body.available === false) throw new Error(body.error || 'Private Git archives are not configured. [ARCHIVE-503]');
  return { tools: parseGatewayCloudTools(body, requireExecution), archiveActions: parseIosArchiveDiscovery(body),
    archiveFocusIntent: parseGatewayArchiveFocus(body.clientActions) };
}

export async function startIosForegroundArchiveAction(input: {
  token: string;
  conversationId: string;
  turnId: string;
  action: IosArchiveAction;
  approval?: { request: string; preview: string };
  signal?: AbortSignal;
}): Promise<string> {
  const confirming = input.action.name === 'archive_edit_confirm';
  if (confirming !== Boolean(input.approval)) throw new Error('Review the exact archive edit first.');
  const messages: ChatMessage[] = input.approval
    ? [{ role: 'user', content: input.approval.request }, { role: 'assistant', content: input.approval.preview },
       { role: 'user', content: 'Confirm' }]
    : [{ role: 'user', content: 'Perform this explicit first-party archive action.' }];
  const response = await resilientFetch('/v1/chat/jobs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${input.token}` },
    body: JSON.stringify({
      idempotencyKey: `cloud-agent:${input.conversationId}:${input.turnId}`,
      model: 'openrouter/unlimited',
      conversationId: input.conversationId,
      messages,
      options: { agentRequest: true, managedArchiveAgent: true, archiveAction: input.action },
    }),
  }, { singleAttempt: true, retries: 0, attemptTimeoutMs: 25_000, signal: input.signal });
  const body = await readGatewayJson<Partial<ChatJob>>(response);
  if (response.status !== 201 || body.status !== 'completed' || body.firstPartyOnly !== true ||
      body.servedModel !== null || typeof body.text !== 'string' || !body.text.trim() || body.text.length > 64_000) {
    throw new Error('The Gateway did not return a verified first-party archive result.');
  }
  return body.text;
}

export async function startCloudAgentJob(input: {
  token: string;
  conversationId: string;
  turnId: string;
  messages: ChatMessage[];
  pushToken?: string;
  tools: CloudAgentTool[];
  model?: string;
  iosArchiveCheckIn?: boolean;
  gatewayToolDispatch?: boolean;
}): Promise<ChatJob> {
  return createChatJob({
    token: input.token,
    idempotencyKey: `cloud-agent:${input.conversationId}:${input.turnId}`,
    model: input.model || 'openrouter/unlimited',
    messages: input.messages,
    tools: input.tools,
    toolChoice: 'auto',
    parallelToolCalls: false,
    conversationId: input.conversationId,
    pushToken: input.pushToken,
    options: { agentRequest: true, managedArchiveAgent: true, ...(input.iosArchiveCheckIn ? { iosCloudArchiveCheckIn: true } : {}), ...(input.gatewayToolDispatch ? { toolDispatch: 'gateway-v1' } : {}) },
  });
}
