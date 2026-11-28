import { useCallback, useEffect, useMemo, useState } from 'react';
import type { AgentConfigHandle } from '@expertai/client';
import { loadAgentModelPreference, saveAgentModelPreference } from '@/features/agent/model-preference';

// Gateway models surfaced by the existing Agent Chat model picker. These IDs
// are the Gateway's public routes; the Gateway resolves provider model IDs and
// plan entitlement server-side.
const GATEWAY_MODELS = [
  { id: 'openrouter/unlimited', name: 'Expert AI', provider: 'Expert AI', reasoning: false, input: ['text'] as ('text' | 'image')[] },
  { id: 'expert-ai/claude-haiku', name: 'Claude Haiku 5.5', provider: 'Expert AI', reasoning: false, input: ['text'] as ('text' | 'image')[] },
  { id: 'expert-ai/claude-sonnet', name: 'Claude Sonnet 5.5', provider: 'Expert AI', reasoning: false, input: ['text'] as ('text' | 'image')[] },
  { id: 'expert-ai/gpt-luna', name: 'GPT-6 Luna', provider: 'Expert AI', reasoning: false, input: ['text'] as ('text' | 'image')[] },
];

export function useCloudAgentConfig(account = ''): AgentConfigHandle {
  const [mode, setMode] = useState<'chat' | 'plan'>('chat');
  const [selectedModelId, setSelectedModelId] = useState(GATEWAY_MODELS[0].id);
  const selectedModel = GATEWAY_MODELS.find((item) => item.id === selectedModelId) ?? GATEWAY_MODELS[0];

  useEffect(() => {
    let active = true;
    if (!account) return () => { active = false; };
    void loadAgentModelPreference(`gateway-cloud:${account}`).then((saved) => {
      if (active && saved) {
        const model = GATEWAY_MODELS.find((item) => item.id === saved.modelId && item.provider === saved.provider);
        if (model) setSelectedModelId(model.id);
      }
    });
    return () => { active = false; };
  }, [account]);
  const state = useMemo(() => ({
    model: selectedModel,
    thinkingLevel: 'medium',
    mode,
    isStreaming: false,
  }), [mode, selectedModel]);
  const models = useMemo(() => GATEWAY_MODELS, []);
  const setModel = useCallback(async ({ provider, modelId }: { provider: string; modelId: string }) => {
    const model = GATEWAY_MODELS.find((item) => item.id === modelId && item.provider === provider);
    if (!model) throw new Error('This model is not available through the Expert AI Gateway.');
    setSelectedModelId(model.id);
    if (account) await saveAgentModelPreference(`gateway-cloud:${account}`, { provider, modelId });
  }, [account]);
  const setThinkingLevel = useCallback(async () => {}, []);
  const updateMode: AgentConfigHandle['setMode'] = useCallback(async (next) => {
    if (next === 'chat' || next === 'plan') setMode(next);
  }, []);
  const retry = useCallback(() => {}, []);

  return {
    state,
    models,
    isLoading: false,
    error: null,
    setModel,
    setThinkingLevel,
    setMode: updateMode,
    reload: async () => {},
    retry,
  };
}
