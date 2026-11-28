import { create } from 'zustand';
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

const STORAGE_KEY = 'servers_list';

export interface Server {
  id: string;
  name: string;
  address: string;
}

interface ServersState {
  servers: Server[];
  loaded: boolean;
  load: () => Promise<void>;
  addServer: (server: Omit<Server, 'id'> & { id?: string }) => Promise<void>;
  updateServer: (id: string, updates: Partial<Omit<Server, 'id'>>) => Promise<void>;
  removeServer: (id: string) => Promise<void>;
}

async function readFromStore(): Promise<Server[]> {
  try {
    if (Platform.OS === 'web') {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : [];
    }
    const raw = await SecureStore.getItemAsync(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

async function writeToStore(servers: Server[]) {
  try {
    const json = JSON.stringify(servers);
    if (Platform.OS === 'web') {
      localStorage.setItem(STORAGE_KEY, json);
    } else {
      await SecureStore.setItemAsync(STORAGE_KEY, json);
    }
  } catch (err) {
    console.error('[Servers Store] Failed to persist servers to secure storage:', err);
    // Storage write failed - this will be caught by callers and shown to user
    throw err;
  }
}

function generateId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function stripTrailingSlashes(url: string): string {
  return (url || '').replace(/\/+$/, '');
}

function normalizeServers(raw: unknown): { servers: Server[]; changed: boolean } {
  const rows = Array.isArray(raw) ? raw : [];
  let changed = !Array.isArray(raw);
  const servers = rows.map((entry: any, index) => {
    const { username, password, ...rest } = entry && typeof entry === 'object' ? entry : {};
    const id = typeof rest.id === 'string' && rest.id.trim() ? rest.id : generateId();
    const address = stripTrailingSlashes(typeof rest.address === 'string' ? rest.address : '');
    const name = typeof rest.name === 'string' && rest.name.trim()
      ? rest.name.trim()
      : `Computer ${index + 1}`;
    if (username || password || id !== rest.id || address !== rest.address || name !== rest.name) changed = true;
    return { id, name, address };
  });
  return { servers, changed };
}

export const useServersStore = create<ServersState>((set, get) => ({
  servers: [],
  loaded: false,

  load: async () => {
    const raw = await readFromStore();
    const normalized = normalizeServers(raw);
    const servers = normalized.servers;
    set({ servers, loaded: true });
    if (normalized.changed) {
      await writeToStore(servers);
    }
  },

  addServer: async (server) => {
    const id = server.id ?? generateId();
    const name = typeof server.name === 'string' && server.name.trim()
      ? server.name.trim()
      : `Computer ${get().servers.length + 1}`;
    const newServer: Server = { ...server, id, name, address: stripTrailingSlashes(server.address) };
    const existingIndex = get().servers.findIndex((entry) => entry.id === newServer.id);
    const servers =
      existingIndex >= 0
        ? get().servers.map((entry, index) =>
            index === existingIndex ? newServer : entry,
          )
        : [...get().servers, newServer];
    set({ servers });
    await writeToStore(servers);
  },

  updateServer: async (id, updates) => {
    const sanitized = updates.address != null ? { ...updates, address: stripTrailingSlashes(updates.address) } : updates;
    const servers = get().servers.map((s) =>
      s.id === id ? { ...s, ...sanitized } : s,
    );
    set({ servers });
    await writeToStore(servers);
  },

  removeServer: async (id) => {
    const servers = get().servers.filter((s) => s.id !== id);
    set({ servers });
    await writeToStore(servers);
  },
}));
