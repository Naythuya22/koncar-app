import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';

import {
  PROVIDER_PRESETS,
  normalizeBaseUrl,
  type ProviderConfig,
} from './providers';

/**
 * Agent settings persistence (Step 6).
 *
 * Split by sensitivity:
 * - Provider list (incl. custom providers), the active provider and the
 *   chosen model per provider are NOT secret → AsyncStorage.
 * - API keys are secret → expo-secure-store ONLY, one entry per provider
 *   id. Keys are never written to SQLite, AsyncStorage, logs, or backups.
 */

const SETTINGS_KEY = 'koncar.agent.settings.v1';
const KEY_PREFIX = 'koncar.agent.apikey.';

export interface AgentSettings {
  customProviders: ProviderConfig[];
  activeProviderId: string | null;
  /** Chosen model id per provider id. */
  models: Record<string, string>;
}

const EMPTY_SETTINGS: AgentSettings = {
  customProviders: [],
  activeProviderId: null,
  models: {},
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseSettings(raw: string | null): AgentSettings {
  if (!raw) {
    return EMPTY_SETTINGS;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) {
      return EMPTY_SETTINGS;
    }
    const customProviders: ProviderConfig[] = [];
    if (Array.isArray(parsed.customProviders)) {
      for (const entry of parsed.customProviders) {
        if (
          isRecord(entry) &&
          typeof entry.id === 'string' &&
          typeof entry.name === 'string' &&
          typeof entry.baseUrl === 'string'
        ) {
          customProviders.push({
            id: entry.id,
            name: entry.name,
            baseUrl: normalizeBaseUrl(entry.baseUrl),
            custom: true,
          });
        }
      }
    }
    const models: Record<string, string> = {};
    if (isRecord(parsed.models)) {
      for (const [key, value] of Object.entries(parsed.models)) {
        if (typeof value === 'string') {
          models[key] = value;
        }
      }
    }
    return {
      customProviders,
      activeProviderId:
        typeof parsed.activeProviderId === 'string'
          ? parsed.activeProviderId
          : null,
      models,
    };
  } catch {
    return EMPTY_SETTINGS;
  }
}

export async function loadAgentSettings(): Promise<AgentSettings> {
  return parseSettings(await AsyncStorage.getItem(SETTINGS_KEY));
}

export async function saveAgentSettings(
  settings: AgentSettings,
): Promise<void> {
  await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

/** All providers the user can pick: presets first, then customs. */
export function allProviders(settings: AgentSettings): ProviderConfig[] {
  return [...PROVIDER_PRESETS, ...settings.customProviders];
}

export function findProvider(
  settings: AgentSettings,
  providerId: string | null,
): ProviderConfig | null {
  if (!providerId) {
    return null;
  }
  return allProviders(settings).find((p) => p.id === providerId) ?? null;
}

// ---------------------------------------------------------------------------
// API keys — secure store only.
// ---------------------------------------------------------------------------

export async function getApiKey(providerId: string): Promise<string | null> {
  return SecureStore.getItemAsync(`${KEY_PREFIX}${providerId}`);
}

export async function setApiKey(
  providerId: string,
  apiKey: string,
): Promise<void> {
  await SecureStore.setItemAsync(`${KEY_PREFIX}${providerId}`, apiKey);
}

export async function deleteApiKey(providerId: string): Promise<void> {
  await SecureStore.deleteItemAsync(`${KEY_PREFIX}${providerId}`);
}
