import { normalizeBaseUrl } from './providers';
import type { AgentToolCall } from './agentTools';

/**
 * Minimal OpenAI-compatible chat-completions client (Step 6).
 *
 * The request-building and response-parsing functions are pure so they are
 * unit-testable in plain node; only `fetchModels` / `sendChatCompletion`
 * touch the network (through the global fetch, injectable for tests).
 * The API key is passed in per call and never stored or logged here.
 */

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  /** Present on assistant messages that requested tool calls. */
  tool_calls?: {
    id: string;
    type: 'function';
    function: { name: string; arguments: string };
  }[];
  /** Present on tool-result messages. */
  tool_call_id?: string;
}

export interface ToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export class AgentApiError extends Error {
  status: number | null;

  constructor(message: string, status: number | null) {
    super(message);
    this.name = 'AgentApiError';
    this.status = status;
  }
}

export function buildChatRequestBody(input: {
  model: string;
  messages: ChatMessage[];
  tools: ToolDefinition[];
}): Record<string, unknown> {
  return {
    model: input.model,
    messages: input.messages,
    tools: input.tools,
    tool_choice: 'auto',
  };
}

export interface ParsedChatResponse {
  content: string | null;
  toolCalls: AgentToolCall[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Parse an OpenAI-shaped chat-completion response body. Tool-call arguments
 * arrive as a JSON string; a malformed string degrades to an empty argument
 * object so tool validation can reject it with a clear message instead of
 * crashing here.
 */
export function parseChatResponse(json: unknown): ParsedChatResponse {
  if (!isRecord(json) || !Array.isArray(json.choices)) {
    throw new AgentApiError('Unexpected response shape from provider', null);
  }
  const first: unknown = json.choices[0];
  if (!isRecord(first) || !isRecord(first.message)) {
    throw new AgentApiError('Unexpected response shape from provider', null);
  }
  const message = first.message;
  const content =
    typeof message.content === 'string' ? message.content : null;
  const toolCalls: AgentToolCall[] = [];
  if (Array.isArray(message.tool_calls)) {
    for (const raw of message.tool_calls) {
      if (!isRecord(raw) || !isRecord(raw.function)) {
        continue;
      }
      const name =
        typeof raw.function.name === 'string' ? raw.function.name : '';
      const rawArgs =
        typeof raw.function.arguments === 'string'
          ? raw.function.arguments
          : '';
      let args: Record<string, unknown> = {};
      try {
        const parsed: unknown = rawArgs ? JSON.parse(rawArgs) : {};
        if (isRecord(parsed)) {
          args = parsed;
        }
      } catch {
        args = {};
      }
      toolCalls.push({
        id: typeof raw.id === 'string' ? raw.id : '',
        name,
        arguments: args,
      });
    }
  }
  return { content, toolCalls };
}

/** Parse an OpenAI-shaped GET /models body into a list of model ids. */
export function parseModelsResponse(json: unknown): string[] {
  if (!isRecord(json) || !Array.isArray(json.data)) {
    throw new AgentApiError('Unexpected models response from provider', null);
  }
  const ids: string[] = [];
  for (const entry of json.data) {
    if (isRecord(entry) && typeof entry.id === 'string' && entry.id) {
      ids.push(entry.id);
    }
  }
  return ids;
}

type FetchFn = typeof fetch;

async function readErrorMessage(response: Response): Promise<string> {
  try {
    const body: unknown = await response.json();
    if (isRecord(body) && isRecord(body.error)) {
      const message = body.error.message;
      if (typeof message === 'string' && message) {
        return message;
      }
    }
  } catch {
    // fall through to the generic message
  }
  return `Provider returned HTTP ${response.status}`;
}

export async function fetchModels(
  baseUrl: string,
  apiKey: string,
  fetchFn: FetchFn = fetch,
): Promise<string[]> {
  const response = await fetchFn(`${normalizeBaseUrl(baseUrl)}/models`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  if (!response.ok) {
    throw new AgentApiError(
      await readErrorMessage(response),
      response.status,
    );
  }
  return parseModelsResponse(await response.json());
}

export async function sendChatCompletion(
  baseUrl: string,
  apiKey: string,
  input: { model: string; messages: ChatMessage[]; tools: ToolDefinition[] },
  fetchFn: FetchFn = fetch,
): Promise<ParsedChatResponse> {
  const response = await fetchFn(
    `${normalizeBaseUrl(baseUrl)}/chat/completions`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(buildChatRequestBody(input)),
    },
  );
  if (!response.ok) {
    throw new AgentApiError(
      await readErrorMessage(response),
      response.status,
    );
  }
  return parseChatResponse(await response.json());
}
