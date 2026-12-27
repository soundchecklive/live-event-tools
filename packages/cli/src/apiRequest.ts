import { API_REQUEST_TIMEOUT_MS } from './constants.ts';
import { sanitizeForTerminal } from './directory.ts';
import {
  AGENT_CLAIM_POLL_PATH,
  AGENT_CLAIM_START_PATH,
  buildAgentClaimsCreateRequest,
  buildAgentClaimsTokenCreateRequest,
  buildDirectoryCitiesListRequest,
  buildDirectoryCityDetailRequest,
  DIRECTORY_CITIES_PATH,
  type StartAgentClaimRequestBody,
} from './generated/apiClient.generated.ts';
import { normalizeApiPath } from './urls.ts';

export const ALLOWED_API_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;
export type ApiMethod = (typeof ALLOWED_API_METHODS)[number];

const FORBIDDEN_USER_HEADERS = new Set(['authorization', 'host', 'cookie', 'proxy-authorization']);
const HEADER_NAME_RE = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;

function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

export interface ApiFetchResponseLike {
  status: number;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
}

export type ApiFetchLike = (
  input: string,
  init?: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    signal?: AbortSignal;
  }
) => Promise<ApiFetchResponseLike>;

export interface ApiRequestOptions {
  fetchImpl: ApiFetchLike;
  apiUrl: string;
  method: string;
  path: string;
  query?: Array<[string, string]> | undefined;
  headers?: Record<string, string> | undefined;
  body?: string | undefined;
  apiKey?: string | undefined;
  signal?: AbortSignal | undefined;
  timeoutMs?: number | undefined;
}

export interface ApiRequestResult {
  ok: boolean;
  status?: number | undefined;
  method: string;
  path: string;
  data?: unknown;
  text?: string | undefined;
  error?: string | undefined;
  code?: string | undefined;
}

export function parseApiMethod(raw: string): ApiMethod {
  const upper = raw.trim().toUpperCase();
  for (const method of ALLOWED_API_METHODS) {
    if (upper === method) return method;
  }
  throw new Error(`unsupported HTTP method "${raw}" (expected one of: ${ALLOWED_API_METHODS.join(', ')})`);
}

export function parseQueryParams(entries: string[]): Array<[string, string]> {
  const parsed: Array<[string, string]> = [];
  for (const entry of entries) {
    const eqIndex = entry.indexOf('=');
    if (eqIndex <= 0) {
      throw new Error(`--query must be "key=value" (got "${sanitizeForTerminal(entry)}")`);
    }
    const key = entry.slice(0, eqIndex);
    const value = entry.slice(eqIndex + 1);
    if (hasControlChar(key) || hasControlChar(value)) {
      throw new Error('--query must not contain control characters');
    }
    parsed.push([key, value]);
  }
  return parsed;
}

export function parseUserHeaders(entries: string[]): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const entry of entries) {
    if (hasControlChar(entry)) {
      throw new Error('--header must not contain control characters');
    }
    const colonIndex = entry.indexOf(':');
    if (colonIndex <= 0) {
      throw new Error(`--header must be "Name: Value" (got "${sanitizeForTerminal(entry)}")`);
    }
    const name = entry.slice(0, colonIndex).trim();
    const value = entry.slice(colonIndex + 1).trim();
    if (name.length === 0 || !HEADER_NAME_RE.test(name)) {
      throw new Error(`invalid header name "${sanitizeForTerminal(name)}"`);
    }
    if (FORBIDDEN_USER_HEADERS.has(name.toLowerCase())) {
      throw new Error(`refusing to override forbidden header "${name}"`);
    }
    headers[name] = value;
  }
  return headers;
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

function buildTargetUrl(apiUrl: string, normalizedPath: string, query: Array<[string, string]>): string {
  const base = apiUrl.replace(/\/+$/, '');
  const full = new URL(`${base}${normalizedPath}`);
  for (const [key, value] of query) {
    full.searchParams.append(key, value);
  }
  return full.toString();
}

function extractErrorMessage(data: unknown, text: string, apiKey: string | undefined): string {
  if (typeof data === 'object' && data !== null && !Array.isArray(data)) {
    const record = data as Record<string, unknown>;
    if (typeof record.message === 'string' && record.message.trim().length > 0) {
      return sanitizeForTerminal(redactSecret(record.message, apiKey));
    }
    if (typeof record.error === 'string' && record.error.trim().length > 0) {
      return sanitizeForTerminal(redactSecret(record.error, apiKey));
    }
  }
  const trimmed = text.trim();
  if (trimmed.length > 0 && trimmed.length < 240) {
    return sanitizeForTerminal(redactSecret(trimmed, apiKey));
  }
  return '';
}

function resolveGeneratedRequest(
  method: ApiMethod,
  normalizedPath: string,
  body: string | undefined
): { method: ApiMethod; path: string; body?: string | undefined } | null {
  const queryIndex = normalizedPath.indexOf('?');
  const pathOnly = queryIndex === -1 ? normalizedPath : normalizedPath.slice(0, queryIndex);
  const querySuffix = queryIndex === -1 ? '' : normalizedPath.slice(queryIndex);
  if (method === 'GET' && pathOnly === DIRECTORY_CITIES_PATH) {
    const req = buildDirectoryCitiesListRequest();
    return { method: req.method, path: `${req.path}${querySuffix}` };
  }
  const cityPrefix = `${DIRECTORY_CITIES_PATH}/`;
  if (method === 'GET' && pathOnly.startsWith(cityPrefix)) {
    const rest = pathOnly.slice(cityPrefix.length);
    if (rest.length > 0 && !rest.includes('/')) {
      const cityKey = decodeURIComponent(rest);
      const req = buildDirectoryCityDetailRequest(cityKey);
      return { method: req.method, path: `${req.path}${querySuffix}` };
    }
  }
  if (method === 'POST' && pathOnly === AGENT_CLAIM_START_PATH && body !== undefined) {
    try {
      const parsed = JSON.parse(body) as unknown;
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
        const req = buildAgentClaimsCreateRequest(parsed as StartAgentClaimRequestBody);
        return { method: req.method, path: `${req.path}${querySuffix}`, body: req.body };
      }
    } catch {
      return null;
    }
  }
  if (method === 'POST' && pathOnly === AGENT_CLAIM_POLL_PATH && body !== undefined) {
    try {
      const parsed = JSON.parse(body) as unknown;
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
        const record = parsed as Record<string, unknown>;
        if (typeof record.claim_token === 'string') {
          const req = buildAgentClaimsTokenCreateRequest({ claim_token: record.claim_token });
          return { method: req.method, path: `${req.path}${querySuffix}`, body: req.body };
        }
      }
    } catch {
      return null;
    }
  }
  return null;
}

export async function sendApiRequest(options: ApiRequestOptions): Promise<ApiRequestResult> {
  const method = parseApiMethod(options.method);
  const normalizedPath = normalizeApiPath(options.path);
  if (method === 'GET' && options.body !== undefined) {
    throw new Error('GET requests cannot include a body');
  }
  const generated = resolveGeneratedRequest(method, normalizedPath, options.body);
  const effectiveMethod = generated?.method ?? method;
  const effectivePath = generated?.path ?? normalizedPath;
  const effectiveBody = generated?.body ?? options.body;
  const targetUrl = buildTargetUrl(options.apiUrl, effectivePath, options.query ?? []);
  const headers: Record<string, string> = {
    accept: 'application/json',
    ...(options.headers ?? {}),
  };
  if (effectiveBody !== undefined) {
    const hasContentType = Object.keys(headers).some((key) => key.toLowerCase() === 'content-type');
    if (!hasContentType) {
      headers['content-type'] = 'application/json';
    }
  }
  if (options.apiKey !== undefined && options.apiKey.length > 0) {
    headers.authorization = `Bearer ${options.apiKey}`;
  }
  let response: ApiFetchResponseLike;
  try {
    response = await options.fetchImpl(targetUrl, {
      method: effectiveMethod,
      headers,
      ...(effectiveBody !== undefined ? { body: effectiveBody } : {}),
      signal: combineSignals(options.timeoutMs ?? API_REQUEST_TIMEOUT_MS, options.signal),
    });
  } catch {
    return {
      ok: false,
      method,
      path: normalizedPath,
      code: 'NETWORK_ERROR',
      error: 'request failed (network error or timeout)',
    };
  }
  let rawText: string;
  try {
    rawText = await response.text();
  } catch {
    return {
      ok: false,
      status: response.status,
      method,
      path: normalizedPath,
      code: 'INVALID_RESPONSE',
      error: 'request failed (could not read response body)',
    };
  }
  const redactedText = redactSecret(rawText, options.apiKey);
  let data: unknown = undefined;
  if (redactedText.trim().length > 0) {
    try {
      data = JSON.parse(redactedText);
    } catch {
      data = undefined;
    }
  }
  if (response.status < 200 || response.status >= 300) {
    if (response.status === 401) {
      return {
        ok: false,
        status: response.status,
        method,
        path: normalizedPath,
        ...(data !== undefined ? { data } : {}),
        code: 'UNAUTHORIZED',
        error: 'authentication failed (401): run "soundcheck login" or check SOUNDCHECK_API_KEY',
      };
    }
    const detail = extractErrorMessage(data, redactedText, options.apiKey);
    return {
      ok: false,
      status: response.status,
      method,
      path: normalizedPath,
      ...(data !== undefined ? { data } : {}),
      code: response.status === 403 ? 'FORBIDDEN' : response.status === 429 ? 'RATE_LIMITED' : 'HTTP_ERROR',
      error: detail ? `request failed (${response.status}): ${detail}` : `request failed (${response.status})`,
    };
  }
  return {
    ok: true,
    status: response.status,
    method,
    path: normalizedPath,
    ...(data !== undefined ? { data } : redactedText.length > 0 ? { text: redactedText } : {}),
  };
}
