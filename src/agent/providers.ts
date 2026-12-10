/**
 * AI provider presets for the Agent tab (Step 6).
 *
 * Every provider is spoken to through the OpenAI-compatible chat-completions
 * shape — including Gemini, via Google's official OpenAI-compatibility
 * endpoint (verified against Google AI Studio docs, 2026-12-10):
 *   base URL  https://generativelanguage.googleapis.com/v1beta/openai
 *   chat      POST {base}/chat/completions   (Bearer key)
 *   models    GET  {base}/models             (Bearer key)
 * Function calling is supported on that endpoint.
 *
 * A provider config carries NO secret: API keys live only in
 * expo-secure-store (see agentStore.ts), never here, never in SQLite,
 * never in a backup.
 */

export interface ProviderConfig {
  /** Stable id: a preset id ('deepseek', …) or 'custom-<uuid>'. */
  id: string;
  name: string;
  /** OpenAI-compatible base URL, no trailing slash. */
  baseUrl: string;
  custom: boolean;
}

export const PROVIDER_PRESETS: ProviderConfig[] = [
  {
    id: 'deepseek',
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    custom: false,
  },
  {
    id: 'gemini',
    name: 'Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    custom: false,
  },
  {
    id: 'groq',
    name: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    custom: false,
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    custom: false,
  },
];

export function isPresetProviderId(id: string): boolean {
  return PROVIDER_PRESETS.some((p) => p.id === id);
}

/** Strip trailing slashes so `${baseUrl}/models` never double-slashes. */
export function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}
