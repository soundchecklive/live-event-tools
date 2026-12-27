import { MCP_REQUEST_TIMEOUT_MS } from './constants.ts';
import { sanitizeForTerminal } from './directory.ts';

export interface McpToolSummary {
  name: string;
  title?: string | undefined;
  description?: string | undefined;
  readOnly: boolean;
}

export interface McpToolDefinition extends McpToolSummary {
  inputSchema?: unknown;
  outputSchema?: unknown;
  annotations?: Record<string, unknown> | undefined;
}

export interface McpFetchResponseLike {
  status: number;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
}

export type McpFetchLike = (
  input: string,
  init?: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    signal?: AbortSignal;
  }
) => Promise<McpFetchResponseLike>;

export interface McpListToolsOptions {
  fetchImpl: McpFetchLike;
  mcpUrl: string;
  apiKey?: string | undefined;
  signal?: AbortSignal | undefined;
  timeoutMs?: number | undefined;
}

export interface McpListToolsResult {
  ok: boolean;
  status?: number | undefined;
  tools?: McpToolDefinition[] | undefined;
  error?: string | undefined;
  code?: string | undefined;
}

export interface McpCallToolOptions {
  fetchImpl: McpFetchLike;
  mcpUrl: string;
  apiKey?: string | undefined;
  name: string;
  args: Record<string, unknown>;
  signal?: AbortSignal | undefined;
  timeoutMs?: number | undefined;
}

export interface McpCallToolResult {
  ok: boolean;
  status?: number | undefined;
  isError?: boolean | undefined;
  data?: unknown;
  text?: string | undefined;
  content?: unknown[] | undefined;
  error?: string | undefined;
  code?: string | undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function redactSecret(text: string, secret: string | undefined): string {
  if (!secret || secret.length === 0) return text;
  return text.split(secret).join('[REDACTED]');
}

function combineSignals(timeoutMs: number, callerSignal: AbortSignal | undefined): AbortSignal {
  const timeout = AbortSignal.timeout(timeoutMs);
  if (!callerSignal) return timeout;
  return AbortSignal.any([callerSignal, timeout]);
}

export function parseMcpJsonRpcPayload(contentType: string, raw: string, expectedId: number): unknown {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return undefined;
  if (!contentType.toLowerCase().includes('text/event-stream')) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return undefined;
    }
  }
  const normalized = raw.replace(/\r\n/g, '\n');
  const blocks = normalized.split('\n\n');
  let lastParsed: unknown = undefined;
  for (const block of blocks) {
    const dataLines: string[] = [];
    for (const line of block.split('\n')) {
      if (line.startsWith('data:')) {
        const rest = line.slice(5);
        dataLines.push(rest.startsWith(' ') ? rest.slice(1) : rest);
      }
    }
    if (dataLines.length === 0) continue;
    const payload = dataLines.join('\n').trim();
    if (payload.length === 0) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(payload);
    } catch {
      continue;
    }
    lastParsed = parsed;
    if (isRecord(parsed) && parsed.id === expectedId) {
      return parsed;
    }
  }
  return lastParsed;
}

function formatHttpFailure(
  status: number,
  headers: { get(name: string): string | null },
  payload: unknown,
  rawText: string,
  apiKey: string | undefined
): { error: string; code: string } {
  if (status === 401) {
    return {
      code: 'UNAUTHORIZED',
      error: 'authentication failed (401): run "soundcheck login" or check SOUNDCHECK_API_KEY',
    };
  }
  if (status === 403) {
    const detail = extractServerMessage(payload, rawText, apiKey);
    const suffix = detail ? `: ${detail}` : '';
    return {
      code: 'FORBIDDEN',
      error: `forbidden (403)${suffix}; check API key scope (READ_ONLY keys cannot run write tools)`,
    };
  }
  if (status === 429) {
    const retryAfter = headers.get('retry-after');
    const retryText = retryAfter ? ` (retry after ${sanitizeForTerminal(retryAfter)}s)` : '';
    const detail = extractServerMessage(payload, rawText, apiKey);
    const suffix = detail ? `: ${detail}` : '';
    return {
      code: 'RATE_LIMITED',
      error: `rate limited (429)${retryText}${suffix}`,
    };
  }
  if (status === 503) {
    return {
      code: 'UNAVAILABLE',
      error: 'service temporarily unavailable (503); try again shortly',
    };
  }
  const detail = extractServerMessage(payload, rawText, apiKey);
  return {
    code: 'HTTP_ERROR',
    error: detail ? `request failed (${status}): ${detail}` : `request failed (${status})`,
  };
}

function extractServerMessage(payload: unknown, rawText: string, apiKey: string | undefined): string {
  let candidate: string | undefined;
  if (isRecord(payload)) {
    if (isRecord(payload.error) && typeof payload.error.message === 'string') {
      candidate = payload.error.message;
    } else if (typeof payload.message === 'string') {
      candidate = payload.message;
    } else if (typeof payload.error === 'string') {
      candidate = payload.error;
    }
  }
  if (candidate === undefined && rawText.trim().length > 0 && rawText.trim().length < 240) {
    candidate = rawText.trim();
  }
  if (candidate === undefined) return '';
  return sanitizeForTerminal(redactSecret(candidate, apiKey));
}

function extractRpcError(payload: unknown, apiKey: string | undefined): { error: string; code: string } | null {
  if (!isRecord(payload) || !isRecord(payload.error)) return null;
  const message =
    typeof payload.error.message === 'string'
      ? sanitizeForTerminal(redactSecret(payload.error.message, apiKey))
      : 'MCP JSON-RPC error';
  const code =
    typeof payload.error.code === 'number' || typeof payload.error.code === 'string'
      ? String(payload.error.code)
      : 'RPC_ERROR';
  return { error: message || 'MCP JSON-RPC error', code };
}

function normalizeToolDefinition(raw: unknown): McpToolDefinition | null {
  if (!isRecord(raw) || typeof raw.name !== 'string' || raw.name.length === 0) return null;
  const annotations = isRecord(raw.annotations) ? raw.annotations : undefined;
  const readOnly = annotations?.readOnlyHint === true;
  const title = typeof raw.title === 'string' ? raw.title : undefined;
  const description = typeof raw.description === 'string' ? raw.description : undefined;
  return {
    name: raw.name,
    readOnly,
    ...(title !== undefined ? { title } : {}),
    ...(description !== undefined ? { description } : {}),
    ...(raw.inputSchema !== undefined ? { inputSchema: raw.inputSchema } : {}),
    ...(raw.outputSchema !== undefined ? { outputSchema: raw.outputSchema } : {}),
    ...(annotations !== undefined ? { annotations } : {}),
  };
}

function firstTextContent(content: unknown[]): string | undefined {
  for (const item of content) {
    if (isRecord(item) && item.type === 'text' && typeof item.text === 'string') {
      return item.text;
    }
  }
  return undefined;
}

function tryParseJson(raw: string): { ok: true; value: unknown } | { ok: false } {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return { ok: false };
  try {
    return { ok: true, value: JSON.parse(trimmed) };
  } catch {
    return { ok: false };
  }
}

async function postMcpRpc(input: {
  fetchImpl: McpFetchLike;
  mcpUrl: string;
  apiKey?: string | undefined;
  extraHeaders?: Record<string, string> | undefined;
  body: Record<string, unknown>;
  expectedId: number;
  signal?: AbortSignal | undefined;
  timeoutMs?: number | undefined;
}): Promise<
  | { ok: true; status: number; payload: unknown }
  | { ok: false; status?: number | undefined; error: string; code: string }
> {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
    ...(input.extraHeaders ?? {}),
  };
  if (input.apiKey !== undefined && input.apiKey.length > 0) {
    headers.authorization = `Bearer ${input.apiKey}`;
  }
  let response: McpFetchResponseLike;
  try {
    response = await input.fetchImpl(input.mcpUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(input.body),
      signal: combineSignals(input.timeoutMs ?? MCP_REQUEST_TIMEOUT_MS, input.signal),
    });
  } catch {
    return { ok: false, code: 'NETWORK_ERROR', error: 'request failed (network error or timeout)' };
  }
  let rawText: string;
  try {
    rawText = await response.text();
  } catch {
    return {
      ok: false,
      status: response.status,
      code: 'INVALID_RESPONSE',
      error: 'request failed (could not read response body)',
    };
  }
  const contentType = response.headers.get('content-type') ?? '';
  const payload = parseMcpJsonRpcPayload(contentType, rawText, input.expectedId);
  if (response.status < 200 || response.status >= 300) {
    const failure = formatHttpFailure(response.status, response.headers, payload, rawText, input.apiKey);
    return { ok: false, status: response.status, error: failure.error, code: failure.code };
  }
  if (payload === undefined) {
    return {
      ok: false,
      status: response.status,
      code: 'INVALID_RESPONSE',
      error: 'request failed (invalid JSON-RPC response)',
    };
  }
  const rpcError = extractRpcError(payload, input.apiKey);
  if (rpcError !== null) {
    return { ok: false, status: response.status, error: rpcError.error, code: rpcError.code };
  }
  return { ok: true, status: response.status, payload };
}

export async function listMcpTools(options: McpListToolsOptions): Promise<McpListToolsResult> {
  const rpc = await postMcpRpc({
    fetchImpl: options.fetchImpl,
    mcpUrl: options.mcpUrl,
    apiKey: options.apiKey,
    extraHeaders: { 'x-mcp-toolsets': 'all' },
    body: { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} },
    expectedId: 1,
    signal: options.signal,
    timeoutMs: options.timeoutMs,
  });
  if (!rpc.ok) {
    return { ok: false, status: rpc.status, error: rpc.error, code: rpc.code };
  }
  const result = isRecord(rpc.payload) ? rpc.payload.result : undefined;
  const rawTools = isRecord(result) && Array.isArray(result.tools) ? result.tools : null;
  if (rawTools === null) {
    return {
      ok: false,
      status: rpc.status,
      code: 'INVALID_RESPONSE',
      error: 'request failed (unexpected tools/list response shape)',
    };
  }
  const tools: McpToolDefinition[] = [];
  for (const rawTool of rawTools) {
    const normalized = normalizeToolDefinition(rawTool);
    if (normalized !== null) tools.push(normalized);
  }
  return { ok: true, status: rpc.status, tools };
}

export async function callMcpTool(options: McpCallToolOptions): Promise<McpCallToolResult> {
  const rpc = await postMcpRpc({
    fetchImpl: options.fetchImpl,
    mcpUrl: options.mcpUrl,
    apiKey: options.apiKey,
    body: {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: options.name, arguments: options.args },
    },
    expectedId: 1,
    signal: options.signal,
    timeoutMs: options.timeoutMs,
  });
  if (!rpc.ok) {
    return { ok: false, status: rpc.status, error: rpc.error, code: rpc.code };
  }
  const result = isRecord(rpc.payload) ? rpc.payload.result : undefined;
  if (!isRecord(result)) {
    return {
      ok: false,
      status: rpc.status,
      code: 'INVALID_RESPONSE',
      error: 'request failed (unexpected tools/call response shape)',
    };
  }
  const isError = result.isError === true;
  const content = Array.isArray(result.content) ? result.content : undefined;
  const text = content !== undefined ? firstTextContent(content) : undefined;
  const redactedText = text !== undefined ? redactSecret(text, options.apiKey) : undefined;
  let data: unknown = undefined;
  if (result.structuredContent !== undefined) {
    data = result.structuredContent;
  } else if (redactedText !== undefined) {
    const parsed = tryParseJson(redactedText);
    if (parsed.ok) data = parsed.value;
  }
  if (isError) {
    const errorMessage =
      redactedText !== undefined
        ? sanitizeForTerminal(redactedText)
        : `tool "${options.name}" reported an error`;
    return {
      ok: false,
      status: rpc.status,
      isError: true,
      ...(data !== undefined ? { data } : {}),
      ...(redactedText !== undefined ? { text: redactedText } : {}),
      ...(content !== undefined ? { content } : {}),
      code: 'TOOL_ERROR',
      error: errorMessage,
    };
  }
  return {
    ok: true,
    status: rpc.status,
    isError: false,
    ...(data !== undefined ? { data } : {}),
    ...(redactedText !== undefined ? { text: redactedText } : {}),
    ...(content !== undefined ? { content } : {}),
  };
}
