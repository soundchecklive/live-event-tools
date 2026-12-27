import { readFileSync } from 'node:fs';

import {
  API_URL_ENV_VAR,
  MAX_CLI_INPUT_BYTES,
  MCP_URL_ENV_VAR,
} from '../constants.ts';
import { loadCredentials } from '../credentials.ts';
import { sanitizeForTerminal } from '../directory.ts';
import {
  callMcpTool,
  listMcpTools,
  type McpFetchLike,
  type McpToolDefinition,
  type McpToolSummary,
} from '../mcpClient.ts';
import type { AgentFormat } from '../types.ts';
import { resolveMcpUrl } from '../urls.ts';

export interface ToolsCommandOptions {
  homeDir: string;
  env?: NodeJS.ProcessEnv | undefined;
  includePublic: boolean;
  search?: string | undefined;
  readOnly: boolean;
  raw?: boolean | undefined;
  dryRun?: boolean | undefined;
  timeoutMs?: number | undefined;
  toolName?: string | undefined;
  input?: string | undefined;
  inputFile?: string | undefined;
  apiUrlFlag?: string | undefined;
  mcpUrlFlag?: string | undefined;
  agent?: AgentFormat | undefined;
  stdin: NodeJS.ReadableStream;
  stdout: NodeJS.WritableStream;
  fetchImpl: McpFetchLike;
  signal?: AbortSignal | undefined;
}

class InputValidationError extends Error {}

function writeDoc(
  stdout: NodeJS.WritableStream,
  command: string,
  agent: AgentFormat | undefined,
  value: Record<string, unknown>,
  humanText?: string
): void {
  if (agent === 'json') {
    stdout.write(`${JSON.stringify({ command, ...value }, null, 2)}\n`);
    return;
  }
  if (agent === 'markdown') {
    stdout.write(`# Soundcheck ${command}\n\n\`\`\`json\n${JSON.stringify(value, null, 2)}\n\`\`\`\n`);
    return;
  }
  stdout.write(`${humanText ?? JSON.stringify(value, null, 2)}\n`);
}

function resolveAuthAndUrl(options: ToolsCommandOptions):
  | { ok: true; mcpUrl: string; apiKey?: string | undefined }
  | { ok: false; error: string } {
  const loaded = loadCredentials({ homeDir: options.homeDir, env: options.env });
  const mcpUrl = resolveMcpUrl({
    flag: options.mcpUrlFlag,
    env: options.env?.[MCP_URL_ENV_VAR],
    apiUrlFlag: options.apiUrlFlag,
    apiUrlEnv: options.env?.[API_URL_ENV_VAR],
    savedApiUrl: loaded.apiUrl,
    isPublic: options.includePublic,
  });
  if (options.includePublic) {
    return { ok: true, mcpUrl };
  }
  if (loaded.apiKey === undefined) {
    return {
      ok: false,
      error: 'not authenticated: run "soundcheck login" or set SOUNDCHECK_API_KEY (or pass --public for public tools)',
    };
  }
  return { ok: true, mcpUrl, apiKey: loaded.apiKey };
}

function summarizeTool(tool: McpToolDefinition): McpToolSummary {
  return {
    name: tool.name,
    readOnly: tool.readOnly,
    ...(tool.title !== undefined ? { title: tool.title } : {}),
    ...(tool.description !== undefined ? { description: tool.description } : {}),
  };
}

function filterTools(
  tools: McpToolDefinition[],
  search: string | undefined,
  readOnly: boolean
): McpToolDefinition[] {
  const needle = search?.trim().toLowerCase() ?? '';
  return tools.filter((tool) => {
    if (readOnly && !tool.readOnly) return false;
    if (needle.length === 0) return true;
    const haystack = `${tool.name} ${tool.title ?? ''} ${tool.description ?? ''}`.toLowerCase();
    return haystack.includes(needle);
  });
}

function suggestTools(tools: McpToolDefinition[], target: string): string[] {
  const lower = target.toLowerCase();
  const tokens = lower.split(/[_\-\s]+/).filter((part) => part.length > 0);
  const matches = tools
    .filter((tool) => {
      const nameLower = tool.name.toLowerCase();
      return nameLower.includes(lower) || tokens.some((token) => nameLower.includes(token));
    })
    .slice(0, 5)
    .map((tool) => tool.name);
  return matches;
}

async function readStreamCapped(stream: NodeJS.ReadableStream, maxBytes: number): Promise<string> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of stream) {
    const buffer = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : Buffer.from(chunk as Uint8Array);
    total += buffer.length;
    if (total > maxBytes) {
      throw new InputValidationError(`input exceeds maximum size of ${maxBytes} bytes`);
    }
    chunks.push(buffer);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function loadToolArguments(options: ToolsCommandOptions): Promise<Record<string, unknown>> {
  if (options.input !== undefined && options.inputFile !== undefined) {
    throw new InputValidationError('pass either --input or --input-file, not both');
  }
  let raw: string | undefined;
  if (options.input !== undefined) {
    if (Buffer.byteLength(options.input, 'utf8') > MAX_CLI_INPUT_BYTES) {
      throw new InputValidationError(`input exceeds maximum size of ${MAX_CLI_INPUT_BYTES} bytes`);
    }
    raw = options.input;
  } else if (options.inputFile !== undefined) {
    if (options.inputFile === '-') {
      raw = await readStreamCapped(options.stdin, MAX_CLI_INPUT_BYTES);
    } else {
      let buffer: Buffer;
      try {
        buffer = readFileSync(options.inputFile);
      } catch {
        throw new InputValidationError(`could not read input file: ${sanitizeForTerminal(options.inputFile)}`);
      }
      if (buffer.length > MAX_CLI_INPUT_BYTES) {
        throw new InputValidationError(`input file exceeds maximum size of ${MAX_CLI_INPUT_BYTES} bytes`);
      }
      raw = buffer.toString('utf8');
    }
  }
  if (raw === undefined || raw.trim().length === 0) {
    return {};
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new InputValidationError('tool input must be valid JSON');
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new InputValidationError('tool input must be a JSON object');
  }
  return parsed as Record<string, unknown>;
}

export async function runToolsListCommand(options: ToolsCommandOptions): Promise<number> {
  const target = resolveAuthAndUrl(options);
  if (!target.ok) {
    writeDoc(options.stdout, 'tools list', options.agent, { ok: false, error: target.error }, target.error);
    return 1;
  }
  const result = await listMcpTools({
    fetchImpl: options.fetchImpl,
    mcpUrl: target.mcpUrl,
    apiKey: target.apiKey,
    signal: options.signal,
    timeoutMs: options.timeoutMs,
  });
  if (!result.ok || result.tools === undefined) {
    const message = result.error ?? 'failed to list tools';
    writeDoc(
      options.stdout,
      'tools list',
      options.agent,
      { ok: false, error: message, ...(result.code !== undefined ? { code: result.code } : {}) },
      message
    );
    return 1;
  }
  const filtered = filterTools(result.tools, options.search, options.readOnly).map(summarizeTool);
  if (options.raw) {
    options.stdout.write(`${JSON.stringify(filtered)}\n`);
    return 0;
  }
  if (options.agent) {
    writeDoc(options.stdout, 'tools list', options.agent, {
      ok: true,
      tier: options.includePublic ? 'public' : 'member',
      count: filtered.length,
      tools: filtered,
    });
    return 0;
  }
  if (filtered.length === 0) {
    options.stdout.write('No matching Soundcheck MCP tools found.\n');
    return 0;
  }
  const lines = filtered.map((tool) => {
    const mode = tool.readOnly ? 'read' : 'write';
    const title = tool.title ? ` - ${sanitizeForTerminal(tool.title)}` : '';
    return `  ${sanitizeForTerminal(tool.name)} [${mode}]${title}`;
  });
  options.stdout.write(
    `${[`Soundcheck MCP tools (${filtered.length}):`, ...lines, '', 'Run "soundcheck tools schema <name>" to inspect inputs.'].join('\n')}\n`
  );
  return 0;
}

export async function runToolsSchemaCommand(options: ToolsCommandOptions): Promise<number> {
  const toolName = options.toolName?.trim();
  if (!toolName) {
    const message = 'tools schema needs a <tool-name> argument';
    writeDoc(options.stdout, 'tools schema', options.agent, { ok: false, error: message }, message);
    return 2;
  }
  const target = resolveAuthAndUrl(options);
  if (!target.ok) {
    writeDoc(options.stdout, 'tools schema', options.agent, { ok: false, error: target.error }, target.error);
    return 1;
  }
  const result = await listMcpTools({
    fetchImpl: options.fetchImpl,
    mcpUrl: target.mcpUrl,
    apiKey: target.apiKey,
    signal: options.signal,
    timeoutMs: options.timeoutMs,
  });
  if (!result.ok || result.tools === undefined) {
    const message = result.error ?? 'failed to load tool schemas';
    writeDoc(
      options.stdout,
      'tools schema',
      options.agent,
      { ok: false, error: message, ...(result.code !== undefined ? { code: result.code } : {}) },
      message
    );
    return 1;
  }
  const found = result.tools.find((tool) => tool.name === toolName);
  if (!found) {
    const suggestions = suggestTools(result.tools, toolName);
    const hint = suggestions.length > 0 ? ` (did you mean: ${suggestions.join(', ')}?)` : '';
    const message = `unknown tool "${sanitizeForTerminal(toolName)}"${hint}`;
    writeDoc(
      options.stdout,
      'tools schema',
      options.agent,
      { ok: false, error: message, suggestions },
      message
    );
    return 1;
  }
  if (options.raw) {
    options.stdout.write(`${JSON.stringify(found)}\n`);
    return 0;
  }
  const payload: Record<string, unknown> = {
    ok: true,
    tier: options.includePublic ? 'public' : 'member',
    tool: found,
  };
  writeDoc(options.stdout, 'tools schema', options.agent, payload, JSON.stringify(found, null, 2));
  return 0;
}

export async function runToolsCallCommand(options: ToolsCommandOptions): Promise<number> {
  const toolName = options.toolName?.trim();
  if (!toolName) {
    const message = 'tools call needs a <tool-name> argument';
    writeDoc(options.stdout, 'tools call', options.agent, { ok: false, error: message }, message);
    return 2;
  }
  let args: Record<string, unknown>;
  try {
    args = await loadToolArguments(options);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    writeDoc(options.stdout, 'tools call', options.agent, { ok: false, error: message }, message);
    return 2;
  }
  if (options.dryRun) {
    const loaded = loadCredentials({ homeDir: options.homeDir, env: options.env });
    const mcpUrl = resolveMcpUrl({
      flag: options.mcpUrlFlag,
      env: options.env?.[MCP_URL_ENV_VAR],
      apiUrlFlag: options.apiUrlFlag,
      apiUrlEnv: options.env?.[API_URL_ENV_VAR],
      savedApiUrl: loaded.apiUrl,
      isPublic: options.includePublic,
    });
    const plan: Record<string, unknown> = {
      ok: true,
      dryRun: true,
      tier: options.includePublic ? 'public' : 'member',
      mcpUrl,
      tool: toolName,
      arguments: args,
      hasAuthHeader: !options.includePublic && loaded.apiKey !== undefined,
    };
    if (options.raw) {
      options.stdout.write(`${JSON.stringify(plan)}\n`);
    } else {
      writeDoc(options.stdout, 'tools call', options.agent, plan, JSON.stringify(plan, null, 2));
    }
    return 0;
  }
  const target = resolveAuthAndUrl(options);
  if (!target.ok) {
    writeDoc(options.stdout, 'tools call', options.agent, { ok: false, error: target.error }, target.error);
    return 1;
  }
  const result = await callMcpTool({
    fetchImpl: options.fetchImpl,
    mcpUrl: target.mcpUrl,
    apiKey: target.apiKey,
    name: toolName,
    args,
    signal: options.signal,
    timeoutMs: options.timeoutMs,
  });
  if (!result.ok) {
    const message = result.error ?? `tool "${sanitizeForTerminal(toolName)}" failed`;
    writeDoc(
      options.stdout,
      'tools call',
      options.agent,
      {
        ok: false,
        tool: toolName,
        error: message,
        ...(result.code !== undefined ? { code: result.code } : {}),
        ...(result.status !== undefined ? { status: result.status } : {}),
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
    tool: toolName,
    tier: options.includePublic ? 'public' : 'member',
    ...(result.data !== undefined ? { data: result.data } : {}),
    ...(result.data === undefined && result.text !== undefined ? { text: result.text } : {}),
  };
  const humanOutput =
    result.data !== undefined
      ? JSON.stringify(result.data, null, 2)
      : result.text !== undefined
        ? result.text
        : JSON.stringify(payload, null, 2);
  writeDoc(options.stdout, 'tools call', options.agent, payload, humanOutput);
  return 0;
}
