import { readFileSync } from 'node:fs';

import {
  parseApiMethod,
  parseQueryParams,
  parseUserHeaders,
  sendApiRequest,
  type ApiFetchLike,
} from '../apiRequest.ts';
import { API_URL_ENV_VAR, MAX_CLI_INPUT_BYTES } from '../constants.ts';
import { loadCredentials } from '../credentials.ts';
import { sanitizeForTerminal } from '../directory.ts';
import type { AgentFormat } from '../types.ts';
import { normalizeApiPath, resolveApiUrl } from '../urls.ts';

export interface ApiCommandOptions {
  homeDir: string;
  env?: NodeJS.ProcessEnv | undefined;
  includePublic: boolean;
  raw?: boolean | undefined;
  dryRun?: boolean | undefined;
  timeoutMs?: number | undefined;
  method?: string | undefined;
  path?: string | undefined;
  query: string[];
  headers: string[];
  data?: string | undefined;
  dataFile?: string | undefined;
  apiUrlFlag?: string | undefined;
  agent?: AgentFormat | undefined;
  stdin: NodeJS.ReadableStream;
  stdout: NodeJS.WritableStream;
  fetchImpl: ApiFetchLike;
  signal?: AbortSignal | undefined;
}

class ApiUsageError extends Error {}

function writeDoc(
  stdout: NodeJS.WritableStream,
  agent: AgentFormat | undefined,
  value: Record<string, unknown>,
  humanText?: string
): void {
  if (agent === 'json') {
    stdout.write(`${JSON.stringify({ command: 'api', ...value }, null, 2)}\n`);
    return;
  }
  if (agent === 'markdown') {
    stdout.write(`# Soundcheck api\n\n\`\`\`json\n${JSON.stringify(value, null, 2)}\n\`\`\`\n`);
    return;
  }
  stdout.write(`${humanText ?? JSON.stringify(value, null, 2)}\n`);
}

async function readStreamCapped(stream: NodeJS.ReadableStream, maxBytes: number): Promise<string> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of stream) {
    const buffer = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : Buffer.from(chunk as Uint8Array);
    total += buffer.length;
    if (total > maxBytes) {
      throw new ApiUsageError(`request body exceeds maximum size of ${maxBytes} bytes`);
    }
    chunks.push(buffer);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function loadRequestBody(options: ApiCommandOptions): Promise<string | undefined> {
  if (options.data !== undefined && options.dataFile !== undefined) {
    throw new ApiUsageError('pass either --data or --data-file, not both');
  }
  if (options.data !== undefined) {
    if (Buffer.byteLength(options.data, 'utf8') > MAX_CLI_INPUT_BYTES) {
      throw new ApiUsageError(`request body exceeds maximum size of ${MAX_CLI_INPUT_BYTES} bytes`);
    }
    return options.data;
  }
  if (options.dataFile !== undefined) {
    if (options.dataFile === '-') {
      return await readStreamCapped(options.stdin, MAX_CLI_INPUT_BYTES);
    }
    let buffer: Buffer;
    try {
      buffer = readFileSync(options.dataFile);
    } catch {
      throw new ApiUsageError(`could not read data file: ${sanitizeForTerminal(options.dataFile)}`);
    }
    if (buffer.length > MAX_CLI_INPUT_BYTES) {
      throw new ApiUsageError(`data file exceeds maximum size of ${MAX_CLI_INPUT_BYTES} bytes`);
    }
    return buffer.toString('utf8');
  }
  return undefined;
}

export async function runApiCommand(options: ApiCommandOptions): Promise<number> {
  let method: ReturnType<typeof parseApiMethod>;
  let normalizedPath: string;
  let query: Array<[string, string]>;
  let headers: Record<string, string>;
  let body: string | undefined;
  try {
    if (!options.method || !options.path) {
      throw new ApiUsageError('api needs <METHOD> <path> (e.g. "soundcheck api GET /api/v1/public/directory/cities")');
    }
    method = parseApiMethod(options.method);
    normalizedPath = normalizeApiPath(options.path);
    query = parseQueryParams(options.query);
    headers = parseUserHeaders(options.headers);
    body = await loadRequestBody(options);
    if (method === 'GET' && body !== undefined) {
      throw new ApiUsageError('GET requests cannot include a body');
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    writeDoc(options.stdout, options.agent, { ok: false, error: message }, message);
    return 2;
  }
  const loaded = loadCredentials({ homeDir: options.homeDir, env: options.env });
  const apiUrl = resolveApiUrl({
    flag: options.apiUrlFlag,
    env: options.env?.[API_URL_ENV_VAR],
    saved: loaded.apiUrl,
  });
  if (options.dryRun) {
    const fullUrl = new URL(`${apiUrl.replace(/\/+$/, '')}${normalizedPath}`);
    for (const [key, value] of query) {
      fullUrl.searchParams.append(key, value);
    }
    const plan: Record<string, unknown> = {
      ok: true,
      dryRun: true,
      method,
      path: normalizedPath,
      url: fullUrl.toString(),
      headers,
      hasAuthHeader: !options.includePublic && loaded.apiKey !== undefined,
      ...(body !== undefined ? { body } : {}),
    };
    if (options.raw) {
      options.stdout.write(`${JSON.stringify(plan)}\n`);
    } else {
      writeDoc(options.stdout, options.agent, plan, JSON.stringify(plan, null, 2));
    }
    return 0;
  }
  if (!options.includePublic && loaded.apiKey === undefined) {
    const message = 'not authenticated: run "soundcheck login" or set SOUNDCHECK_API_KEY (or pass --public for public routes)';
    writeDoc(options.stdout, options.agent, { ok: false, error: message }, message);
    return 1;
  }
  const result = await sendApiRequest({
    fetchImpl: options.fetchImpl,
    apiUrl,
    method,
    path: normalizedPath,
    query,
    headers,
    ...(body !== undefined ? { body } : {}),
    ...(!options.includePublic && loaded.apiKey !== undefined ? { apiKey: loaded.apiKey } : {}),
    signal: options.signal,
    timeoutMs: options.timeoutMs,
  });
  if (!result.ok) {
    const message = result.error ?? 'API request failed';
    writeDoc(
      options.stdout,
      options.agent,
      {
        ok: false,
        method: result.method,
        path: result.path,
        error: message,
        ...(result.status !== undefined ? { status: result.status } : {}),
        ...(result.code !== undefined ? { code: result.code } : {}),
        ...(result.data !== undefined ? { data: result.data } : {}),
      },
      message
    );
    return 1;
  }
  if (options.raw) {
    if (result.data !== undefined) {
      options.stdout.write(`${JSON.stringify(result.data)}\n`);
    } else if (result.text !== undefined) {
      options.stdout.write(`${result.text}\n`);
    }
    return 0;
  }
  const payload: Record<string, unknown> = {
    ok: true,
    method: result.method,
    path: result.path,
    ...(result.status !== undefined ? { status: result.status } : {}),
    ...(result.data !== undefined ? { data: result.data } : {}),
    ...(result.text !== undefined ? { text: result.text } : {}),
  };
  const humanOutput =
    result.data !== undefined
      ? JSON.stringify(result.data, null, 2)
      : result.text !== undefined
        ? result.text
        : '';
  writeDoc(options.stdout, options.agent, payload, humanOutput);
  return 0;
}
