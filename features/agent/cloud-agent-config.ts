import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AgentConfigHandle } from '@expertai/client';
import { FALLBACK_AGENT_MODELS, GATEWAY_AGENT_MODEL_PROVIDER, RECOMMENDED_AGENT_MODEL_ID, loadAgentModelCatalog, type AgentModelCatalog } from '@/lib/agent-model-catalog';

type Scope = { token: string; account: string; tier: string };
type CatalogState = { scope: Scope; status: 'loading' | 'ready' | 'error'; catalog?: AgentModelCatalog };
type Choice = { scope: Scope; id: string; entitlement?: string };
type GatewayAgentConfig = AgentConfigHandle & { modelIdForToken: (requestToken: string) => string };
const catalogError = 'Only Expert AI is available right now. Refresh to check other models.';

function isSameScope(a: Scope | undefined, b: Scope): boolean {
  return !!a && a.token === b.token && a.account === b.account && a.tier === b.tier;
}

export function useCloudAgentConfig(account: string, token: string, tier: string, requireExplicitModel = false): GatewayAgentConfig {
  const scope = useMemo(() => ({ account, token, tier }), [account, token, tier]);
  const activeScope = useRef(scope);
  activeScope.current = scope;
  const latest = useRef<CatalogState | null>(null);
  const choice = useRef<Choice | null>(null);
  const invalidChoice = useRef<Scope | null>(null);
  const pending = useRef<{ scope: Scope; controller: AbortController; promise: Promise<void> } | null>(null);
  const [snapshot, setSnapshot] = useState<CatalogState | null>(null);
  const [mode, setMode] = useState<'chat' | 'plan'>('chat');
  const [unavailableChoice, setUnavailableChoice] = useState<Scope | null>(null);
  const [selected, setSelected] = useState<Choice | null>(null);

  const load = useCallback((): Promise<void> => {
    if (!scope.token || !scope.account || !isSameScope(activeScope.current, scope)) return Promise.resolve();
    if (pending.current && isSameScope(pending.current.scope, scope)) return pending.current.promise;
    pending.current?.controller.abort();

    const controller = new AbortController();
    // While revalidating membership, requests fall back to Recommended. The
    // current choice can survive only if the new reply still authorizes it.
    const loading: CatalogState = { scope, status: 'loading' };
    latest.current = loading;
    setSnapshot(loading);
    const commit = (next: CatalogState) => {
      if (controller.signal.aborted || !isSameScope(activeScope.current, scope)) return;
      const existing = choice.current;
      if (existing && isSameScope(existing.scope, scope)
        && (!next.catalog || existing.entitlement !== next.catalog.entitlement || !next.catalog.models.some(model => model.id === existing.id))) {
        choice.current = null;
        setSelected(null);
        if (requireExplicitModel) { invalidChoice.current = scope; setUnavailableChoice(scope); }
      }
      latest.current = next;
      setSnapshot(next);
    };
    const promise = loadAgentModelCatalog(scope.token, controller.signal)
      .then(catalog => commit({ scope, status: 'ready', catalog }))
      .catch(() => commit({ scope, status: 'error' }))
      .finally(() => {
        if (pending.current?.controller === controller) pending.current = null;
      });
    pending.current = { scope, controller, promise };
    return promise;
  }, [scope, requireExplicitModel]);

  useEffect(() => {
    if (choice.current && !isSameScope(choice.current.scope, scope)) {
      choice.current = null;
      setSelected(null);
    }
    if (invalidChoice.current && !isSameScope(invalidChoice.current, scope)) {
      invalidChoice.current = null; setUnavailableChoice(null);
    }
    void load();
    return () => {
      if (pending.current && isSameScope(pending.current.scope, scope)) {
        pending.current.controller.abort();
        pending.current = null;
      }
    };
  }, [scope, load]);

  const modelIdForToken = useCallback((requestToken: string): string => {
    const current = latest.current;
    const picked = choice.current;
    const auth = activeScope.current;
    if (requireExplicitModel && requestToken === auth.token && isSameScope(invalidChoice.current ?? undefined, auth)) {
      throw new Error('Your selected model is no longer verified. Choose a model again.');
    }
    if (requireExplicitModel && requestToken === auth.token && picked && isSameScope(picked.scope, auth) && current?.status === 'loading') {
      throw new Error('Checking the selected model. Your draft is still here.');
    }
    if (!requestToken || auth.token !== requestToken || !current?.catalog || current.status !== 'ready'
      || !isSameScope(current.scope, auth) || !picked || !isSameScope(picked.scope, auth)
      || picked.entitlement !== current.catalog.entitlement || !current.catalog.models.some(model => model.id === picked.id)) {
      return RECOMMENDED_AGENT_MODEL_ID;
    }
    return picked.id;
  }, [requireExplicitModel]);

  const setModel = useCallback(async ({ provider, modelId }: { provider: string; modelId: string }) => {
    if (provider !== GATEWAY_AGENT_MODEL_PROVIDER || !isSameScope(scope, activeScope.current)) {
      throw new Error('This model is not available through the Expert AI Gateway.');
    }
    if (modelId === RECOMMENDED_AGENT_MODEL_ID) {
      choice.current = null;
      setSelected(null);
      invalidChoice.current = null; setUnavailableChoice(null);
      return;
    }
    const current = latest.current;
    if (!current?.catalog || current.status !== 'ready' || !isSameScope(current.scope, scope)
      || !current.catalog.models.some(model => model.id === modelId)) {
      throw new Error('This model is not available through the Expert AI Gateway.');
    }
    const next = { scope, id: modelId, entitlement: current.catalog.entitlement };
    invalidChoice.current = null; setUnavailableChoice(null);
    choice.current = next;
    setSelected(next);
  }, [scope]);

  const active = snapshot && isSameScope(snapshot.scope, scope) ? snapshot : null;
  const models = active?.catalog?.models ?? FALLBACK_AGENT_MODELS;
  const selectedModel = (selected && isSameScope(selected.scope, scope) ? models.find(model => model.id === selected.id) : undefined) ?? models[0];
  const state = useMemo(() => ({ model: selectedModel, thinkingLevel: 'medium', mode, isStreaming: false }), [selectedModel, mode]);
  const setThinkingLevel = useCallback(async () => {}, []);
  const updateMode: AgentConfigHandle['setMode'] = useCallback(async (next) => {
    if (next === 'chat' || next === 'plan') setMode(next);
  }, []);
  const retry = useCallback(() => { void load(); }, [load]);

  return { source: 'gateway', state, models, isLoading: !!token && (!active || active.status === 'loading'), error: isSameScope(unavailableChoice ?? undefined, scope) ? 'Your selected model is no longer verified. Choose Expert AI or another available model to continue.' : active?.status === 'error' ? catalogError : null, setModel, setThinkingLevel, setMode: updateMode, reload: load, retry, modelIdForToken };
}
