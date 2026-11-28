import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

export type AgentModelPreference = { provider: string; modelId: string };

function preferenceKey(scope: string) {
  return `agent_model_pref_${scope.replace(/[^A-Za-z0-9._-]/g, '_')}`;
}

export async function saveAgentModelPreference(scope: string, preference: AgentModelPreference) {
  const key = preferenceKey(scope);
  const value = JSON.stringify(preference);
  if (Platform.OS === 'web') localStorage.setItem(key, value);
  else await SecureStore.setItemAsync(key, value);
}

export async function loadAgentModelPreference(scope: string): Promise<AgentModelPreference | null> {
  try {
    const key = preferenceKey(scope);
    const raw = Platform.OS === 'web' ? localStorage.getItem(key) : await SecureStore.getItemAsync(key);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<AgentModelPreference>;
    return typeof value.provider === 'string' && typeof value.modelId === 'string'
      ? { provider: value.provider, modelId: value.modelId }
      : null;
  } catch {
    return null;
  }
}
