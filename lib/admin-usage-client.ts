import { adminFetch } from './admin-client';

type ApiRecord = Record<string, unknown>;
export type UsageModel = { id: string; name: string; modality: 'text' | 'image' | 'video' };
export type UsageTransaction = { kind: string; amountPaise: number; balanceAfter: number; createdAt: number };
export type MemberUsage = {
  eligible: boolean; adminUsageEnabled: boolean; plan: string; balancePaise: number;
  selectedModels: string[]; history: UsageTransaction[];
};
export type RequestSample = { requests: number; failed: number; tokens: number | null };

function record(value: unknown): ApiRecord {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('Invalid Gateway response.');
  return value as ApiRecord;
}
function amount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value);
}
function label(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 200;
}
function scopedEmail(email: string) {
  const canonical = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(canonical) || canonical.length > 254) throw new Error('Enter an exact member email.');
  return canonical;
}
export async function fetchAdminMemberUsage(token: string, email: string, signal?: AbortSignal): Promise<MemberUsage> {
  const canonical = scopedEmail(email);
  const url = '/admin/usage-member?email=' + encodeURIComponent(canonical);
  const data = record(await adminFetch<unknown>(token, url, { method: 'GET', signal }));
  if (data.ok !== true || data.email !== canonical || typeof data.eligible !== 'boolean' ||
    typeof data.adminUsageEnabled !== 'boolean' || !label(data.plan) || !amount(data.balancePaise) || data.balancePaise < 0 ||
    !Array.isArray(data.selectedModels) || !data.selectedModels.every(label) || !Array.isArray(data.history)) {
    throw new Error('Could not verify the usage record for this member.');
  }
  const history = data.history.slice(0, 10).map((entry): UsageTransaction => {
    const row = record(entry);
    if (!label(row.kind) || !amount(row.amountPaise) || !amount(row.balanceAfter) || !amount(row.createdAt) || row.createdAt < 0 || row.createdAt > 8.64e12) {
      throw new Error('Invalid prepaid history from Gateway.');
    }
    return { kind: row.kind, amountPaise: row.amountPaise, balanceAfter: row.balanceAfter, createdAt: row.createdAt };
  });
  return {
    eligible: data.eligible, adminUsageEnabled: data.adminUsageEnabled, plan: data.plan,
    balancePaise: data.balancePaise, selectedModels: [...new Set(data.selectedModels)].slice(0, 40), history,
  };
}
export async function fetchAdminUsageCatalog(token: string, signal?: AbortSignal): Promise<UsageModel[]> {
  const data = record(await adminFetch<unknown>(token, '/admin/usage-catalog', { method: 'GET', signal }));
  if (data.ok !== true || !Array.isArray(data.models)) throw new Error('Live catalog unavailable.');
  return data.models.slice(0, 1500).map((entry): UsageModel => {
    const row = record(entry);
    if (!label(row.id) || !label(row.name) || (row.modality !== 'text' && row.modality !== 'image' && row.modality !== 'video')) throw new Error('Invalid catalog entry.');
    return { id: row.id, name: row.name, modality: row.modality };
  });
}
export async function fetchAdminRequestSample(token: string, email: string, signal?: AbortSignal): Promise<RequestSample> {
  const canonical = scopedEmail(email);
  const data = record(await adminFetch<unknown>(token, '/admin/logs/requests?email=' + encodeURIComponent(canonical) + '&n=20', { method: 'GET', signal }));
  if (data.email !== canonical || !Array.isArray(data.requests) || data.requests.length > 20) {
    throw new Error('Could not verify the request sample for this member.');
  }
  const rows = data.requests.map(record);
  if (rows.some(row => typeof row.ok !== 'boolean')) throw new Error('Invalid request metrics from Gateway.');
  const tokens = rows.every(row => amount(row.tokens) && row.tokens >= 0) ? rows.reduce((sum, row) => sum + (row.tokens as number), 0) : null;
  return { requests: rows.length, failed: rows.filter(row => row.ok === false).length, tokens };
}

export type MemberDiagnostics = { activeAgents: number; lastChatRequestAt: number | null; recordedPeriodTokens: number | null };
export async function fetchAdminMemberDiagnostics(token: string, email: string, signal?: AbortSignal): Promise<MemberDiagnostics> {
  const path = '/admin/member-diagnostics?email=' + encodeURIComponent(scopedEmail(email));
  const response = record(await adminFetch<unknown>(token, path, { method: 'GET', signal }));
  if (response.ok !== true) throw new Error('Member diagnostics unavailable.');
  const data = record(response.diagnostics);
  const devices = record(data.devices);
  const usage = record(data.usage);
  const sessions = record(data.sessions);
  if (sessions.historyAvailable !== false || !amount(devices.agentActiveCount) || devices.agentActiveCount < 0 ||
      !(usage.lastChatRequestAt === null || (amount(usage.lastChatRequestAt) && usage.lastChatRequestAt > 0 && usage.lastChatRequestAt < 8.64e12)) ||
      !(usage.recordedPeriodTokens === null || (amount(usage.recordedPeriodTokens) && usage.recordedPeriodTokens >= 0))) {
    throw new Error('Invalid member diagnostics from Gateway.');
  }
  return { activeAgents: devices.agentActiveCount, lastChatRequestAt: usage.lastChatRequestAt as number | null,
    recordedPeriodTokens: usage.recordedPeriodTokens as number | null };
}