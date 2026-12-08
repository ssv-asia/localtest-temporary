import { resilientFetch } from '@/lib/gateway-client';

export const RECOMMENDED_AGENT_MODEL_ID = 'openrouter/unlimited';
export const GATEWAY_AGENT_MODEL_PROVIDER = 'Expert AI';
export type AgentCatalogModel = {
  id: string;
  name: string;
  provider: string;
  description?: string;
  input: ('text' | 'image')[];
  reasoning: boolean;
};
export type AgentModelCatalog = { models: AgentCatalogModel[]; entitlement?: string };

const RECOMMENDED: AgentCatalogModel = {
  id: RECOMMENDED_AGENT_MODEL_ID,
  name: 'Expert AI',
  provider: GATEWAY_AGENT_MODEL_PROVIDER,
  description: 'Automatically choose an eligible model for this turn.',
  input: ['text'],
  reasoning: false,
};
export const FALLBACK_AGENT_MODELS: AgentCatalogModel[] = [RECOMMENDED];

function asObject(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

export function parseAgentModelCatalog(payload: unknown): AgentModelCatalog {
  const body = asObject(payload);
  if (body?.ok !== true || !Array.isArray(body.models)) throw new Error('The Gateway returned no model catalog.');
  const models = [...FALLBACK_AGENT_MODELS];
  const usedIds = new Set([RECOMMENDED_AGENT_MODEL_ID]);
  for (const value of body.models.slice(0, 96)) {
    const entry = asObject(value);
    // Catalog owns eligibility and the exact ID. Never accept a raw provider ID,
    // a locally guessed model, or a model read only from previous preferences.
    if (!entry || entry.eligible === false || entry.available === false || entry.enabled === false || typeof entry.id !== 'string' || !/^expert-ai\/[a-z0-9][a-z0-9-]{0,71}$/.test(entry.id) || usedIds.has(entry.id)) continue;
    if (typeof entry.label !== 'string' || !entry.label.trim() || entry.label.length > 100) continue;
    const description = typeof entry.description === 'string' ? entry.description.trim().slice(0, 180) : undefined;
    usedIds.add(entry.id);
    models.push({
      id: entry.id,
      name: entry.label.trim(),
      provider: GATEWAY_AGENT_MODEL_PROVIDER,
      description,
      input: ['text'],
      reasoning: false,
    });
  }
  const entitlement = typeof body.entitlement === 'string' && /^[a-z][a-z0-9_-]{0,31}$/.test(body.entitlement) ? body.entitlement : undefined;
  return { models, entitlement };
}

export async function loadAgentModelCatalog(token: string, signal?: AbortSignal): Promise<AgentModelCatalog> {
  const response = await resilientFetch('/v1/agent/models', {
    headers: { Authorization: `Bearer ${token}` },
  }, { retries: 0, attemptTimeoutMs: 4_000, signal });
  if (!response.ok) throw new Error('Couldn’t load models available to this account.');
  return parseAgentModelCatalog(await response.json());
}
