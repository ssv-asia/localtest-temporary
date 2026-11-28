import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

export type AgentModelPreference = { provider: string; modelId: string };

function preferenceKey(serverId: string) {
  return `agent_model_pref_${serverId.replace(/[^A-Za-z0-9._-]/g, '_')}`;
}

export async function saveAgentModelPreference(serverId: string, preference: AgentModelPreference) {
  const value = JSON.stringify(preference);
  if (Platform.OS === 'web') localStorage.setItem(preferenceKey(serverId), value);
  else await SecureStore.setItemAsync(preferenceKey(serverId), value);
}

export async function loadAgentModelPreference(serverId: string): Promise<AgentModelPreference | null> {
  try {
    const raw = Platform.OS === 'web'
      ? localStorage.getItem(preferenceKey(serverId))
      : await SecureStore.getItemAsync(preferenceKey(serverId));
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<AgentModelPreference>;
    return typeof value.provider === 'string' && typeof value.modelId === 'string'
      ? { provider: value.provider, modelId: value.modelId }
      : null;
  } catch {
    return null;
  }
}
