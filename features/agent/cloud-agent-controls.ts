export type CloudAgentAction = 'new-chat' | 'history' | 'archives' | 'voice-settings';

type Listener = (action: CloudAgentAction) => void;
const listeners = new Set<Listener>();
const archiveListeners = new Set<() => void>();

export function subscribeCloudAgentActions(listener: Listener) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function emitCloudAgentAction(action: CloudAgentAction) {
  listeners.forEach((listener) => listener(action));
}

export function subscribeCloudArchivesChanged(listener: () => void) {
  archiveListeners.add(listener);
  return () => { archiveListeners.delete(listener); };
}

export function emitCloudArchivesChanged() {
  archiveListeners.forEach((listener) => listener());
}
