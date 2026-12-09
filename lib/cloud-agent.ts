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

export async function listManagedArchives(token: string): Promise<ManagedArchive[]> {
  const response = await resilientFetch('/v1/archives', { headers: { Authorization: `Bearer ${token}` } });
  const body = await readGatewayJson<{ archives?: ManagedArchive[] }>(response);
  return Array.isArray(body.archives) ? body.archives : [];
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
  });
  const body = await readGatewayJson<{ archive: ManagedArchive }>(response);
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
  });
  await readGatewayJson<{ ok: boolean }>(response);
}

export async function writeManagedArchiveFile(token: string, archiveId: string, path: string, content: string, expectedUpdatedAt?: string): Promise<{ manifestVersion: number; fileUpdatedAt: string }> {
  const response = await resilientFetch(`/v1/archives/${encodeURIComponent(archiveId)}/file?${new URLSearchParams({ path }).toString()}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ content, ...(expectedUpdatedAt ? { expectedUpdatedAt } : {}) }),
  });
  const body = await readGatewayJson<{ manifestVersion?: number; fileUpdatedAt?: string }>(response);
  return { manifestVersion: Number(body.manifestVersion) || 0, fileUpdatedAt: String(body.fileUpdatedAt || '') };
}

export async function deleteManagedArchiveFile(token: string, archiveId: string, path: string): Promise<void> {
  const query = new URLSearchParams({ path });
  const response = await resilientFetch(`/v1/archives/${encodeURIComponent(archiveId)}/file?${query.toString()}`, {
    method: 'DELETE', headers: { Authorization: `Bearer ${token}` },
  });
  await readGatewayJson<{ deleted: string[] }>(response);
}

export async function renameManagedArchiveFile(token: string, archiveId: string, path: string, newPath: string, expectedUpdatedAt: string): Promise<{ manifestVersion: number; fileUpdatedAt: string }> {
  const query = new URLSearchParams({ path });
  const response = await resilientFetch(`/v1/archives/${encodeURIComponent(archiveId)}/file?${query.toString()}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ newPath, expectedUpdatedAt }),
  });
  const body = await readGatewayJson<{ manifestVersion?: number; fileUpdatedAt?: string }>(response);
  return { manifestVersion: Number(body.manifestVersion) || 0, fileUpdatedAt: String(body.fileUpdatedAt || '') };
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

export async function loadCloudAgentTools(token: string, requireExecution = false): Promise<CloudAgentTool[]> {
  const response = await resilientFetch('/v1/agent/cloud/tools', { headers: { Authorization: `Bearer ${token}` } });
  const body = await readGatewayJson<{ available?: boolean; executionAvailable?: boolean; error?: string; tools?: { name: string; description: string; inputSchema?: Record<string, unknown> }[] }>(response);
  if (body.available === false) throw new Error(body.error || 'Private Git archives are not configured. [ARCHIVE-503]');
  // Keep this allowlist aligned with the Gateway schema. Omitting lifecycle
  // tools here silently made rename/delete unavailable to the cloud agent even
  // though the Gateway implemented them.
  if (requireExecution && body.executionAvailable !== true) return [];
  return (body.tools ?? []).filter((tool) => /^archive_(list|create|rename|delete|delete_files|list_files|search|read|write_batch)$/.test(tool.name)).map((tool) => ({
    type: 'function',
    function: { name: tool.name, description: tool.description, parameters: tool.inputSchema ?? { type: 'object', properties: {} } },
  }));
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
    options: { agentRequest: true, managedArchiveAgent: true, ...(input.iosArchiveCheckIn ? { iosCloudArchiveCheckIn: true } : {}) },
  });
}
